/**
 * Core Auto Resume engine: live session tracking, startup & manual recovery,
 * goal re-arming, queued-inbox wakeup, and consecutive-restart circuit breaking.
 *
 * Designed strictly over minimal duck-typed host interfaces so it runs cleanly
 * on every DSH profile (Web, Desktop, CLI/headless, DSH-Go) and can be
 * thoroughly tested without booting a full network server.
 *
 * @module dsh-auto-resume/recovery
 */

import { randomUUID } from 'node:crypto'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { formatParentResumedChildrenNote } from './brand.ts'
import {
  analyzeSessionLog,
  classifyTurnEndReason,
  isAutoResumeMessageData,
  isHumanUserMessageData,
  isSubagentHeader,
  type SessionEventLike,
  type SessionHeaderLike,
  type InterruptionKind,
  type SessionRecoveryAssessment,
} from './analyzer.ts'
import type { ResolvedAutoResumeConfig } from './config.ts'
import { computeBackoffDelayMs, evaluateBreakerBudget } from './native.ts'
import {
  AutoResumeStore,
  type ActiveSessionRecord,
  type BootSummary,
  type RecoveryHistoryEntry,
  type RecoveryOutcome,
} from './store.ts'

/** Minimal live agent interface required by the recovery engine. */
export interface LiveAgentLike {
  id: string
  status: 'idle' | 'running' | string
  session: LiveSessionLike
  inbox?: {
    hasPending?: boolean
    nextTurn?: ReadonlyArray<{ id: string }>
    nextStep?: ReadonlyArray<{ id: string }>
    remove?: (messageId: string) => unknown
  }
  followup: (message: unknown) => void
}

export interface LiveSessionLike {
  id: string
  header: SessionHeaderLike
  snapshotEvents?: (offset?: number) => readonly SessionEventLike[]
}

export interface GoalViewLike {
  id: string
  revision: number
  objective: string
  phase: 'active' | 'paused' | 'blocked' | 'complete'
  activation?: 'armed' | 'disarmed'
  roundsStarted: number
  maxGoalRounds: number
}

export interface SubagentResumeRequest {
  parentSessionId: string
  childSessionId: string
  text: string
  reason: InterruptionKind
  attempt: number
  signal?: AbortSignal
}

/** Host adapter abstracting DSH Cordis services so tests and any DSH profile plug in cleanly. */
export interface AutoResumeHostBridge {
  getConfig: () => ResolvedAutoResumeConfig
  getLiveAgent: (sessionId: string) => LiveAgentLike | undefined
  listLiveAgents: () => readonly LiveAgentLike[]
  /** List persisted session headers (cold scan). Optional when persistence is absent. */
  listPersistedSessions?: (signal?: AbortSignal) => Promise<readonly SessionHeaderLike[]>
  /** Read a session's header + events without activating an agent. */
  loadSessionLog: (sessionId: string, signal?: AbortSignal) => Promise<{
    header: SessionHeaderLike
    events: readonly SessionEventLike[]
  } | undefined>
  /** Resolve or activate a persisted top-level session into a live Agent. */
  resolveAgent: (sessionId: string) => Promise<LiveAgentLike>
  /** Optional continuable subagent/teammate cold-resume hook routed through its direct parent. */
  resumeSubagent?: (request: SubagentResumeRequest) => Promise<'resumed-turn' | 'skipped-busy' | 'skipped-no-work'>
  /** Flush durable session persistence after enqueueing a continuation or goal resume. */
  flushSession: (session: LiveSessionLike) => Promise<void>
  /** Run work outside any active agent initiator context (top-level root attribution). */
  withoutInitiator: <T>(fn: () => Promise<T>) => Promise<T>
  /** Whether the session is archived in workspaceRegistry. */
  isArchived: (sessionId: string) => boolean
  /** Optional `dsh-goal` read & resume hooks. */
  getGoal?: (agent: LiveAgentLike) => GoalViewLike | undefined
  resumeGoal?: (agent: LiveAgentLike, ref: { id: string; revision: number }) => GoalViewLike | undefined
  /** Optional logger. */
  log?: {
    info: (message: string) => void
    warn: (message: string) => void
  }
}

export interface AutoResumeStatusSnapshot {
  bootId: string
  config: ResolvedAutoResumeConfig
  scanning: boolean
  bootDelayPending: boolean
  trackedSessions: ActiveSessionRecord[]
  pausedSessions: string[]
  circuitBrokenSessions: Array<{ sessionId: string; attempts: number; trippedAt: number; reason?: string }>
  history: RecoveryHistoryEntry[]
  lastBoot?: BootSummary
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    timer.unref?.()
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractTitle(session: LiveSessionLike): string | undefined {
  const events = session.snapshotEvents?.(0)
  if (events === undefined) return undefined
  let title: string | undefined
  for (const ev of events) {
    if (ev.type === 'session/title' && isRecord(ev.data) && typeof ev.data['title'] === 'string') {
      const trimmed = ev.data['title'].trim()
      if (trimmed.length > 0) title = trimmed
    }
  }
  return title
}

interface PreparedRecovery {
  sessionId: string
  assessment: SessionRecoveryAssessment
  canResumeGoal: boolean
  canResumeTurn: boolean
  attempt: number
}

type TriageResult =
  | { readonly kind: 'ready'; readonly plan: PreparedRecovery }
  | { readonly kind: 'skipped'; readonly outcome: RecoveryOutcome }

const MAX_LIVE_TITLES = 500

export class AutoResumeEngine {
  readonly bootId: string = randomUUID().slice(0, 8)
  readonly store: AutoResumeStore
  private readonly host: AutoResumeHostBridge
  private readonly now: () => number
  private readonly listeners = new Set<() => void>()
  private readonly stopController = new AbortController()
  private disposed = false
  private scanning = false
  private bootDelayPending = false
  private bootScheduled = false
  private activeScan: Promise<BootSummary> | undefined
  /** Per-session deduplication map preventing concurrent double-resumes. */
  private readonly inFlightResumes = new Map<string, Promise<RecoveryOutcome>>()
  /** Snapshot of sessions that were recorded active in the PREVIOUS engine process. */
  private previousActiveSessions: Record<string, ActiveSessionRecord> = {}
  /** In-memory title cache for live sessions. */
  private readonly liveTitles = new Map<string, string>()
  /** Tracks pending approval/question state per live session during this process. */
  private readonly liveAwaitingInput = new Map<string, Set<string>>()

