/**
 * Optional Rust N-API v3 accelerator bridge (`rust/resume-fast`) with 100% parity
 * pure-TypeScript fallbacks. Controlled via `DSH_AUTO_RESUME_ENGINE=auto|rust|js`.
 *
 * @module dsh-auto-resume/native
 */

import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface ResumeFastNativeAddon {
  resumeFastVersion: () => string
  analyzeSessionsBatchJson: (itemsJson: string, optionsJson?: string | null) => string
  analyzeJsonlFilesBatchJson: (pathsJson: string, optionsJson?: string | null) => string
  computeBackoffDelayMs: (
    slotIndex: number,
    attempt: number,
    staggerMs: number,
    maxBackoffMs: number,
    seed: string,
  ) => number
  evaluateBreakerBudgetJson: (
    attempts: number[],
    nowMs: number,
    windowMs: number,
    maxResumes: number,
  ) => string
  planRecoveryScheduleJson: (
    itemsJson: string,
    staggerMs: number,
    maxBackoffMs: number,
    bootId: string,
  ) => string
  resolveLocaleFast: (raw: string) => string | null
  classifyCommandJson: (rawInput: string) => string
  classifyCommandsBatchJson: (inputsJson: string) => string
  classifyCommandsOpcodes: (linesBlob: string) => Buffer
}

export interface BreakerBudgetEvaluation {
  tripped: boolean
  recentAttempts: number
  remainingBudget: number
  nextEligibleAt: number
}

export interface ClassifiedCommand {
  canonical: string
  subArg: string | null
  detectedLocale: string | null
  known: boolean
}

const CLOCK_SKEW_TOLERANCE_MS = 60_000

let cachedAddon: ResumeFastNativeAddon | null | undefined = undefined

export function getResumeEngineMode(): 'auto' | 'rust' | 'js' {
  const raw = (process.env['DSH_AUTO_RESUME_ENGINE'] ?? 'auto').toLowerCase()
  if (raw === 'rust' || raw === 'js' || raw === 'auto') return raw
  return 'auto'
}

export function resetNativeEngineCache(): void {
  cachedAddon = undefined
}

export function loadNativeEngine(): ResumeFastNativeAddon | null {
  const mode = getResumeEngineMode()
  if (mode === 'js') return null
  if (cachedAddon !== undefined) return cachedAddon

  try {
    const here = dirname(fileURLToPath(import.meta.url))
    const candidates = [
      join(here, '..', 'rust', 'resume-fast', 'resume_fast.node'),
      join(here, '..', 'rust', 'resume-fast', 'target', 'release', 'libresume_fast.so'),
    ]
    const req = createRequire(import.meta.url)
    for (const candidate of candidates) {
      if (!existsSync(candidate)) continue
      try {
        const mod = req(candidate) as Partial<ResumeFastNativeAddon>
        if (
          mod !== null
          && typeof mod === 'object'
          && typeof mod.computeBackoffDelayMs === 'function'
          && typeof mod.analyzeSessionsBatchJson === 'function'
          && typeof mod.classifyCommandJson === 'function'
        ) {
          cachedAddon = mod as ResumeFastNativeAddon
          return cachedAddon
        }
      } catch {
        // Fall through to next candidate or pure-TS fallback.
      }
    }
  } catch {
    // Non-file URL or restricted host environment: fall back cleanly.
  }

  cachedAddon = null
  if (mode === 'rust') {
    throw new Error('DSH_AUTO_RESUME_ENGINE=rust requested, but rust/resume-fast native addon is unavailable')
  }
  return null
}

export function activeEngineName(): 'rust-napi' | 'ts-fallback' {
  return loadNativeEngine() !== null ? 'rust-napi' : 'ts-fallback'
}

const MASK_64 = (1n << 64n) - 1n

