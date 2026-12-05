/**
 * Durable atomic state store for DSH Auto Resume.
 *
 * Persists:
 * - currently running / goal-armed sessions (live ledger across restarts),
 * - user-excluded (paused) session IDs,
 * - per-session consecutive-restart circuit breakers,
 * - bounded recovery history ring buffer,
 * - last boot recovery summary,
 * - optional local config overrides for headless profiles without `settings`.
 *
 * Writes are serialized and atomic (write temp file + rename), so an abrupt
 * SIGKILL or OOM kill can never leave a half-written JSON file behind.
 *
 * @module dsh-auto-resume/store
 */

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { ResolvedAutoResumeConfig } from './config.ts'
import { sanitizeConfigPatch } from './config.ts'

export const STATE_SCHEMA_VERSION = 1
export const MAX_HISTORY_ENTRIES = 50
export const MAX_BREAKER_ENTRIES = 200

export interface ActiveSessionRecord {
  sessionId: string
  title?: string
  startedAt: number
  updatedAt: number
  hadRunningTurn: boolean
  hadArmedGoal: boolean
  awaitingUserInput: boolean
  interruptedReason?: 'disposed' | 'interrupted'
  isSubagent?: boolean
  parentSession?: string
  delegationDepth?: number
}

export interface CircuitBreakerRecord {
  /** Epoch ms timestamps of recent consecutive auto-resume attempts. */
  attempts: number[]
  /** Epoch ms when the breaker tripped, if currently tripped. */
  trippedAt?: number
  /** Human-readable explanation when tripped. */
  reason?: string
}

export type RecoveryOutcome =
  | 'resumed-turn'
  | 'rearmed-goal'
  | 'woke-inbox'
  | 'skipped-archived'
  | 'skipped-paused'
  | 'skipped-awaiting-input'
  | 'skipped-stale'
  | 'skipped-mode'
  | 'skipped-busy'
  | 'skipped-no-work'
  | 'circuit-broken'
  | 'failed'

export interface RecoveryHistoryEntry {
  id: string
  at: number
  sessionId: string
  title?: string
  trigger: 'boot' | 'manual'
  interruption: string
  outcome: RecoveryOutcome
  detail?: string
  isSubagent?: boolean
}

export interface BootSummary {
  bootId: string
  trigger: 'boot' | 'manual'
  startedAt: number
  completedAt?: number
  scanned: number
  resumed: number
  skipped: number
  circuitBroken: number
  failed: number
}

export interface AutoResumeStateDocument {
  version: number
  activeSessions: Record<string, ActiveSessionRecord>
  pausedSessions: string[]
  circuitBreakers: Record<string, CircuitBreakerRecord>
  history: RecoveryHistoryEntry[]
  lastBoot?: BootSummary
  localOverrides?: Partial<ResolvedAutoResumeConfig>
}

export function emptyStateDocument(): AutoResumeStateDocument {
  return {
    version: STATE_SCHEMA_VERSION,
    activeSessions: {},
    pausedSessions: [],
    circuitBreakers: {},
    history: [],
  }
}

