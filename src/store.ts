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
 * Writes use exclusive temp files (`O_CREAT|O_EXCL`, mode `0600`), explicit `fsync()`,
 * and atomic `rename()`, with write coalescing under bursty event traffic and
 * O(1) in-memory lookup indexes (`pausedSet`).
 *
 * @module dsh-auto-resume/store
 */

import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { ResolvedAutoResumeConfig } from './config.ts'
import { sanitizeConfigPatch } from './config.ts'

export const STATE_SCHEMA_VERSION = 1
export const MAX_HISTORY_ENTRIES = 50
export const MAX_BREAKER_ENTRIES = 200
export const MAX_ACTIVE_SESSIONS = 200
export const MAX_PAUSED_SESSIONS = 1000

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

function isSafeKey(key: string): boolean {
  return key.length > 0 && key !== '__proto__' && key !== 'constructor' && key !== 'prototype'
}

function parseActiveSession(key: string, value: unknown): ActiveSessionRecord | undefined {
  if (!isSafeKey(key) || !isRecord(value)) return undefined
  const rawId = typeof value['sessionId'] === 'string' && isSafeKey(value['sessionId']) ? value['sessionId'] : key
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
    sessionId: rawId,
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
  const startedAt = typeof value['startedAt'] === 'number' && Number.isFinite(value['startedAt']) ? value['startedAt'] : undefined
  if (bootId === undefined || startedAt === undefined) return undefined
  const completedAt = typeof value['completedAt'] === 'number' && Number.isFinite(value['completedAt']) ? value['completedAt'] : undefined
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
    ? [...new Set(raw['pausedSessions'].filter((s): s is string => typeof s === 'string' && s.length > 0))].slice(-MAX_PAUSED_SESSIONS)
    : []

  const circuitBreakers: Record<string, CircuitBreakerRecord> = {}
  if (isRecord(raw['circuitBreakers'])) {
    for (const [k, v] of Object.entries(raw['circuitBreakers'])) {
      if (!isSafeKey(k)) continue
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
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  const content = `${JSON.stringify(payload, null, 2)}\n`
  let fh: Awaited<ReturnType<typeof open>> | undefined
  try {
    fh = await open(tmpPath, 'wx', 0o600)
    await fh.writeFile(content, 'utf8')
    await fh.sync()
    await fh.close()
    fh = undefined
    await rename(tmpPath, filePath)
  } catch (error) {
    if (fh !== undefined) {
      await fh.close().catch(() => {})
    }
    await unlink(tmpPath).catch(() => {})
    throw error
  }
}

/** In-memory state backed by coalesced, fsync-durable atomic persistence and O(1) lookup sets. */
export class AutoResumeStore {
  readonly filePath: string
  private doc: AutoResumeStateDocument = emptyStateDocument()
  private pausedSet = new Set<string>()
  private loaded = false
  private dirty = false
  private activeWrite: Promise<void> | undefined

  constructor(filePath: string = defaultStatePath()) {
    this.filePath = filePath
  }

  async load(): Promise<AutoResumeStateDocument> {
    if (this.loaded) return this.snapshot()
    try {
      const raw = await readFile(this.filePath, 'utf8')
      this.doc = decodeStateDocument(JSON.parse(raw))
    } catch (error) {
      // Preserve corrupt state files for forensic inspection instead of silently discarding them.
      const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
      if (code !== 'ENOENT') {
        const backup = `${this.filePath}.corrupt-${Date.now()}`
        await rename(this.filePath, backup).catch(() => {})
      }
      this.doc = emptyStateDocument()
    }
    this.rebuildIndexes()
    this.loaded = true
    return this.snapshot()
  }

  /** O(1) paused-session check (avoids structuredClone + O(N) array scan). */
  isPaused(sessionId: string): boolean {
    return this.pausedSet.has(sessionId)
  }

  /** O(1) read of a single active session record without cloning the entire store. */
  getActiveSession(sessionId: string): ActiveSessionRecord | undefined {
    return this.doc.activeSessions[sessionId]
  }

  /** O(1) read of a single circuit breaker record without cloning the entire store. */
  getCircuitBreaker(sessionId: string): CircuitBreakerRecord | undefined {
    return this.doc.circuitBreakers[sessionId]
  }

  snapshot(): AutoResumeStateDocument {
    return structuredClone(this.doc)
  }

  /** Synchronously mutate in-memory state and schedule a coalesced atomic flush. */
  mutate(updater: (doc: AutoResumeStateDocument) => boolean | void): Promise<void> {
    const changed = updater(this.doc)
    if (changed === false) return this.flush()
    this.pruneBoundedCollections()
    this.rebuildIndexes()
    return this.schedulePersist()
  }

  /** Wait for every queued write (including coalesced mutations) to settle on disk. */
  async flush(): Promise<void> {
    while (this.activeWrite !== undefined) {
      await this.activeWrite.catch(() => {})
    }
  }

  private schedulePersist(): Promise<void> {
    this.dirty = true
    if (this.activeWrite === undefined) {
      this.activeWrite = this.drainWrites().finally(() => {
        this.activeWrite = undefined
      })
    }
    return this.activeWrite
  }

  private async drainWrites(): Promise<void> {
    while (this.dirty) {
      this.dirty = false
      const copy = structuredClone(this.doc)
      await atomicWriteJson(this.filePath, copy)
    }
  }

  private rebuildIndexes(): void {
    this.pausedSet = new Set(this.doc.pausedSessions)
  }

  private pruneBoundedCollections(): void {
    if (this.doc.history.length > MAX_HISTORY_ENTRIES) {
      this.doc.history = this.doc.history.slice(-MAX_HISTORY_ENTRIES)
    }
    if (this.doc.pausedSessions.length > MAX_PAUSED_SESSIONS) {
      this.doc.pausedSessions = this.doc.pausedSessions.slice(-MAX_PAUSED_SESSIONS)
    }
    const activeKeys = Object.keys(this.doc.activeSessions)
    if (activeKeys.length > MAX_ACTIVE_SESSIONS) {
      const sorted = activeKeys
        .map((k) => [k, this.doc.activeSessions[k]?.updatedAt ?? 0] as const)
        .sort((a, b) => b[1] - a[1])
      const keep = new Set(sorted.slice(0, MAX_ACTIVE_SESSIONS).map(([k]) => k))
      for (const k of activeKeys) {
        if (!keep.has(k)) delete this.doc.activeSessions[k]
      }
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
