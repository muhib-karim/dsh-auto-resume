/**
 * Pure, deterministic session event-log analyzer.
 *
 * Examines a DSH session's immutable header and ordered event log to decide:
 * - whether it is a top-level user conversation (never a child subagent),
 * - whether its latest turn was interrupted by a crash (`unclosed-turn` /
 *   `interrupted-turn`) or a graceful engine restart (`disposed-turn`),
 * - whether it has a durable active `/goal` that was disarmed by restart,
 * - whether the interrupted turn was paused awaiting human approval/questions.
 *
 * Zero I/O, zero Cordis dependency — trivially unit-testable.
 *
 * @module dsh-auto-resume/analyzer
 */

import { readFileSync } from 'node:fs'
import { AUTO_RESUME_RPC_PREFIX } from './brand.ts'
import { loadNativeEngine } from './native.ts'

/** Minimal shape of a DSH session header used for eligibility checks. */
export interface SessionHeaderLike {
  id: string
  createdAt?: number
  cwd?: string
  origin?: string
  parentSession?: string
  delegationDepth?: number
}

/** Minimal shape of a DSH session log event. */
export interface SessionEventLike {
  seq?: number
  type: string
  time?: number
  data?: unknown
}

export type InterruptionKind =
  | 'unclosed-turn'
  | 'interrupted-turn'
  | 'disposed-turn'
  | 'disarmed-goal'
  | 'none'

export interface DurableGoalSummary {
  id: string
  revision: number
  objective: string
  phase: 'active' | 'paused' | 'blocked' | 'complete'
  roundsStarted: number
  maxGoalRounds: number
}

export type SubagentDescriptorMode = 'continuable' | 'one-shot' | 'external' | 'unknown'

export interface AnalyzeSessionOptions {
  /** Allow evaluating continuable child subagents & teammates (default: false for backwards compatibility). */
  resumeSubagents?: boolean
  /** Maximum subagent delegation depth to evaluate when `resumeSubagents` is enabled (default: 3). */
  maxSubagentDepth?: number
}