/** Resolve the default state file path inside `$DSH_HOME/plugins/dsh-auto-resume/state.json`. */
export function defaultStatePath(env: NodeJS.ProcessEnv = process.env): string {
  const rawHome = env['DSH_HOME']?.trim()
  const dshHome = rawHome !== undefined && rawHome.length > 0 ? rawHome : join(homedir(), '.dsh')
  return join(dshHome, 'plugins', 'dsh-auto-resume', 'state.json')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseActiveSession(key: string, value: unknown): ActiveSessionRecord | undefined {
  if (!isRecord(value)) return undefined
  const sessionId = typeof value['sessionId'] === 'string' && value['sessionId'].length > 0 ? value['sessionId'] : key
  const startedAt = typeof value['startedAt'] === 'number' && Number.isFinite(value['startedAt']) ? value['startedAt'] : 0
  const updatedAt = typeof value['updatedAt'] === 'number' && Number.isFinite(value['updatedAt']) ? value['updatedAt'] : startedAt
  const title = typeof value['title'] === 'string' && value['title'].length > 0 ? value['title'] : undefined
  const interruptedReason = value['interruptedReason'] === 'disposed' || value['interruptedReason'] === 'interrupted'
    ? value['interruptedReason']
    : undefined
  const isSubagent = value['isSubagent'] === true ? true : undefined
  const parentSession = typeof value['parentSession'] === 'string' && value['parentSession'].length > 0 ? value['parentSession'] : undefined
  const delegationDepth = typeof value['delegationDepth'] === 'number' && Number.isFinite(value['delegationDepth']) && value['delegationDepth'] > 0
    ? Math.round(value['delegationDepth'])
    : undefined
  return {
    sessionId,
    ...(title !== undefined ? { title } : {}),
    startedAt,
    updatedAt,
    hadRunningTurn: Boolean(value['hadRunningTurn']),
    hadArmedGoal: Boolean(value['hadArmedGoal']),
    awaitingUserInput: Boolean(value['awaitingUserInput']),
    ...(interruptedReason !== undefined ? { interruptedReason } : {}),
    ...(isSubagent !== undefined ? { isSubagent } : {}),
    ...(parentSession !== undefined ? { parentSession } : {}),
    ...(delegationDepth !== undefined ? { delegationDepth } : {}),
  }
}

function parseBreaker(value: unknown): CircuitBreakerRecord | undefined {
  if (!isRecord(value) || !Array.isArray(value['attempts'])) return undefined
  const attempts = value['attempts'].filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
  const trippedAt = typeof value['trippedAt'] === 'number' && Number.isFinite(value['trippedAt']) ? value['trippedAt'] : undefined
  const reason = typeof value['reason'] === 'string' && value['reason'].length > 0 ? value['reason'] : undefined
  return {
    attempts,
    ...(trippedAt !== undefined ? { trippedAt } : {}),
    ...(reason !== undefined ? { reason } : {}),
  }
}

function parseHistoryEntry(value: unknown): RecoveryHistoryEntry | undefined {
  if (!isRecord(value)) return undefined
  const id = typeof value['id'] === 'string' ? value['id'] : undefined
  const at = typeof value['at'] === 'number' && Number.isFinite(value['at']) ? value['at'] : undefined
  const sessionId = typeof value['sessionId'] === 'string' ? value['sessionId'] : undefined
  const outcome = typeof value['outcome'] === 'string' ? (value['outcome'] as RecoveryOutcome) : undefined
  if (id === undefined || at === undefined || sessionId === undefined || outcome === undefined) return undefined
  const title = typeof value['title'] === 'string' && value['title'].length > 0 ? value['title'] : undefined
  const detail = typeof value['detail'] === 'string' && value['detail'].length > 0 ? value['detail'] : undefined
  const trigger = value['trigger'] === 'manual' ? 'manual' : 'boot'
  const interruption = typeof value['interruption'] === 'string' ? value['interruption'] : 'unknown'
  return {
    id,
    at,
    sessionId,
    ...(title !== undefined ? { title } : {}),
    trigger,
    interruption,
    outcome,
    ...(detail !== undefined ? { detail } : {}),
    ...(value['isSubagent'] === true ? { isSubagent: true } : {}),
  }
}

function parseBootSummary(value: unknown): BootSummary | undefined {
  if (!isRecord(value)) return undefined
  const bootId = typeof value['bootId'] === 'string' ? value['bootId'] : undefined
  const startedAt = typeof value['startedAt'] === 'number' ? value['startedAt'] : undefined
  if (bootId === undefined || startedAt === undefined) return undefined
  const completedAt = typeof value['completedAt'] === 'number' ? value['completedAt'] : undefined
  return {
    bootId,
    trigger: value['trigger'] === 'manual' ? 'manual' : 'boot',
    startedAt,
    ...(completedAt !== undefined ? { completedAt } : {}),
    scanned: typeof value['scanned'] === 'number' ? value['scanned'] : 0,
    resumed: typeof value['resumed'] === 'number' ? value['resumed'] : 0,
    skipped: typeof value['skipped'] === 'number' ? value['skipped'] : 0,
    circuitBroken: typeof value['circuitBroken'] === 'number' ? value['circuitBroken'] : 0,
    failed: typeof value['failed'] === 'number' ? value['failed'] : 0,
  }
}

export function decodeStateDocument(raw: unknown): AutoResumeStateDocument {
  if (!isRecord(raw)) return emptyStateDocument()
  const activeSessions: Record<string, ActiveSessionRecord> = {}
  if (isRecord(raw['activeSessions'])) {
    for (const [k, v] of Object.entries(raw['activeSessions'])) {
      const parsed = parseActiveSession(k, v)
      if (parsed !== undefined) activeSessions[parsed.sessionId] = parsed
    }
  }

  const pausedSessions = Array.isArray(raw['pausedSessions'])
    ? [...new Set(raw['pausedSessions'].filter((s): s is string => typeof s === 'string' && s.length > 0))]
    : []

  const circuitBreakers: Record<string, CircuitBreakerRecord> = {}
  if (isRecord(raw['circuitBreakers'])) {
    for (const [k, v] of Object.entries(raw['circuitBreakers'])) {
      const parsed = parseBreaker(v)
      if (parsed !== undefined) circuitBreakers[k] = parsed
    }
  }

  const history: RecoveryHistoryEntry[] = []
  if (Array.isArray(raw['history'])) {
    for (const item of raw['history']) {
      const parsed = parseHistoryEntry(item)
      if (parsed !== undefined) history.push(parsed)
    }
  }

  const lastBoot = parseBootSummary(raw['lastBoot'])
  const localOverrides = isRecord(raw['localOverrides']) ? sanitizeConfigPatch(raw['localOverrides']) : undefined

  return {
    version: STATE_SCHEMA_VERSION,
    activeSessions,
    pausedSessions,
    circuitBreakers,
    history: history.slice(-MAX_HISTORY_ENTRIES),
    ...(lastBoot !== undefined ? { lastBoot } : {}),
    ...(localOverrides !== undefined && Object.keys(localOverrides).length > 0 ? { localOverrides } : {}),
  }
}

async function atomicWriteJson(filePath: string, payload: unknown): Promise<void> {
  const dir = dirname(filePath)
  await mkdir(dir, { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  const content = `${JSON.stringify(payload, null, 2)}\n`
  try {
    await writeFile(tmpPath, content, 'utf8')
    await rename(tmpPath, filePath)
  } catch (error) {
    await unlink(tmpPath).catch(() => {})
    throw error
  }
}

/** In-memory state backed by serialized atomic persistence on disk. */
export class AutoResumeStore {
  readonly filePath: string
  private doc: AutoResumeStateDocument = emptyStateDocument()
  private loaded = false
  private writeChain: Promise<void> = Promise.resolve()

  constructor(filePath: string = defaultStatePath()) {
    this.filePath = filePath
  }

  async load(): Promise<AutoResumeStateDocument> {
    if (this.loaded) return this.snapshot()
    try {
      const raw = await readFile(this.filePath, 'utf8')
      this.doc = decodeStateDocument(JSON.parse(raw))
    } catch {
      this.doc = emptyStateDocument()
    }
    this.loaded = true
    return this.snapshot()
  }

  snapshot(): AutoResumeStateDocument {
    return structuredClone(this.doc)
  }

  /** Synchronously mutate in-memory state and schedule a serialized atomic flush. */
  mutate(updater: (doc: AutoResumeStateDocument) => boolean | void): Promise<void> {
    const changed = updater(this.doc)
    if (changed === false) return this.writeChain
    this.pruneBoundedCollections()
    return this.persist()
  }

  /** Wait for every queued write to settle on disk. */
  flush(): Promise<void> {
    return this.writeChain
  }

  private persist(): Promise<void> {
    const copy = structuredClone(this.doc)
    const next = this.writeChain
      .catch(() => {})
      .then(() => atomicWriteJson(this.filePath, copy))
    this.writeChain = next.catch(() => {})
    return next
  }

  private pruneBoundedCollections(): void {
    if (this.doc.history.length > MAX_HISTORY_ENTRIES) {
      this.doc.history = this.doc.history.slice(-MAX_HISTORY_ENTRIES)
    }
    const breakerKeys = Object.keys(this.doc.circuitBreakers)
    if (breakerKeys.length > MAX_BREAKER_ENTRIES) {
      const sorted = breakerKeys
        .map((k) => {
          const b = this.doc.circuitBreakers[k]
          const latest = Math.max(b?.trippedAt ?? 0, ...(b?.attempts ?? [0]))
          return [k, latest] as const
        })
        .sort((a, b) => b[1] - a[1])
      const keep = new Set(sorted.slice(0, MAX_BREAKER_ENTRIES).map(([k]) => k))
      for (const k of breakerKeys) {
        if (!keep.has(k)) delete this.doc.circuitBreakers[k]
      }
    }
  }
}
