import { describe, expect, it } from 'vitest'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  analyzeJsonlTranscriptsBatch,
  analyzeSessionLog,
  analyzeSessionsBatch,
  type SessionEventLike,
  type SessionHeaderLike,
} from '../src/analyzer.ts'
import { DEFAULT_CONFIG } from '../src/config.ts'
import { executeAutoResumeCommand } from '../src/commands.ts'
import { isHostLocale, resolveHostLocale, t } from '../src/i18n.ts'
import {
  activeEngineName,
  classifyCommandInput,
  classifyCommandInputJs,
  classifyCommandsBatch,
  classifyCommandOpcodes,
  computeBackoffDelayMs,
  computeBackoffDelayMsJs,
  evaluateBreakerBudget,
  evaluateBreakerBudgetJs,
  loadNativeEngine,
  resetNativeEngineCache,
} from '../src/native.ts'
import { AutoResumeEngine, type AutoResumeHostBridge, type GoalViewLike, type LiveAgentLike } from '../src/recovery.ts'
import { AutoResumeStore, MAX_ACTIVE_SESSIONS } from '../src/store.ts'

async function makeTempStore(): Promise<{ dir: string; store: AutoResumeStore }> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ar-hardening-'))
  return { dir, store: new AutoResumeStore(join(dir, 'state.json')) }
}

function makeAgent(id: string, status: 'idle' | 'running' = 'idle'): LiveAgentLike & { followups: unknown[] } {
  const followups: unknown[] = []
  return {
    id,
    status,
    session: { id, header: { id, createdAt: 1_000_000 } },
    followups,
    followup(msg: unknown) {
      followups.push(msg)
    },
  }
}