export interface SessionRecoveryAssessment {
  sessionId: string
  eligible: boolean
  ineligibleReason?: 'subagent' | 'subagent-one-shot' | 'subagent-depth' | 'blank'
  /** True when the header represents a delegated subagent or Agent Team teammate. */
  isSubagent?: boolean
  /** Direct parent session ID when this session is a delegated child. */
  parentSession?: string
  /** Delegation nesting depth (1 = direct child/teammate). */
  delegationDepth?: number
  /** Subagent continuation mode from `subagent/descriptor`, when present. */
  subagentMode?: SubagentDescriptorMode
  interruption: InterruptionKind
  /** True when the turn itself was interrupted (unclosed, interrupted, or disposed). */
  hasInterruptedTurn: boolean
  /** True when a durable goal is active and still has remaining round budget. */
  hasResumableGoal: boolean
  /** True when the interrupted turn had an unanswered approval or ask_user_question. */
  awaitingUserInput: boolean
  /** Latest title recorded by `session/title`, if any. */
  title?: string
  /** Durable goal folded from `goal/change` and goal-round `user/message` events. */
  goal?: DurableGoalSummary
  /** Latest event timestamp (or header.createdAt), in epoch ms. */
  lastActivityAt: number
  /** Latest event sequence number seen, or -1 if empty. */
  lastSeq: number
  /** Whether the most recent `user/message` was sent by DSH Auto Resume itself. */
  lastUserMessageWasAutoResume: boolean
  /** Timestamp of the most recent human-authored `user/message`, if any. */
  lastHumanMessageAt?: number
  /** Turn number of the interrupted/latest turn. */
  lastTurn: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Whether a session header represents a delegated subagent rather than a top-level conversation. */
export function isSubagentHeader(header: SessionHeaderLike): boolean {
  if (header.origin === 'subagent') return true
  if (typeof header.delegationDepth === 'number' && header.delegationDepth > 0) return true
  return false
}

/** Whether a `turn/end` event's `reason` represents a host shutdown/restart interruption. */
export function classifyTurnEndReason(reason: unknown): 'interrupted-turn' | 'disposed-turn' | 'none' {
  if (!isRecord(reason)) return 'none'
  const kind = reason['kind']
  if (kind === 'interrupted') return 'interrupted-turn'
  if (kind === 'aborted') {
    const inner = reason['reason']
    if (isRecord(inner) && inner['kind'] === 'disposed') return 'disposed-turn'
  }
  return 'none'
}

/** Whether a `user/message` payload was authored by this plugin. */
export function isAutoResumeMessageData(data: unknown): boolean {
  if (!isRecord(data)) return false
  const source = data['source']
  if (!isRecord(source)) return false
  if (source['autoResume'] === true || source['kind'] === 'auto-resume') return true
  const rpcId = source['rpcId']
  return typeof rpcId === 'string' && rpcId.startsWith(AUTO_RESUME_RPC_PREFIX)
}

/** Whether a `user/message` payload represents genuine human input (clears crash-loop breaker). */
export function isHumanUserMessageData(data: unknown): boolean {
  if (!isRecord(data)) return false
  const source = data['source']
  if (!isRecord(source)) return false
  return source['kind'] === 'user' && !isAutoResumeMessageData(data)
}

const QUESTION_TOOL_NAMES = new Set(['ask_user_question', 'ask_user'])

function extractFirstTextSnippet(data: Record<string, unknown>): string | undefined {
  const content = data['content']
  let raw = ''
  if (typeof content === 'string') {
    raw = content
  } else if (Array.isArray(content)) {
    for (const part of content) {
      if (isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string') {
        raw = part['text']
        break
      }
    }
  }
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (clean.length === 0) return undefined
  return clean.length <= 44 ? clean : `${clean.slice(0, 43)}…`
}

/** Analyze a session's header and ordered event log to determine recovery eligibility. */
export function analyzeSessionLog(
  header: SessionHeaderLike,
  events: readonly SessionEventLike[],
  options?: AnalyzeSessionOptions,
): SessionRecoveryAssessment {
  const sessionId = header.id
  let lastActivityAt = asNumber(header.createdAt) ?? 0
  let lastSeq = -1
  let title: string | undefined
  let fallbackTitle: string | undefined
  let descriptorLabel: string | undefined
  let subagentMode: SubagentDescriptorMode | undefined

  const subagent = isSubagentHeader(header)
  const parentSession = asString(header.parentSession)
  const delegationDepth = subagent
    ? (typeof header.delegationDepth === 'number' && header.delegationDepth > 0 ? header.delegationDepth : 1)
    : undefined
  const subagentMeta = subagent
    ? {
        isSubagent: true as const,
        ...(parentSession !== undefined ? { parentSession } : {}),
        ...(delegationDepth !== undefined ? { delegationDepth } : {}),
      }
    : {}

  if (subagent) {
    if (options?.resumeSubagents !== true) {
      return {
        sessionId,
        eligible: false,
        ineligibleReason: 'subagent',
        ...subagentMeta,
        interruption: 'none',
        hasInterruptedTurn: false,
        hasResumableGoal: false,
        awaitingUserInput: false,
        lastActivityAt,
        lastSeq,
        lastUserMessageWasAutoResume: false,
        lastTurn: 0,
      }
    }
    const maxDepth = options.maxSubagentDepth ?? 3
    if (delegationDepth !== undefined && delegationDepth > maxDepth) {
      return {
        sessionId,
        eligible: false,
        ineligibleReason: 'subagent-depth',
        ...subagentMeta,
        interruption: 'none',
        hasInterruptedTurn: false,
        hasResumableGoal: false,
        awaitingUserInput: false,
        lastActivityAt,
        lastSeq,
        lastUserMessageWasAutoResume: false,
        lastTurn: 0,
      }
    }
  }

  let sawAnyTurn = false
  let openTurn = false
  let lastTurn = 0
  let lastTurnEndKind: 'interrupted-turn' | 'disposed-turn' | 'none' = 'none'
  const openApprovals = new Set<string>()
  const openQuestions = new Set<string>()
  let lastInterruptedAwaitingUser = false
  let goal: DurableGoalSummary | undefined
  let lastUserMessageWasAutoResume = false
  let lastHumanMessageAt: number | undefined

  for (let i = 0; i < events.length; i++) {
    const event = events[i]
    if (event === undefined) continue
    const seq = asNumber(event.seq) ?? i
    if (seq > lastSeq) lastSeq = seq
    const time = asNumber(event.time)
    if (time !== undefined && time > lastActivityAt) lastActivityAt = time
    const data = isRecord(event.data) ? event.data : undefined

    switch (event.type) {
      case 'subagent/descriptor': {
        if (subagentMode === undefined && data !== undefined) {
          const mode = data['mode']
          if (mode === 'continuable' || mode === 'one-shot' || mode === 'external' || mode === 'unknown') {
            subagentMode = mode
          }
          const lbl = asString(data['label'])?.trim()
          if (lbl !== undefined && lbl.length > 0 && descriptorLabel === undefined) {
            descriptorLabel = lbl.length <= 44 ? lbl : `${lbl.slice(0, 43)}…`
          }
        }
        break
      }

      case 'session/title': {
        const nextTitle = asString(data?.['title'])?.trim()
        if (nextTitle !== undefined && nextTitle.length > 0) title = nextTitle
        break
      }

      case 'turn/start': {
        sawAnyTurn = true
        openTurn = true
        const turnNum = asNumber(data?.['turn'])
        if (turnNum !== undefined) lastTurn = turnNum
        else lastTurn += 1
        lastTurnEndKind = 'none'
        openApprovals.clear()
        openQuestions.clear()
        lastInterruptedAwaitingUser = false
        break
      }

      case 'turn/end': {
        const reasonKind = classifyTurnEndReason(data?.['reason'])
        const wasAwaiting = openApprovals.size > 0 || openQuestions.size > 0
        openTurn = false
        lastTurnEndKind = reasonKind
        lastInterruptedAwaitingUser = reasonKind !== 'none' && wasAwaiting
        openApprovals.clear()
        openQuestions.clear()
        break
      }

      case 'approval/asked': {
        const callId = asString(data?.['callId']) ?? asString(data?.['id']) ?? `seq:${seq}`
        openApprovals.add(callId)
        break
      }

      case 'approval/decided': {
        const callId = asString(data?.['callId']) ?? asString(data?.['id'])
        if (callId !== undefined) openApprovals.delete(callId)
        else openApprovals.clear()
        break
      }

      case 'tool/call': {
        const name = asString(data?.['name'])
        const callId = asString(data?.['callId']) ?? asString(data?.['id'])
        if (name !== undefined && QUESTION_TOOL_NAMES.has(name) && callId !== undefined) {
          openQuestions.add(callId)
        }
        break
      }

      case 'tool/result': {
        const callId = asString(data?.['callId']) ?? asString(data?.['toolCallId'])
        if (callId !== undefined) {
          openQuestions.delete(callId)
          openApprovals.delete(callId)
        }
        break
      }

      case 'goal/change': {
        if (data === undefined) break
        if (data['operation'] === 'clear') {
          goal = undefined
        } else if (isRecord(data['goal'])) {
          const g = data['goal']
          const id = asString(g['id'])
          const revision = asNumber(g['revision'])
          const objective = asString(g['objective'])
          const phase = g['phase']
          const maxGoalRounds = asNumber(g['maxGoalRounds']) ?? 256
          const roundsStarted = asNumber(data['roundsStarted']) ?? 0
          if (
            id !== undefined
            && revision !== undefined
            && objective !== undefined
            && (phase === 'active' || phase === 'paused' || phase === 'blocked' || phase === 'complete')
          ) {
            goal = { id, revision, objective, phase, roundsStarted, maxGoalRounds }
          }
        }
        break
      }

      case 'user/message': {
        if (data === undefined) break
        if (isAutoResumeMessageData(data)) {
          lastUserMessageWasAutoResume = true
        } else if (isHumanUserMessageData(data)) {
          lastUserMessageWasAutoResume = false
          if (time !== undefined) lastHumanMessageAt = time
          if (fallbackTitle === undefined) {
            fallbackTitle = extractFirstTextSnippet(data)
          }
        }
        const source = isRecord(data['source']) ? data['source'] : undefined
        if (
          goal !== undefined
          && source?.['kind'] === 'goal'
          && source['goalId'] === goal.id
          && typeof source['round'] === 'number'
          && source['round'] > goal.roundsStarted
        ) {
          goal = { ...goal, roundsStarted: source['round'] }
        }
        break
      }

      default:
        break
    }
  }

  const resolvedTitle = title ?? descriptorLabel ?? fallbackTitle
  const subagentMetaWithMode = subagent
    ? {
        ...subagentMeta,
        ...(subagentMode !== undefined ? { subagentMode } : {}),
      }
    : {}

  if (subagent && (subagentMode === 'one-shot' || subagentMode === 'external')) {
    return {
      sessionId,
      eligible: false,
      ineligibleReason: 'subagent-one-shot',
      ...subagentMetaWithMode,
      interruption: 'none',
      hasInterruptedTurn: false,
      hasResumableGoal: false,
      awaitingUserInput: false,
      ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
      lastActivityAt,
      lastSeq,
      lastUserMessageWasAutoResume,
      ...(lastHumanMessageAt !== undefined ? { lastHumanMessageAt } : {}),
      lastTurn,
    }
  }

  if (!sawAnyTurn) {
    return {
      sessionId,
      eligible: false,
      ineligibleReason: 'blank',
      ...subagentMetaWithMode,
      interruption: 'none',
      hasInterruptedTurn: false,
      hasResumableGoal: false,
      awaitingUserInput: false,
      ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
      ...(goal !== undefined ? { goal } : {}),
      lastActivityAt,
      lastSeq,
      lastUserMessageWasAutoResume,
      ...(lastHumanMessageAt !== undefined ? { lastHumanMessageAt } : {}),
      lastTurn,
    }
  }

  const hasResumableGoal = !subagent
    && goal !== undefined
    && goal.phase === 'active'
    && goal.roundsStarted < goal.maxGoalRounds

  let interruption: InterruptionKind = 'none'
  let awaitingUserInput = false

  if (openTurn) {
    interruption = 'unclosed-turn'
    awaitingUserInput = openApprovals.size > 0 || openQuestions.size > 0
  } else if (lastTurnEndKind !== 'none') {
    interruption = lastTurnEndKind
    awaitingUserInput = lastInterruptedAwaitingUser
  } else if (hasResumableGoal) {
    interruption = 'disarmed-goal'
  }

  const hasInterruptedTurn =
    interruption === 'unclosed-turn'
    || interruption === 'interrupted-turn'
    || interruption === 'disposed-turn'

  return {
    sessionId,
    eligible: true,
    ...subagentMetaWithMode,
    interruption,
    hasInterruptedTurn,
    hasResumableGoal,
    awaitingUserInput,
    ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
    ...(goal !== undefined ? { goal } : {}),
    lastActivityAt,
    lastSeq,
    lastUserMessageWasAutoResume,
    ...(lastHumanMessageAt !== undefined ? { lastHumanMessageAt } : {}),
    lastTurn,
  }
}

export interface BatchSessionInput {
  header: SessionHeaderLike
  events: readonly SessionEventLike[]
}

/**
 * Batch-analyze multiple session logs (parallel Rust N-API accelerated when built,
 * with 100% parity pure-TS fallback).
 */
export function analyzeSessionsBatch(
  items: readonly BatchSessionInput[],
  options?: AnalyzeSessionOptions,
): SessionRecoveryAssessment[] {
  if (items.length === 0) return []
  const native = loadNativeEngine()
  if (native !== null && items.length >= 4) {
    const raw = native.analyzeSessionsBatchJson(
      JSON.stringify(items),
      options !== undefined ? JSON.stringify(options) : null,
    )
    return JSON.parse(raw) as SessionRecoveryAssessment[]
  }
  return items.map((item) => analyzeSessionLog(item.header, item.events, options))
}

/**
 * Batch-analyze persisted DSH JSONL transcript files directly from disk
 * (parallel multi-threaded Rust streaming I/O when built, pure-TS fallback otherwise).
 */
export function analyzeJsonlTranscriptsBatch(
  paths: readonly string[],
  options?: AnalyzeSessionOptions,
): Array<SessionRecoveryAssessment | null> {
  if (paths.length === 0) return []
  const native = loadNativeEngine()
  if (native !== null) {
    const raw = native.analyzeJsonlFilesBatchJson(
      JSON.stringify(paths),
      options !== undefined ? JSON.stringify(options) : null,
    )
    return JSON.parse(raw) as Array<SessionRecoveryAssessment | null>
  }
  return paths.map((filePath) => {
    try {
      const content = readFileSync(filePath, 'utf8')
      const lines = content.split('\n')
      let header: SessionHeaderLike | undefined
      const events: SessionEventLike[] = []
      for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i]!.trim()
        if (trimmed.length === 0) continue
        if (header === undefined) {
          header = JSON.parse(trimmed) as SessionHeaderLike
        } else {
          try {
            events.push(JSON.parse(trimmed) as SessionEventLike)
          } catch {
            // Skip malformed trailing JSONL line (crash recovery).
          }
        }
      }
      if (header === undefined || typeof header.id !== 'string') return null
      return analyzeSessionLog(header, events, options)
    } catch {
      return null
    }
  })
}