/** Bit-for-bit identical FNV-1a + SplitMix64 deterministic jitter matching rust/resume-fast. */
function deterministicJitterUnitJs(seed: string, slot: number, attempt: number): number {
  let h = 0xcbf29ce484222325n
  const bytes = Buffer.from(seed, 'utf8')
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]!)
    h = (h * 0x100000001b3n) & MASK_64
  }
  h ^= BigInt(slot >>> 0) | (BigInt(attempt >>> 0) << 32n)
  h = (h + 0x9e3779b97f4a7c15n) & MASK_64
  h = ((h ^ (h >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64
  h = ((h ^ (h >> 27n)) * 0x94d049bb133111ebn) & MASK_64
  h ^= h >> 31n
  const norm = Number(h >> 11n) / 9007199254740992 // 2^53
  return norm * 2.0 - 1.0
}

export function computeBackoffDelayMsJs(
  slotIndex: number,
  attempt: number,
  staggerMs: number,
  maxBackoffMs: number,
  seed: string,
): number {
  const safeStagger = Math.max(0, Math.trunc(staggerMs))
  if (safeStagger === 0) return 0
  const safeSlot = Math.max(0, Math.trunc(slotIndex))
  const safeAttempt = Math.max(0, Math.trunc(attempt))
  if (safeSlot === 0 && safeAttempt <= 1) return 0
  const cap = Math.min(30_000, Math.max(safeStagger, Math.trunc(maxBackoffMs)))
  const shift = Math.min(4, Math.max(0, safeAttempt - 1))
  const expBase = Math.min(cap, safeStagger * (1 << shift))
  const jitterRatio = deterministicJitterUnitJs(seed, safeSlot, safeAttempt) * 0.15
  const adjusted = Math.round(expBase * (1 + jitterRatio))
  return Math.max(0, Math.min(cap, adjusted))
}

/** Compute deterministic exponential backoff + bounded ±15% decorrelated jitter. */
export function computeBackoffDelayMs(
  slotIndex: number,
  attempt: number,
  staggerMs: number,
  maxBackoffMs: number,
  seed: string,
): number {
  const native = loadNativeEngine()
  if (native !== null) {
    return native.computeBackoffDelayMs(
      Math.max(0, Math.trunc(slotIndex)),
      Math.max(0, Math.trunc(attempt)),
      Math.max(0, Math.trunc(staggerMs)),
      Math.max(0, Math.trunc(maxBackoffMs)),
      seed,
    )
  }
  return computeBackoffDelayMsJs(slotIndex, attempt, staggerMs, maxBackoffMs, seed)
}

export function evaluateBreakerBudgetJs(
  attempts: readonly number[],
  nowMs: number,
  windowMs: number,
  maxResumes: number,
): BreakerBudgetEvaluation {
  const win = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 900_000
  const recent: number[] = []
  for (let i = 0; i < attempts.length; i++) {
    const ts = attempts[i]!
    if (Number.isFinite(ts) && ts <= nowMs + CLOCK_SKEW_TOLERANCE_MS && nowMs - ts <= win) {
      recent.push(ts)
    }
  }
  recent.sort((a, b) => a - b)
  const count = recent.length
  const tripped = count >= maxResumes
  const remainingBudget = Math.max(0, maxResumes - count)
  const nextEligibleAt = tripped && recent[0] !== undefined ? recent[0] + win : nowMs
  return { tripped, recentAttempts: count, remainingBudget, nextEligibleAt }
}

/** Clock-skew-safe sliding-window circuit breaker budget check. */
export function evaluateBreakerBudget(
  attempts: readonly number[],
  nowMs: number,
  windowMs: number,
  maxResumes: number,
): BreakerBudgetEvaluation {
  const native = loadNativeEngine()
  if (native !== null) {
    return JSON.parse(
      native.evaluateBreakerBudgetJson(
        Array.isArray(attempts) ? [...attempts] : [],
        nowMs,
        windowMs,
        Math.max(1, Math.trunc(maxResumes)),
      ),
    ) as BreakerBudgetEvaluation
  }
  return evaluateBreakerBudgetJs(attempts, nowMs, windowMs, maxResumes)
}

const COMMAND_ALIAS_MAP = new Map<string, readonly [string, string]>([
  // English
  ['status', ['status', 'en']],
  ['help', ['help', 'en']],
  ['-h', ['help', 'en']],
  ['--help', ['help', 'en']],
  ['on', ['on', 'en']],
  ['enable', ['on', 'en']],
  ['off', ['off', 'en']],
  ['disable', ['off', 'en']],
  ['subagents', ['subagents', 'en']],
  ['teammates', ['subagents', 'en']],
  ['now', ['now', 'en']],
  ['scan', ['now', 'en']],
  ['run', ['now', 'en']],
  ['resume', ['resume', 'en']],
  ['pause', ['pause', 'en']],
  ['exclude', ['pause', 'en']],
  ['allow', ['allow', 'en']],
  ['include', ['allow', 'en']],
  ['unpause', ['allow', 'en']],
  ['reset', ['reset', 'en']],
  ['unblock', ['reset', 'en']],
  ['history', ['history', 'en']],
  ['log', ['history', 'en']],
  ['clear-history', ['clear-history', 'en']],
  ['clear', ['clear-history', 'en']],
  // Chinese
  ['状态', ['status', 'zh']],
  ['帮助', ['help', 'zh']],
  ['开启', ['on', 'zh']],
  ['启用', ['on', 'zh']],
  ['关闭', ['off', 'zh']],
  ['禁用', ['off', 'zh']],
  ['子代理', ['subagents', 'zh']],
  ['团队', ['subagents', 'zh']],
  ['立即', ['now', 'zh']],
  ['扫描', ['now', 'zh']],
  ['恢复', ['resume', 'zh']],
  ['续跑', ['resume', 'zh']],
  ['暂停', ['pause', 'zh']],
  ['排除', ['pause', 'zh']],
  ['允许', ['allow', 'zh']],
  ['取消暂停', ['allow', 'zh']],
  ['重置', ['reset', 'zh']],
  ['解封', ['reset', 'zh']],
  ['历史', ['history', 'zh']],
  ['记录', ['history', 'zh']],
  ['清空', ['clear-history', 'zh']],
  ['清空历史', ['clear-history', 'zh']],
  // Japanese
  ['ステータス', ['status', 'ja']],
  ['ヘルプ', ['help', 'ja']],
  ['オン', ['on', 'ja']],
  ['有効', ['on', 'ja']],
  ['オフ', ['off', 'ja']],
  ['無効', ['off', 'ja']],
  ['サブエージェント', ['subagents', 'ja']],
  ['今すぐ', ['now', 'ja']],
  ['スキャン', ['now', 'ja']],
  ['再開', ['resume', 'ja']],
  ['一時停止', ['pause', 'ja']],
  ['除外', ['pause', 'ja']],
  ['許可', ['allow', 'ja']],
  ['リセット', ['reset', 'ja']],
  ['履歴', ['history', 'ja']],
  ['履歴クリア', ['clear-history', 'ja']],
  // Korean
  ['상태', ['status', 'ko']],
  ['도움말', ['help', 'ko']],
  ['켜기', ['on', 'ko']],
  ['활성화', ['on', 'ko']],
  ['끄기', ['off', 'ko']],
  ['비활성화', ['off', 'ko']],
  ['서브에이전트', ['subagents', 'ko']],
  ['지금', ['now', 'ko']],
  ['스캔', ['now', 'ko']],
  ['재개', ['resume', 'ko']],
  ['일시정지', ['pause', 'ko']],
  ['제외', ['pause', 'ko']],
  ['허용', ['allow', 'ko']],
  ['초기화', ['reset', 'ko']],
  ['기록', ['history', 'ko']],
  ['기록삭제', ['clear-history', 'ko']],
  // Spanish
  ['estado', ['status', 'es']],
  ['ayuda', ['help', 'es']],
  ['activar', ['on', 'es']],
  ['desactivar', ['off', 'es']],
  ['subagentes', ['subagents', 'es']],
  ['ahora', ['now', 'es']],
  ['escanear', ['now', 'es']],
  ['reanudar', ['resume', 'es']],
  ['pausar', ['pause', 'es']],
  ['excluir', ['pause', 'es']],
  ['permitir', ['allow', 'es']],
  ['reiniciar', ['reset', 'es']],
  ['historial', ['history', 'es']],
  ['limpiar', ['clear-history', 'es']],
  // French
  ['statut', ['status', 'fr']],
  ['aide', ['help', 'fr']],
  ['activer-fr', ['on', 'fr']],
  ['allumer', ['on', 'fr']],
  ['desactiver', ['off', 'fr']],
  ['désactiver', ['off', 'fr']],
  ['maintenant', ['now', 'fr']],
  ['reprendre', ['resume', 'fr']],
  ['exclure', ['pause', 'fr']],
  ['autoriser', ['allow', 'fr']],
  ['reinitialiser', ['reset', 'fr']],
  ['réinitialiser', ['reset', 'fr']],
  ['historique', ['history', 'fr']],
  ['effacer', ['clear-history', 'fr']],
  // German
  ['hilfe', ['help', 'de']],
  ['ein', ['on', 'de']],
  ['aus', ['off', 'de']],
  ['jetzt', ['now', 'de']],
  ['fortsetzen', ['resume', 'de']],
  ['pausieren', ['pause', 'de']],
  ['ausschliessen', ['pause', 'de']],
  ['ausschließen', ['pause', 'de']],
  ['erlauben', ['allow', 'de']],
  ['zuruecksetzen', ['reset', 'de']],
  ['zurücksetzen', ['reset', 'de']],
  ['verlauf', ['history', 'de']],
  ['leeren', ['clear-history', 'de']],
  // Russian
  ['статус', ['status', 'ru']],
  ['помощь', ['help', 'ru']],
  ['справка', ['help', 'ru']],
  ['вкл', ['on', 'ru']],
  ['включить', ['on', 'ru']],
  ['выкл', ['off', 'ru']],
  ['выключить', ['off', 'ru']],
  ['субагенты', ['subagents', 'ru']],
  ['сейчас', ['now', 'ru']],
  ['сканировать', ['now', 'ru']],
  ['продолжить', ['resume', 'ru']],
  ['пауза', ['pause', 'ru']],
  ['исключить', ['pause', 'ru']],
  ['разрешить', ['allow', 'ru']],
  ['сброс', ['reset', 'ru']],
  ['сбросить', ['reset', 'ru']],
  ['история', ['history', 'ru']],
  ['журнал', ['history', 'ru']],
  ['очистить', ['clear-history', 'ru']],
])

export function classifyCommandInputJs(rawInput: string): ClassifiedCommand {
  const trimmed = rawInput.trim()
  if (trimmed.length === 0) {
    return { canonical: 'status', subArg: null, detectedLocale: null, known: true }
  }
  const tokens = trimmed.split(/\s+/)
  const first = tokens[0]!.toLowerCase()
  const subArg = tokens[1] ?? null
  const hit = COMMAND_ALIAS_MAP.get(first)
  if (hit !== undefined) {
    return { canonical: hit[0], subArg, detectedLocale: hit[1], known: true }
  }
  return { canonical: first, subArg, detectedLocale: null, known: false }
}

const CANONICAL_OPCODE: Readonly<Record<string, number>> = {
  status: 1,
  help: 2,
  on: 3,
  off: 4,
  subagents: 5,
  now: 6,
  resume: 7,
  pause: 8,
  allow: 9,
  reset: 10,
  history: 11,
  'clear-history': 12,
}

/** Multi-locale (8-language) command classifier (O(1) in-process Map lookup). */
export function classifyCommandInput(rawInput: string): ClassifiedCommand {
  return classifyCommandInputJs(rawInput)
}

export function classifyCommandsBatch(inputs: readonly string[]): ClassifiedCommand[] {
  return inputs.map((s) => classifyCommandInputJs(s))
}

/** Zero-JSON bulk 8-language command opcode classifier (Rust N-API Buffer accelerated). */
export function classifyCommandOpcodes(linesBlob: string): Uint8Array {
  const native = loadNativeEngine()
  if (native !== null) {
    return native.classifyCommandsOpcodes(linesBlob)
  }
  const lines = linesBlob.split('\n')
  const out = new Uint8Array(lines.length)
  for (let i = 0; i < lines.length; i++) {
    const c = classifyCommandInputJs(lines[i]!)
    out[i] = c.known ? (CANONICAL_OPCODE[c.canonical] ?? 0) : 0
  }
  return out
}