describe('Ponytail hardening regressions', () => {
  it('deduplicates concurrent resumeSession() calls so followup is never sent twice', async () => {
    const { dir, store } = await makeTempStore()
    try {
      await store.load()
      const agent = makeAgent('sess-race', 'idle')
      let resolveCount = 0
      const host: AutoResumeHostBridge = {
        getConfig: () => ({ ...DEFAULT_CONFIG, startupDelaySeconds: 0, staggerMs: 0 }),
        getLiveAgent: () => undefined,
        listLiveAgents: () => [],
        loadSessionLog: async (id) => ({
          header: { id, createdAt: 1_000_000 },
          events: [{ seq: 0, type: 'turn/start', time: 1_001_000, data: { turn: 1 } }],
        }),
        resolveAgent: async () => {
          resolveCount += 1
          await new Promise((r) => setTimeout(r, 25))
          return agent
        },
        flushSession: async () => {},
        withoutInitiator: (fn) => fn(),
        isArchived: () => false,
      }
      const engine = new AutoResumeEngine(store, host, () => 1_002_000)
      await engine.initialize()

      const [r1, r2, r3] = await Promise.all([
        engine.resumeSession('sess-race'),
        engine.resumeSession('sess-race'),
        engine.resumeSession('sess-race'),
      ])
      expect(r1).toBe('resumed-turn')
      expect(r2).toBe('resumed-turn')
      expect(r3).toBe('resumed-turn')
      expect(resolveCount).toBe(1)
      expect(agent.followups).toHaveLength(1)
      await engine.dispose()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('resumeSession() returns exact skipped-no-work instead of leaking prior history outcome', async () => {
    const { dir, store } = await makeTempStore()
    try {
      await store.load()
      const agent = makeAgent('sess-ok', 'idle')
      const host: AutoResumeHostBridge = {
        getConfig: () => ({ ...DEFAULT_CONFIG, startupDelaySeconds: 0, staggerMs: 0 }),
        getLiveAgent: () => undefined,
        listLiveAgents: () => [],
        loadSessionLog: async (id) => {
          if (id === 'sess-ok') {
            return {
              header: { id, createdAt: 1_000_000 },
              events: [{ seq: 0, type: 'turn/start', time: 1_001_000, data: { turn: 1 } }],
            }
          }
          return {
            header: { id, createdAt: 1_000_000 },
            events: [
              { seq: 0, type: 'turn/start', time: 1_001_000, data: { turn: 1 } },
              { seq: 1, type: 'turn/end', time: 1_001_500, data: { reason: { kind: 'completed' } } },
            ],
          }
        },
        resolveAgent: async () => agent,
        flushSession: async () => {},
        withoutInitiator: (fn) => fn(),
        isArchived: () => false,
      }
      const engine = new AutoResumeEngine(store, host, () => 1_002_000)
      await engine.initialize()

      expect(await engine.resumeSession('sess-ok')).toBe('resumed-turn')
      expect(await engine.resumeSession('sess-completed')).toBe('skipped-no-work')
      await engine.dispose()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('stands down with skipped-busy when /goal is already armed instead of injecting a duplicate turn prompt', async () => {
    const { dir, store } = await makeTempStore()
    try {
      await store.load()
      const agent = makeAgent('sess-goal', 'idle')
      const armedGoal: GoalViewLike = {
        id: 'g-1',
        revision: 2,
        objective: 'Finish tests',
        phase: 'active',
        activation: 'armed',
        roundsStarted: 1,
        maxGoalRounds: 10,
      }
      let resumeGoalCalled = 0
      const host: AutoResumeHostBridge = {
        getConfig: () => ({ ...DEFAULT_CONFIG, startupDelaySeconds: 0, staggerMs: 0 }),
        getLiveAgent: () => undefined,
        listLiveAgents: () => [],
        loadSessionLog: async (id) => ({
          header: { id, createdAt: 1_000_000 },
          events: [
            { seq: 0, type: 'turn/start', time: 1_001_000, data: { turn: 1 } },
            {
              seq: 1,
              type: 'goal/change',
              time: 1_001_100,
              data: {
                operation: 'set',
                roundsStarted: 1,
                goal: { id: 'g-1', revision: 2, objective: 'Finish tests', phase: 'active', maxGoalRounds: 10 },
              },
            },
          ],
        }),
        resolveAgent: async () => agent,
        flushSession: async () => {},
        withoutInitiator: (fn) => fn(),
        isArchived: () => false,
        getGoal: () => armedGoal,
        resumeGoal: () => {
          resumeGoalCalled += 1
          return armedGoal
        },
      }
      const engine = new AutoResumeEngine(store, host, () => 1_002_000)
      await engine.initialize()

      const outcome = await engine.resumeSession('sess-goal')
      expect(outcome).toBe('skipped-busy')
      expect(resumeGoalCalled).toBe(0)
      expect(agent.followups).toHaveLength(0)
      await engine.dispose()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('scheduleBootRecovery() is idempotent and store backs up corrupt state & bounds activeSessions', async () => {
    const { dir, store } = await makeTempStore()
    try {
      await writeFile(store.filePath, '{corrupted json', 'utf8')
      const doc = await store.load()
      expect(doc.history).toEqual([])
      const files = await readdir(dir)
      expect(files.some((f) => f.includes('.corrupt-'))).toBe(true)

      await store.mutate((d) => {
        for (let i = 0; i < MAX_ACTIVE_SESSIONS + 25; i++) {
          d.activeSessions[`s-${i}`] = {
            sessionId: `s-${i}`,
            startedAt: i,
            updatedAt: i,
            hadRunningTurn: true,
            hadArmedGoal: false,
            awaitingUserInput: false,
          }
        }
        d.pausedSessions = ['p1', 'p2']
      })
      expect(Object.keys(store.snapshot().activeSessions)).toHaveLength(MAX_ACTIVE_SESSIONS)
      expect(store.isPaused('p1')).toBe(true)
      expect(store.isPaused('p999')).toBe(false)

      let listCalls = 0
      const host: AutoResumeHostBridge = {
        getConfig: () => ({ ...DEFAULT_CONFIG, startupDelaySeconds: 0, staggerMs: 0 }),
        getLiveAgent: () => undefined,
        listLiveAgents: () => [],
        listPersistedSessions: async () => {
          listCalls += 1
          return []
        },
        loadSessionLog: async () => undefined,
        resolveAgent: async () => makeAgent('x'),
        flushSession: async () => {},
        withoutInitiator: (fn) => fn(),
        isArchived: () => false,
      }
      const engine = new AutoResumeEngine(store, host)
      await engine.initialize()
      engine.scheduleBootRecovery()
      engine.scheduleBootRecovery()
      engine.scheduleBootRecovery()
      await new Promise((r) => setTimeout(r, 30))
      expect(listCalls).toBe(1)
      await engine.dispose()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('supports 8-language command aliases, fast locale resolution, and clock-skew-safe breaker budget', async () => {
    expect(isHostLocale('zh')).toBe(true)
    expect(isHostLocale('xx')).toBe(false)
    expect(resolveHostLocale('zh_CN.UTF-8')).toBe('zh')
    expect(resolveHostLocale('ja-JP')).toBe('ja')
    expect(resolveHostLocale('ko_KR')).toBe('ko')
    expect(t('en', 'cmdBreakersReset', { count: 4 })).toBe('Cleared 4 circuit-broken session(s).')

    const { dir, store } = await makeTempStore()
    try {
      await store.load()
      const host: AutoResumeHostBridge = {
        getConfig: () => ({ ...DEFAULT_CONFIG, startupDelaySeconds: 0, staggerMs: 0 }),
        getLiveAgent: () => undefined,
        listLiveAgents: () => [],
        loadSessionLog: async () => undefined,
        resolveAgent: async () => makeAgent('x'),
        flushSession: async () => {},
        withoutInitiator: (fn) => fn(),
        isArchived: () => false,
      }
      const engine = new AutoResumeEngine(store, host)
      const resZh = await executeAutoResumeCommand('状态', { engine, updateConfig: async () => {}, getLocale: () => 'zh' })
      expect(resZh.kind).toBe('success')
      expect(resZh.text).toContain('DSH 自动续跑')

      const resRu = await executeAutoResumeCommand('помощь', { engine, updateConfig: async () => {}, getLocale: () => 'ru' })
      expect(resRu.kind).toBe('success')
      expect(resRu.text).toContain('Команды')
      await engine.dispose()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('Rust N-API vs pure-TS 100% parity across transcript scan, JSONL scan, backoff math, breaker, and 8-locale commands', async () => {
    const prev = process.env['DSH_AUTO_RESUME_ENGINE']
    const dir = await mkdtemp(join(tmpdir(), 'dsh-ar-parity-'))
    try {
      process.env['DSH_AUTO_RESUME_ENGINE'] = 'auto'
      resetNativeEngineCache()
      const native = loadNativeEngine()
      if (native === null) {
        expect(activeEngineName()).toBe('ts-fallback')
        return
      }
      expect(activeEngineName()).toBe('rust-napi')

      const batch: Array<{ header: SessionHeaderLike; events: SessionEventLike[] }> = []
      const jsonlPaths: string[] = []
      for (let i = 0; i < 24; i++) {
        const header: SessionHeaderLike = {
          id: `sess-${i}`,
          createdAt: 1_700_000_000_000 + i * 1000,
          origin: i % 5 === 0 ? 'subagent' : 'web',
          ...(i % 5 === 0 ? { parentSession: 'sess-1', delegationDepth: 1 } : {}),
        }
        const events: SessionEventLike[] = [
          { seq: 0, type: 'session/title', time: 1_700_000_001_000 + i, data: { title: `Chat ${i}` } },
          { seq: 1, type: 'turn/start', time: 1_700_000_002_000 + i, data: { turn: 1 } },
        ]
        if (i % 3 === 0) {
          events.push({ seq: 2, type: 'turn/end', time: 1_700_000_003_000 + i, data: { reason: { kind: 'aborted', reason: { kind: 'disposed' } } } })
        } else if (i % 4 === 0) {
          events.push({ seq: 2, type: 'approval/asked', time: 1_700_000_002_500 + i, data: { callId: `c-${i}` } })
        } else if (i % 2 === 0) {
          events.push({ seq: 2, type: 'turn/end', time: 1_700_000_003_000 + i, data: { reason: { kind: 'completed' } } })
        }
        batch.push({ header, events })
        const p = join(dir, `sess-${i}.jsonl`)
        await writeFile(p, [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join('\n') + '\n', 'utf8')
        jsonlPaths.push(p)
      }

      const opts = { resumeSubagents: true, maxSubagentDepth: 3 }
      process.env['DSH_AUTO_RESUME_ENGINE'] = 'rust'
      resetNativeEngineCache()
      const rustBatch = analyzeSessionsBatch(batch, opts)
      const rustJsonl = analyzeJsonlTranscriptsBatch(jsonlPaths, opts)

      process.env['DSH_AUTO_RESUME_ENGINE'] = 'js'
      resetNativeEngineCache()
      const tsBatch = batch.map((b) => analyzeSessionLog(b.header, b.events, opts))
      const tsJsonl = analyzeJsonlTranscriptsBatch(jsonlPaths, opts)

      expect(rustBatch).toEqual(tsBatch)
      expect(rustJsonl).toEqual(tsJsonl)

      // Backoff & jitter parity
      process.env['DSH_AUTO_RESUME_ENGINE'] = 'rust'
      resetNativeEngineCache()
      for (let slot = 0; slot < 8; slot++) {
        for (let attempt = 1; attempt <= 4; attempt++) {
          const seed = `boot42:sess-${slot}`
          expect(computeBackoffDelayMs(slot, attempt, 1500, 12_000, seed)).toBe(
            computeBackoffDelayMsJs(slot, attempt, 1500, 12_000, seed),
          )
        }
      }

      // Breaker budget parity (including clock skew)
      const attempts = [100_000, 150_000, 999_999_999]
      expect(evaluateBreakerBudget(attempts, 200_000, 120_000, 3)).toEqual(
        evaluateBreakerBudgetJs(attempts, 200_000, 120_000, 3),
      )

      // 8-language command classifier parity
      const samples = ['', 'status', '状态', '再開 s1', '일시정지', 'ayuda', 'historique', 'zurücksetzen', 'продолжить s2', 'unknown-cmd']
      for (const s of samples) {
        expect(classifyCommandInput(s)).toEqual(classifyCommandInputJs(s))
      }
      for (const s of samples) {
        expect(JSON.parse(native.classifyCommandJson(s))).toEqual(classifyCommandInputJs(s))
      }
      expect(classifyCommandsBatch(samples)).toEqual(samples.map(classifyCommandInputJs))
      const blob = samples.join('\n')
      process.env['DSH_AUTO_RESUME_ENGINE'] = 'rust'
      resetNativeEngineCache()
      const rustOpcodes = Array.from(classifyCommandOpcodes(blob))
      process.env['DSH_AUTO_RESUME_ENGINE'] = 'js'
      resetNativeEngineCache()
      const jsOpcodes = Array.from(classifyCommandOpcodes(blob))
      expect(rustOpcodes).toEqual(jsOpcodes)
    } finally {
      if (prev === undefined) delete process.env['DSH_AUTO_RESUME_ENGINE']
      else process.env['DSH_AUTO_RESUME_ENGINE'] = prev
      resetNativeEngineCache()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