  constructor(store: AutoResumeStore, host: AutoResumeHostBridge, now: () => number = Date.now) {
    this.store = store
    this.host = host
    this.now = now
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  emitChange(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // Isolate UI subscribers from host runtime.
      }
    }
  }

  /** Load durable ledger from disk and capture the previous run's active session set. */
  async initialize(): Promise<void> {
    const doc = await this.store.load()
    this.previousActiveSessions = structuredClone(doc.activeSessions)
    // Snapshot any agents already alive at plugin load time.
    for (const agent of this.host.listLiveAgents()) {
      this.syncLiveAgent(agent)
    }
    this.emitChange()
  }

  /** Stop timers, abort in-flight startup waits, and flush pending ledger writes. */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    this.bootDelayPending = false
    this.stopController.abort()
    await this.store.flush()
    this.listeners.clear()
    this.liveTitles.clear()
    this.liveAwaitingInput.clear()
    this.inFlightResumes.clear()
  }

  getStatus(): AutoResumeStatusSnapshot {
    const doc = this.store.snapshot()
    const config = this.host.getConfig()
    const now = this.now()
    const windowMs = config.cooldownWindowMinutes * 60_000
    const circuitBrokenSessions: AutoResumeStatusSnapshot['circuitBrokenSessions'] = []
    for (const [sessionId, record] of Object.entries(doc.circuitBreakers)) {
      const recent = record.attempts.filter((ts) => now - ts <= windowMs)
      if (record.trippedAt !== undefined && now - record.trippedAt <= windowMs) {
        circuitBrokenSessions.push({
          sessionId,
          attempts: recent.length,
          trippedAt: record.trippedAt,
          ...(record.reason !== undefined ? { reason: record.reason } : {}),
        })
      }
    }
    return {
      bootId: this.bootId,
      config,
      scanning: this.scanning,
      bootDelayPending: this.bootDelayPending,
      trackedSessions: Object.values(doc.activeSessions).sort((a, b) => b.updatedAt - a.updatedAt),
      pausedSessions: [...doc.pausedSessions],
      circuitBrokenSessions,
      history: [...doc.history].reverse(),
      ...(doc.lastBoot !== undefined ? { lastBoot: doc.lastBoot } : {}),
    }
  }

  // ── Live session tracking ────────────────────────────────────────────────

  private isTrackableHeader(header: SessionHeaderLike): boolean {
    if (!isSubagentHeader(header)) return true
    const config = this.host.getConfig()
    if (!config.resumeSubagents) return false
    const depth = typeof header.delegationDepth === 'number' && header.delegationDepth > 0 ? header.delegationDepth : 1
    return depth <= config.maxSubagentDepth
  }

  private headerSubagentFields(header: SessionHeaderLike): Pick<ActiveSessionRecord, 'isSubagent' | 'parentSession' | 'delegationDepth'> {
    if (!isSubagentHeader(header)) return {}
    const depth = typeof header.delegationDepth === 'number' && header.delegationDepth > 0 ? header.delegationDepth : 1
    return {
      isSubagent: true,
      ...(typeof header.parentSession === 'string' && header.parentSession.length > 0 ? { parentSession: header.parentSession } : {}),
      delegationDepth: depth,
    }
  }

  onAgentCreated(agent: LiveAgentLike): void {
    if (this.disposed || !this.isTrackableHeader(agent.session.header)) return
    const title = extractTitle(agent.session)
    if (title !== undefined) this.rememberTitle(agent.id, title)
    this.syncLiveAgent(agent)
  }

  onAgentStatus(agent: LiveAgentLike, status: string): void {
    if (this.disposed || !this.isTrackableHeader(agent.session.header)) return
    if (status === 'running') {
      this.markSessionActive(agent, { hadRunningTurn: true })
    } else if (status === 'idle') {
      this.syncIdleAgent(agent)
    }
  }

  private rememberTitle(sessionId: string, title: string): void {
    if (this.liveTitles.has(sessionId)) {
      this.liveTitles.delete(sessionId)
    } else if (this.liveTitles.size >= MAX_LIVE_TITLES) {
      const oldest = this.liveTitles.keys().next().value
      if (oldest !== undefined) this.liveTitles.delete(oldest)
    }
    this.liveTitles.set(sessionId, title)
  }

  onAgentDisposed(agent: LiveAgentLike): void {
    // Deliberately DO NOT erase `activeSessions[agent.id]` here:
    // during an engine shutdown/restart, agents dispose while running, and
    // keeping the record ensures the next process knows to inspect & resume it.
    this.liveAwaitingInput.delete(agent.id)
    this.liveTitles.delete(agent.id)
  }

  onGoalChanged(agent: LiveAgentLike): void {
    if (this.disposed || isSubagentHeader(agent.session.header)) return
    this.syncLiveAgent(agent)
  }

  onSessionEvent(session: LiveSessionLike, event: SessionEventLike): void {
    if (this.disposed || !this.isTrackableHeader(session.header)) return
    const sessionId = session.id
    const data = isRecord(event.data) ? event.data : undefined

    switch (event.type) {
      case 'session/title': {
        if (typeof data?.['title'] === 'string' && data['title'].trim().length > 0) {
          const title = data['title'].trim()
          this.rememberTitle(sessionId, title)
          void this.store.mutate((doc) => {
            const existing = doc.activeSessions[sessionId]
            if (existing === undefined) return false
            existing.title = title
            existing.updatedAt = this.now()
            return true
          })
        }
        break
      }

      case 'user/message': {
        if (isHumanUserMessageData(data)) {
          // A real human interacted with this chat — clear any tripped crash-loop breaker.
          void this.store.mutate((doc) => {
            if (doc.circuitBreakers[sessionId] === undefined) return false
            delete doc.circuitBreakers[sessionId]
            return true
          }).then(() => this.emitChange())
        }
        break
      }

      case 'turn/start': {
        this.liveAwaitingInput.delete(sessionId)
        const agent = this.host.getLiveAgent(sessionId)
        if (agent !== undefined) {
          this.markSessionActive(agent, { hadRunningTurn: true })
        } else {
          const ts = this.now()
          const title = this.liveTitles.get(sessionId)
          void this.store.mutate((doc) => {
            const prev = doc.activeSessions[sessionId]
            doc.activeSessions[sessionId] = {
              sessionId,
              ...(title !== undefined ? { title } : prev?.title !== undefined ? { title: prev.title } : {}),
              startedAt: prev?.startedAt ?? ts,
              updatedAt: ts,
              hadRunningTurn: true,
              hadArmedGoal: prev?.hadArmedGoal ?? false,
              awaitingUserInput: false,
              ...this.headerSubagentFields(session.header),
            }
          }).then(() => this.emitChange())
        }
        break
      }

      case 'approval/asked': {
        const callId = typeof data?.['callId'] === 'string' ? data['callId'] : `seq:${event.seq ?? 0}`
        const set = this.liveAwaitingInput.get(sessionId) ?? new Set<string>()
        set.add(`approval:${callId}`)
        this.liveAwaitingInput.set(sessionId, set)
        this.updateAwaitingFlag(sessionId, true)
        break
      }

      case 'approval/decided': {
        const set = this.liveAwaitingInput.get(sessionId)
        if (set !== undefined) {
          const callId = typeof data?.['callId'] === 'string' ? data['callId'] : undefined
          if (callId !== undefined) set.delete(`approval:${callId}`)
          else {
            for (const k of [...set]) if (k.startsWith('approval:')) set.delete(k)
          }
          this.updateAwaitingFlag(sessionId, set.size > 0)
        }
        break
      }

      case 'tool/call': {
        const toolName = typeof data?.['name'] === 'string' ? data['name'] : undefined
        const callId = typeof data?.['callId'] === 'string' ? data['callId'] : undefined
        if ((toolName === 'ask_user_question' || toolName === 'ask_user') && callId !== undefined) {
          const set = this.liveAwaitingInput.get(sessionId) ?? new Set<string>()
          set.add(`question:${callId}`)
          this.liveAwaitingInput.set(sessionId, set)
          this.updateAwaitingFlag(sessionId, true)
        }
        break
      }

      case 'tool/result': {
        const callId = typeof data?.['callId'] === 'string' ? data['callId'] : undefined
        const set = this.liveAwaitingInput.get(sessionId)
        if (set !== undefined && callId !== undefined) {
          set.delete(`question:${callId}`)
          set.delete(`approval:${callId}`)
          this.updateAwaitingFlag(sessionId, set.size > 0)
        }
        break
      }

      case 'turn/end': {
        const reasonKind = classifyTurnEndReason(data?.['reason'])
        const awaiting = (this.liveAwaitingInput.get(sessionId)?.size ?? 0) > 0
        this.liveAwaitingInput.delete(sessionId)

        if (reasonKind !== 'none') {
          // Graceful shutdown (`aborted/disposed`) or crash repair (`interrupted`):
          // KEEP in activeSessions so the next boot knows it was cut short!
          const ts = this.now()
          const title = this.liveTitles.get(sessionId)
          void this.store.mutate((doc) => {
            const prev = doc.activeSessions[sessionId]
            doc.activeSessions[sessionId] = {
              sessionId,
              ...(title !== undefined ? { title } : prev?.title !== undefined ? { title: prev.title } : {}),
              startedAt: prev?.startedAt ?? ts,
              updatedAt: ts,
              hadRunningTurn: true,
              hadArmedGoal: prev?.hadArmedGoal ?? false,
              awaitingUserInput: awaiting,
              interruptedReason: reasonKind === 'disposed-turn' ? 'disposed' : 'interrupted',
              ...this.headerSubagentFields(session.header),
            }
          }).then(() => this.emitChange())
          break
        }

        // Turn ended normally (`completed`, `aborted/user`, `error`, `blocked`, `max-tokens`).
        const completedNormally = isRecord(data?.['reason']) && data['reason']['kind'] === 'completed'
        const agent = this.host.getLiveAgent(sessionId)
        const armedGoal = agent !== undefined ? this.hasArmedGoal(agent) : false
        void this.store.mutate((doc) => {
          let changed = false
          if (completedNormally && doc.circuitBreakers[sessionId] !== undefined) {
            delete doc.circuitBreakers[sessionId]
            changed = true
          }
          if (armedGoal) {
            const prev = doc.activeSessions[sessionId]
            doc.activeSessions[sessionId] = {
              sessionId,
              ...(prev?.title !== undefined ? { title: prev.title } : {}),
              startedAt: prev?.startedAt ?? this.now(),
              updatedAt: this.now(),
              hadRunningTurn: false,
              hadArmedGoal: true,
              awaitingUserInput: false,
            }
            changed = true
          } else if (doc.activeSessions[sessionId] !== undefined) {
            delete doc.activeSessions[sessionId]
            changed = true
          }
          return changed
        }).then(() => this.emitChange())
        break
      }

      default:
        break
    }
  }

  private hasArmedGoal(agent: LiveAgentLike): boolean {
    try {
      const goal = this.host.getGoal?.(agent)
      return goal !== undefined
        && goal.phase === 'active'
        && goal.activation === 'armed'
        && goal.roundsStarted < goal.maxGoalRounds
    } catch {
      return false
    }
  }

  private syncLiveAgent(agent: LiveAgentLike): void {
    const running = agent.status === 'running'
    const armedGoal = this.hasArmedGoal(agent)
    if (running || armedGoal) {
      this.markSessionActive(agent, { hadRunningTurn: running, hadArmedGoal: armedGoal })
    }
  }

  private syncIdleAgent(agent: LiveAgentLike): void {
    const armedGoal = this.hasArmedGoal(agent)
    void this.store.mutate((doc) => {
      const prev = doc.activeSessions[agent.id]
      if (prev === undefined) return false
      // Never erase a record that was explicitly marked interrupted during shutdown.
      if (prev.interruptedReason !== undefined) return false
      if (armedGoal) {
        prev.hadRunningTurn = false
        prev.hadArmedGoal = true
        prev.updatedAt = this.now()
        return true
      }
      delete doc.activeSessions[agent.id]
      return true
    }).then(() => this.emitChange())
  }

  private markSessionActive(
    agent: LiveAgentLike,
    flags: { hadRunningTurn?: boolean; hadArmedGoal?: boolean },
  ): void {
    const ts = this.now()
    const title = this.liveTitles.get(agent.id) ?? extractTitle(agent.session)
    if (title !== undefined) this.rememberTitle(agent.id, title)
    const awaiting = (this.liveAwaitingInput.get(agent.id)?.size ?? 0) > 0
    void this.store.mutate((doc) => {
      const prev = doc.activeSessions[agent.id]
      doc.activeSessions[agent.id] = {
        sessionId: agent.id,
        ...(title !== undefined ? { title } : prev?.title !== undefined ? { title: prev.title } : {}),
        startedAt: prev?.startedAt ?? ts,
        updatedAt: ts,
        hadRunningTurn: flags.hadRunningTurn ?? prev?.hadRunningTurn ?? false,
        hadArmedGoal: isSubagentHeader(agent.session.header) ? false : (flags.hadArmedGoal ?? prev?.hadArmedGoal ?? this.hasArmedGoal(agent)),
        awaitingUserInput: awaiting,
        ...this.headerSubagentFields(agent.session.header),
      }
    }).then(() => this.emitChange())
  }

  private updateAwaitingFlag(sessionId: string, awaiting: boolean): void {
    void this.store.mutate((doc) => {
      const prev = doc.activeSessions[sessionId]
      if (prev === undefined || prev.awaitingUserInput === awaiting) return false
      prev.awaitingUserInput = awaiting
      prev.updatedAt = this.now()
      return true
    })
  }

  // ── User Controls (Pause/Allow/Reset) ────────────────────────────────────

  async setSessionPaused(sessionId: string, paused: boolean): Promise<void> {
    await this.store.mutate((doc) => {
      const set = new Set(doc.pausedSessions)
      if (paused) set.add(sessionId)
      else set.delete(sessionId)
      doc.pausedSessions = [...set]
    })
    this.emitChange()
  }

  async resetCircuitBreakers(sessionId?: string): Promise<number> {
    let cleared = 0
    await this.store.mutate((doc) => {
      if (sessionId !== undefined) {
        if (doc.circuitBreakers[sessionId] !== undefined) {
          delete doc.circuitBreakers[sessionId]
          cleared = 1
          return true
        }
        return false
      }
      cleared = Object.keys(doc.circuitBreakers).length
      if (cleared === 0) return false
      doc.circuitBreakers = {}
      return true
    })
    this.emitChange()
    return cleared
  }

  async clearHistory(): Promise<number> {
    let count = 0
    await this.store.mutate((doc) => {
      count = doc.history.length
      if (count === 0) return false
      doc.history = []
      return true
    })
    this.emitChange()
    return count
  }

  /** Manually inspect and attempt recovery on a single specific session ID (deduplicated). */
  async resumeSession(sessionId: string): Promise<RecoveryOutcome> {
    const existing = this.inFlightResumes.get(sessionId)
    if (existing !== undefined) return existing

    const config = this.host.getConfig()
    const summary: BootSummary = {
      bootId: this.bootId,
      trigger: 'manual',
      startedAt: this.now(),
      scanned: 1,
      resumed: 0,
      skipped: 0,
      circuitBroken: 0,
      failed: 0,
    }
    const triaged = await this.triageOneSession(sessionId, config, 'manual', summary)
    if (triaged.kind === 'skipped') {
      return triaged.outcome
    }
    return this.executePreparedResume(triaged.plan, config, 'manual', summary)
  }

  // ── Boot & Manual Recovery Orchestration ─────────────────────────────────

  /** Schedule the one-shot startup recovery pass after `startupDelaySeconds` (idempotent). */
  scheduleBootRecovery(): void {
    if (this.disposed || this.bootScheduled) return
    const config = this.host.getConfig()
    if (!config.enabled) return
    this.bootScheduled = true
    const delayMs = config.startupDelaySeconds * 1000
    this.bootDelayPending = delayMs > 0
    this.emitChange()

    void (async () => {
      await sleep(delayMs, this.stopController.signal)
      this.bootDelayPending = false
      if (this.disposed || this.stopController.signal.aborted) return
      if (!this.host.getConfig().enabled) {
        this.emitChange()
        return
      }
      await this.scanAndResume('boot')
    })().catch((error) => {
      this.bootDelayPending = false
      this.host.log?.warn(`boot recovery failed: ${String(error)}`)
      this.emitChange()
    })
  }

  /** Run a serialized scan & recovery pass across ledger + (optional) persisted sessions. */
  scanAndResume(trigger: 'boot' | 'manual'): Promise<BootSummary> {
    if (this.activeScan !== undefined) return this.activeScan
    const run = this.executeScan(trigger).finally(() => {
      if (this.activeScan === run) this.activeScan = undefined
      this.scanning = false
      this.emitChange()
    })
    this.activeScan = run
    return run
  }

  private async executeScan(trigger: 'boot' | 'manual'): Promise<BootSummary> {
    const config = this.host.getConfig()
    const startedAt = this.now()
    const summary: BootSummary = {
      bootId: this.bootId,
      trigger,
      startedAt,
      scanned: 0,
      resumed: 0,
      skipped: 0,
      circuitBroken: 0,
      failed: 0,
    }

    if (this.disposed || this.stopController.signal.aborted) {
      summary.completedAt = this.now()
      return summary
    }

    if (trigger === 'boot' && !config.enabled) {
      summary.completedAt = this.now()
      return summary
    }

    this.scanning = true
    this.emitChange()

    const candidates = await this.collectCandidateIds(config, trigger)
    summary.scanned = candidates.length

    // Snapshot ledger entries before clearing previous-run markers on boot.
    const previousSnapshot = { ...this.previousActiveSessions }

    // Clear stale previous-run ledger entries once captured so they don't linger forever.
    const liveIds = new Set(this.host.listLiveAgents().filter((a) => a.status === 'running').map((a) => a.id))
    if (trigger === 'boot') {
      await this.store.mutate((doc) => {
        let changed = false
        for (const id of Object.keys(this.previousActiveSessions)) {
          if (!liveIds.has(id) && doc.activeSessions[id] !== undefined) {
            delete doc.activeSessions[id]
            changed = true
          }
        }
        return changed
      })
      this.previousActiveSessions = {}
    }

    // Phase 1: Fast read-only triage in bounded parallel batches (ZERO stagger delay).
    const prepared: PreparedRecovery[] = []
    const triageConcurrency = 8
    for (let i = 0; i < candidates.length; i += triageConcurrency) {
      if (this.disposed || this.stopController.signal.aborted) break
      const batch = candidates.slice(i, i + triageConcurrency)
      const results = await Promise.all(
        batch.map((sessionId) => this.triageOneSession(sessionId, config, trigger, summary, previousSnapshot)),
      )
      for (const item of results) {
        if (item.kind === 'ready') prepared.push(item.plan)
      }
    }

    // Phase 2: Paced two-wave execution.
    // Wave 1: Interrupted continuable subagents/teammates run first, grouped by ascending delegationDepth
    // (1 -> 2 -> ...) so direct parents are live before nested grandchildren resume.
    // Wave 2: Top-level sessions run after their resumed children so Lead prompts list already-resumed workers.
    const subagentByDepth = new Map<number, PreparedRecovery[]>()
    const topLevelItems: PreparedRecovery[] = []
    for (const item of prepared) {
      if (item.assessment.isSubagent === true) {
        const depth = item.assessment.delegationDepth ?? 1
        const bucket = subagentByDepth.get(depth) ?? []
        bucket.push(item)
        subagentByDepth.set(depth, bucket)
      } else {
        topLevelItems.push(item)
      }
    }

    const resumedChildrenByParent = new Map<string, Array<{ sessionId: string; title?: string }>>()
    const launchedRef = { count: 0 }

    const depths = [...subagentByDepth.keys()].sort((a, b) => a - b)
    for (const depth of depths) {
      const bucket = subagentByDepth.get(depth)!
      bucket.sort((a, b) => b.assessment.lastActivityAt - a.assessment.lastActivityAt)
      await this.runRecoveryWave(bucket, resumedChildrenByParent, config, trigger, summary, launchedRef)
      if (this.disposed || this.stopController.signal.aborted) break
    }

    topLevelItems.sort((a, b) => b.assessment.lastActivityAt - a.assessment.lastActivityAt)
    await this.runRecoveryWave(topLevelItems, resumedChildrenByParent, config, trigger, summary, launchedRef)

    summary.completedAt = this.now()
    await this.store.mutate((doc) => {
      doc.lastBoot = summary
    })
    this.emitChange()
    return summary
  }

  private async runRecoveryWave(
    items: readonly PreparedRecovery[],
    resumedChildrenByParent: Map<string, Array<{ sessionId: string; title?: string }>>,
    config: ResolvedAutoResumeConfig,
    trigger: 'boot' | 'manual',
    summary: BootSummary,
    launchedRef: { count: number },
  ): Promise<void> {
    if (items.length === 0) return
    const activeWorkers = new Set<Promise<void>>()

    for (const item of items) {
      if (this.disposed || this.stopController.signal.aborted) break

      while (activeWorkers.size >= config.maxConcurrentResumes) {
        await Promise.race(activeWorkers)
        if (this.disposed || this.stopController.signal.aborted) break
      }
      if (this.disposed || this.stopController.signal.aborted) break

      if (config.staggerMs > 0) {
        const delayMs = computeBackoffDelayMs(
          launchedRef.count,
          item.attempt,
          config.staggerMs,
          Math.min(30_000, config.staggerMs * 4),
          `${this.bootId}:${item.sessionId}`,
        )
        if (delayMs > 0) {
          await sleep(delayMs, this.stopController.signal)
          if (this.disposed || this.stopController.signal.aborted) break
        }
      }
      launchedRef.count += 1

      const resumedChildren = item.assessment.isSubagent === true
        ? undefined
        : resumedChildrenByParent.get(item.sessionId)

      const task = this.executePreparedResume(item, config, trigger, summary, resumedChildren)
        .then((outcome) => {
          if (
            outcome === 'resumed-turn'
            && item.assessment.isSubagent === true
            && item.assessment.parentSession !== undefined
          ) {
            const list = resumedChildrenByParent.get(item.assessment.parentSession) ?? []
            list.push({
              sessionId: item.sessionId,
              ...(item.assessment.title !== undefined ? { title: item.assessment.title } : {}),
            })
            resumedChildrenByParent.set(item.assessment.parentSession, list)
          }
        })
        .catch((error) => {
          summary.failed += 1
          this.host.log?.warn(`session "${item.sessionId}" recovery threw: ${String(error)}`)
        })
      activeWorkers.add(task)
      void task.finally(() => activeWorkers.delete(task))
    }

    await Promise.allSettled(activeWorkers)
  }

  private async collectCandidateIds(config: ResolvedAutoResumeConfig, trigger: 'boot' | 'manual'): Promise<string[]> {
    const ordered: string[] = []
    const seen = new Set<string>()
    const add = (id: string): void => {
      if (id.length === 0 || seen.has(id)) return
      seen.add(id)
      ordered.push(id)
    }

    // 1. Sessions recorded active right before the previous engine exit (highest priority).
    const prevRecords = Object.values(this.previousActiveSessions).sort((a, b) => b.updatedAt - a.updatedAt)
    for (const record of prevRecords) add(record.sessionId)

    // 2. Any sessions still listed in durable activeSessions (e.g., manual scan right after install/toggle).
    const doc = this.store.snapshot()
    for (const record of Object.values(doc.activeSessions).sort((a, b) => b.updatedAt - a.updatedAt)) {
      add(record.sessionId)
    }

    // 3. Cold scan of recent persisted sessions (enabled by default, or always on manual scan).
    if ((config.includeColdScan || trigger === 'manual') && this.host.listPersistedSessions !== undefined) {
      try {
        const persisted = await this.host.listPersistedSessions(this.stopController.signal)
        const maxColdInspect = 120
        let count = 0
        for (const header of persisted) {
          if (count >= maxColdInspect) break
          if (!this.isTrackableHeader(header)) continue
          if (this.host.isArchived(header.id)) continue
          if (typeof header.parentSession === 'string' && header.parentSession.length > 0 && this.host.isArchived(header.parentSession)) continue
          add(header.id)
          count += 1
        }
      } catch (error) {
        this.host.log?.warn(`cold scan listing failed: ${String(error)}`)
      }
    }

    return ordered
  }

  /** Phase 1: Pure read-only inspection & guardrail checks with O(1) store lookups. */
  private async triageOneSession(
    sessionId: string,
    config: ResolvedAutoResumeConfig,
    trigger: 'boot' | 'manual',
    summary: BootSummary,
    previousSnapshot: Record<string, ActiveSessionRecord> = this.previousActiveSessions,
  ): Promise<TriageResult> {
    if (this.disposed || this.stopController.signal.aborted) {
      return { kind: 'skipped', outcome: 'skipped-no-work' }
    }

    const fromLedger = previousSnapshot[sessionId] ?? this.store.getActiveSession(sessionId)

    if (this.host.isArchived(sessionId)) {
      if (fromLedger !== undefined) {
        summary.skipped += 1
        await this.recordHistory(sessionId, fromLedger.title, trigger, 'archived', 'skipped-archived')
      }
      return { kind: 'skipped', outcome: 'skipped-archived' }
    }

    if (this.store.isPaused(sessionId)) {
      if (fromLedger !== undefined) {
        summary.skipped += 1
        await this.recordHistory(sessionId, fromLedger.title, trigger, 'paused', 'skipped-paused')
      }
      return { kind: 'skipped', outcome: 'skipped-paused' }
    }

    const alreadyLive = this.host.getLiveAgent(sessionId)
    if (alreadyLive !== undefined && alreadyLive.status !== 'idle') {
      summary.skipped += 1
      return { kind: 'skipped', outcome: 'skipped-busy' }
    }

    let loaded: { header: SessionHeaderLike; events: readonly SessionEventLike[] } | undefined
    try {
      loaded = await this.host.loadSessionLog(sessionId, this.stopController.signal)
    } catch (error) {
      if (fromLedger !== undefined) {
        summary.failed += 1
        await this.recordHistory(sessionId, fromLedger.title, trigger, 'load-error', 'failed', String(error))
      }
      return { kind: 'skipped', outcome: 'failed' }
    }
    if (loaded === undefined) return { kind: 'skipped', outcome: 'skipped-no-work' }

    const assessment = analyzeSessionLog(loaded.header, loaded.events, {
      resumeSubagents: config.resumeSubagents,
      maxSubagentDepth: config.maxSubagentDepth,
    })
    if (!assessment.eligible || assessment.interruption === 'none') {
      return { kind: 'skipped', outcome: 'skipped-no-work' }
    }

    if (assessment.isSubagent === true) {
      if (assessment.parentSession === undefined) return { kind: 'skipped', outcome: 'skipped-no-work' }
      if (this.host.isArchived(assessment.parentSession)) {
        if (fromLedger !== undefined) {
          summary.skipped += 1
          await this.recordHistory(sessionId, assessment.title, trigger, 'archived', 'skipped-archived', undefined, true)
        }
        return { kind: 'skipped', outcome: 'skipped-archived' }
      }
      if (this.store.isPaused(assessment.parentSession)) {
        if (fromLedger !== undefined) {
          summary.skipped += 1
          await this.recordHistory(sessionId, assessment.title, trigger, 'paused', 'skipped-paused', undefined, true)
        }
        return { kind: 'skipped', outcome: 'skipped-paused' }
      }
    }

    if (assessment.interruption === 'disposed-turn' && !config.includeGracefulRestart) {
      if (!assessment.hasResumableGoal || config.resumeMode === 'turns-only') {
        summary.skipped += 1
        await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, 'skipped-mode', 'Graceful restart resume disabled')
        return { kind: 'skipped', outcome: 'skipped-mode' }
      }
    }

    const canResumeGoal = assessment.hasResumableGoal && config.resumeMode !== 'turns-only' && this.host.resumeGoal !== undefined
    const canResumeTurn = assessment.hasInterruptedTurn
      && config.resumeMode !== 'goals-only'
      && (assessment.interruption !== 'disposed-turn' || config.includeGracefulRestart)

    if (!canResumeGoal && !canResumeTurn) {
      summary.skipped += 1
      await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, 'skipped-mode', `Mode=${config.resumeMode}`)
      return { kind: 'skipped', outcome: 'skipped-mode' }
    }

    const now = this.now()
    const ageMs = now - assessment.lastActivityAt
    const maxAgeMs = config.maxAgeMinutes * 60_000
    if (assessment.lastActivityAt > 0 && ageMs > maxAgeMs) {
      if (fromLedger !== undefined) {
        summary.skipped += 1
        await this.recordHistory(
          sessionId,
          assessment.title,
          trigger,
          assessment.interruption,
          'skipped-stale',
          `Last active ${Math.round(ageMs / 60_000)}m ago (limit ${config.maxAgeMinutes}m)`,
        )
      }
      return { kind: 'skipped', outcome: 'skipped-stale' }
    }

    const awaitingInput = assessment.awaitingUserInput || (fromLedger?.awaitingUserInput === true)
    if (config.skipAwaitingUserInput && awaitingInput) {
      summary.skipped += 1
      await this.recordHistory(
        sessionId,
        assessment.title,
        trigger,
        assessment.interruption,
        'skipped-awaiting-input',
        'Interrupted while waiting for user approval or question response',
      )
      return { kind: 'skipped', outcome: 'skipped-awaiting-input' }
    }

    const breakerCheck = this.evaluateBreaker(sessionId, config, now)
    if (breakerCheck.tripped) {
      summary.circuitBroken += 1
      await this.tripBreaker(sessionId, breakerCheck.reason)
      await this.recordHistory(
        sessionId,
        assessment.title,
        trigger,
        assessment.interruption,
        'circuit-broken',
        breakerCheck.reason,
      )
      return { kind: 'skipped', outcome: 'circuit-broken' }
    }

    return {
      kind: 'ready',
      plan: {
        sessionId,
        assessment,
        canResumeGoal,
        canResumeTurn,
        attempt: breakerCheck.recentAttempts + 1,
      },
    }
  }

  /** Phase 2: Activate one triaged session and deliver its continuation / goal re-arm. */
  private executePreparedResume(
    item: PreparedRecovery,
    config: ResolvedAutoResumeConfig,
    trigger: 'boot' | 'manual',
    summary: BootSummary,
    resumedChildren?: ReadonlyArray<{ sessionId: string; title?: string }>,
  ): Promise<RecoveryOutcome> {
    const existing = this.inFlightResumes.get(item.sessionId)
    if (existing !== undefined) return existing
    const run = this.executePreparedResumeInner(item, config, trigger, summary, resumedChildren).finally(() => {
      if (this.inFlightResumes.get(item.sessionId) === run) {
        this.inFlightResumes.delete(item.sessionId)
      }
    })
    this.inFlightResumes.set(item.sessionId, run)
    return run
  }

  private async executePreparedResumeInner(
    item: PreparedRecovery,
    config: ResolvedAutoResumeConfig,
    trigger: 'boot' | 'manual',
    summary: BootSummary,
    resumedChildren?: ReadonlyArray<{ sessionId: string; title?: string }>,
  ): Promise<RecoveryOutcome> {
    const { sessionId, assessment } = item
    const now = this.now()
    try {
      const outcome = await this.host.withoutInitiator(() =>
        this.activateAndResume(
          sessionId,
          assessment,
          config,
          {
            canResumeGoal: item.canResumeGoal,
            canResumeTurn: item.canResumeTurn,
            attempt: item.attempt,
          },
          resumedChildren,
        ),
      )

      if (outcome === 'skipped-busy' || outcome === 'skipped-no-work') {
        summary.skipped += 1
        await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, outcome, undefined, assessment.isSubagent)
        return outcome
      }

      await this.recordBreakerAttempt(sessionId, config, now)
      summary.resumed += 1
      await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, outcome, undefined, assessment.isSubagent)
      this.host.log?.info(`recovered ${assessment.isSubagent ? 'subagent ' : ''}session "${sessionId}" (${outcome})`)
      return outcome
    } catch (error) {
      summary.failed += 1
      const detail = error instanceof Error ? error.message : String(error)
      await this.recordHistory(sessionId, assessment.title, trigger, assessment.interruption, 'failed', detail, assessment.isSubagent)
      this.host.log?.warn(`failed to recover session "${sessionId}": ${detail}`)
      return 'failed'
    }
  }

  private async activateAndResume(
    sessionId: string,
    assessment: SessionRecoveryAssessment,
    config: ResolvedAutoResumeConfig,
    plan: { canResumeGoal: boolean; canResumeTurn: boolean; attempt: number },
    resumedChildren?: ReadonlyArray<{ sessionId: string; title?: string }>,
  ): Promise<RecoveryOutcome> {
    if (assessment.isSubagent === true) {
      if (!plan.canResumeTurn || assessment.parentSession === undefined || this.host.resumeSubagent === undefined) {
        return 'skipped-no-work'
      }
      return this.host.resumeSubagent({
        parentSessionId: assessment.parentSession,
        childSessionId: sessionId,
        text: config.subagentContinuePrompt,
        reason: assessment.interruption,
        attempt: plan.attempt,
        signal: this.stopController.signal,
      })
    }

    const agent = await this.host.resolveAgent(sessionId)
    if (this.disposed || this.stopController.signal.aborted) return 'skipped-no-work'

    // If a human already resumed or started talking in this chat while we waited, stand down.
    if (agent.status !== 'idle') return 'skipped-busy'

    // 1. Prefer re-arming an active `/goal` — `goal-round-driver` automatically drives the next round!
    if (plan.canResumeGoal && this.host.getGoal !== undefined && this.host.resumeGoal !== undefined) {
      const liveGoal = this.host.getGoal(agent)
      if (liveGoal !== undefined && liveGoal.phase === 'active' && liveGoal.roundsStarted < liveGoal.maxGoalRounds) {
        // If another path already re-armed the goal while we waited, stand down instead of injecting a duplicate prompt.
        if (liveGoal.activation === 'armed') {
          return 'skipped-busy'
        }
        this.host.resumeGoal(agent, { id: liveGoal.id, revision: liveGoal.revision })
        await this.host.flushSession(agent.session)
        return 'rearmed-goal'
      }
    }

    // 2. If the user already had a queued message waiting in the persisted inbox, wake it without adding noise.
    if (agent.inbox?.hasPending === true) {
      const queued = agent.inbox.nextTurn?.[0] ?? agent.inbox.nextStep?.[0]
      if (queued !== undefined && typeof agent.inbox.remove === 'function') {
        agent.inbox.remove(queued.id)
        agent.followup(queued)
        await this.host.flushSession(agent.session)
        return 'woke-inbox'
      }
    }

    // 3. Resume an interrupted normal conversation with our continuation prompt.
    if (plan.canResumeTurn) {
      const promptText = resumedChildren !== undefined && resumedChildren.length > 0
        ? `${config.continuePrompt}${formatParentResumedChildrenNote(resumedChildren)}`
        : config.continuePrompt
      const message = createUserMessage({
        content: [{ type: 'text', text: promptText }],
        source: {
          kind: 'user',
          autoResume: true,
          reason: assessment.interruption,
          attempt: plan.attempt,
        } as { kind: 'user' },
      })
      agent.followup(message)
      await this.host.flushSession(agent.session)
      return 'resumed-turn'
    }

    return 'skipped-no-work'
  }

  private evaluateBreaker(
    sessionId: string,
    config: ResolvedAutoResumeConfig,
    now: number,
  ): { tripped: boolean; recentAttempts: number; reason: string } {
    const windowMs = config.cooldownWindowMinutes * 60_000
    const record = this.store.getCircuitBreaker(sessionId)
    if (record === undefined) {
      return { tripped: false, recentAttempts: 0, reason: '' }
    }
    const evalRes = evaluateBreakerBudget(record.attempts, now, windowMs, config.maxAutoResumesPerSession)
    if (evalRes.tripped) {
      return {
        tripped: true,
        recentAttempts: evalRes.recentAttempts,
        reason: `Reached ${evalRes.recentAttempts}/${config.maxAutoResumesPerSession} auto-resumes within ${config.cooldownWindowMinutes}m`,
      }
    }
    return { tripped: false, recentAttempts: evalRes.recentAttempts, reason: '' }
  }

  private async recordBreakerAttempt(sessionId: string, config: ResolvedAutoResumeConfig, now: number): Promise<void> {
    const windowMs = config.cooldownWindowMinutes * 60_000
    await this.store.mutate((doc) => {
      const existing = doc.circuitBreakers[sessionId]
      const recent = (existing?.attempts ?? []).filter((ts) => now - ts <= windowMs)
      recent.push(now)
      doc.circuitBreakers[sessionId] = { attempts: recent }
    })
  }

  private async tripBreaker(sessionId: string, reason: string): Promise<void> {
    const now = this.now()
    await this.store.mutate((doc) => {
      const existing = doc.circuitBreakers[sessionId] ?? { attempts: [] }
      doc.circuitBreakers[sessionId] = {
        attempts: existing.attempts,
        trippedAt: now,
        reason,
      }
    })
  }

  private async recordHistory(
    sessionId: string,
    title: string | undefined,
    trigger: 'boot' | 'manual',
    interruption: string,
    outcome: RecoveryOutcome,
    detail?: string,
    isSubagent?: boolean,
  ): Promise<void> {
    const entry: RecoveryHistoryEntry = {
      id: randomUUID().slice(0, 8),
      at: this.now(),
      sessionId,
      ...(title !== undefined ? { title } : {}),
      trigger,
      interruption,
      outcome,
      ...(detail !== undefined ? { detail } : {}),
      ...(isSubagent === true ? { isSubagent: true } : {}),
    }
    await this.store.mutate((doc) => {
      doc.history.push(entry)
    })
    this.emitChange()
  }
}

export { isAutoResumeMessageData }
