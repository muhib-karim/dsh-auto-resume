import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type ResolvedAutoResumeConfig } from '../src/config.ts'
import {
  AutoResumeEngine,
  type AutoResumeHostBridge,
  type GoalViewLike,
  type LiveAgentLike,
} from '../src/recovery.ts'
import type { SessionEventLike, SessionHeaderLike } from '../src/analyzer.ts'
import { AutoResumeStore } from '../src/store.ts'

const tempDirs: string[] = []

async function makeStore(): Promise<AutoResumeStore> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ar-test-'))
  tempDirs.push(dir)
  return new AutoResumeStore(join(dir, 'state.json'))
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) await rm(dir, { recursive: true, force: true })
  }
})

interface FakeSessionRecord {
  header: SessionHeaderLike
  events: SessionEventLike[]
  archived?: boolean
  goal?: GoalViewLike
  pendingInbox?: Array<{ id: string; text: string }>
  liveStatus?: 'idle' | 'running'
}

function createFakeHost(
  sessions: Record<string, FakeSessionRecord>,
  configOverrides: Partial<ResolvedAutoResumeConfig> = {},
) {
  let config: ResolvedAutoResumeConfig = {
    ...DEFAULT_CONFIG,
    startupDelaySeconds: 0,
    staggerMs: 0,
    ...configOverrides,
  }
  const followups: Array<{ sessionId: string; message: unknown }> = []
  const goalResumes: Array<{ sessionId: string; id: string; revision: number }> = []
  const flushed: string[] = []
  const liveAgents = new Map<string, LiveAgentLike>()

  function buildAgent(id: string): LiveAgentLike {
    const existing = liveAgents.get(id)
    if (existing !== undefined) return existing
    const rec = sessions[id]
    if (rec === undefined) throw new Error(`missing session ${id}`)
    const queued = [...(rec.pendingInbox ?? [])]
    const agent: LiveAgentLike = {
      id,
      status: rec.liveStatus ?? 'idle',
      session: {
        id,
        header: rec.header,
        snapshotEvents: () => rec.events,
      },
      inbox: {
        get hasPending() { return queued.length > 0 },
        get nextTurn() { return queued },
        nextStep: [],
        remove: (mid: string) => {
          const idx = queued.findIndex((m) => m.id === mid)
          if (idx >= 0) queued.splice(idx, 1)
        },
      },
      followup: (message: unknown) => {
        followups.push({ sessionId: id, message })
      },
    }
    liveAgents.set(id, agent)
    return agent
  }

  for (const [id, rec] of Object.entries(sessions)) {
    if (rec.liveStatus === 'running') buildAgent(id)
  }

  const bridge: AutoResumeHostBridge = {
    getConfig: () => config,
    getLiveAgent: (id) => liveAgents.get(id),
    listLiveAgents: () => [...liveAgents.values()],
    listPersistedSessions: async () => Object.values(sessions).map((s) => s.header),
    loadSessionLog: async (id) => {
      const rec = sessions[id]
      return rec === undefined ? undefined : { header: rec.header, events: rec.events }
    },
    resolveAgent: async (id) => buildAgent(id),
    flushSession: async (s) => { flushed.push(s.id) },
    withoutInitiator: async (fn) => fn(),
    isArchived: (id) => sessions[id]?.archived === true,
    getGoal: (agent) => sessions[agent.id]?.goal,
    resumeGoal: (agent, ref) => {
      goalResumes.push({ sessionId: agent.id, id: ref.id, revision: ref.revision })
      const rec = sessions[agent.id]
      if (rec?.goal !== undefined) {
        rec.goal = { ...rec.goal, revision: ref.revision + 1, phase: 'active', activation: 'armed' }
        return rec.goal
      }
      return undefined
    },
  }

  return {
    bridge,
    followups,
    goalResumes,
    flushed,
    setConfig: (patch: Partial<ResolvedAutoResumeConfig>) => { config = { ...config, ...patch } },
  }
}

describe('AutoResumeEngine', () => {
  it('tracks a live turn across graceful restart and auto-resumes on next boot', async () => {
    const store = await makeStore()
    const now = 1_700_000_000_000
    const sessions: Record<string, FakeSessionRecord> = {
      'sess-1': {
        header: { id: 'sess-1', createdAt: now - 30_000 },
        events: [
          { seq: 0, type: 'session/title', time: now - 25_000, data: { title: 'Refactor API' } },
          { seq: 1, type: 'turn/start', time: now - 20_000, data: { turn: 1 } },
        ],
      },
    }

    // Boot 1: track live turn and graceful restart (`aborted/disposed`).
    const host1 = createFakeHost(sessions)
    const engine1 = new AutoResumeEngine(store, host1.bridge, () => now - 10_000)
    await engine1.initialize()
    engine1.onSessionEvent(
      { id: 'sess-1', header: sessions['sess-1']!.header },
      { seq: 1, type: 'turn/start', time: now - 20_000, data: { turn: 1 } },
    )
    engine1.onSessionEvent(
      { id: 'sess-1', header: sessions['sess-1']!.header },
      {
        seq: 2,
        type: 'turn/end',
        time: now - 10_000,
        data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'disposed' } } },
      },
    )
    sessions['sess-1']!.events.push({
      seq: 2,
      type: 'turn/end',
      time: now - 10_000,
      data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'disposed' } } },
    })
    await engine1.dispose()

    // Ledger must retain `sess-1` across shutdown!
    expect(store.snapshot().activeSessions['sess-1']?.interruptedReason).toBe('disposed')

    // Boot 2: fresh engine instance loads same state file & resumes `sess-1`.
    const store2 = new AutoResumeStore(store.filePath)
    const host2 = createFakeHost(sessions)
    const engine2 = new AutoResumeEngine(store2, host2.bridge, () => now)
    await engine2.initialize()
    const summary = await engine2.scanAndResume('boot')

    expect(summary.resumed).toBe(1)
    expect(summary.failed).toBe(0)
    expect(host2.followups).toHaveLength(1)
    expect(host2.followups[0]!.sessionId).toBe('sess-1')
    const msg = host2.followups[0]!.message as { role: string; source: Record<string, unknown>; content: Array<{ text: string }> }
    expect(msg.role).toBe('user')
    expect(msg.source['kind']).toBe('user')
    expect(msg.source['autoResume']).toBe(true)
    expect(msg.content[0]!.text).toBe(DEFAULT_CONFIG.continuePrompt)
    expect(host2.flushed).toContain('sess-1')
    await engine2.dispose()
  })

  it('re-arms active /goal natively instead of sending duplicate Continue', async () => {
    const store = await makeStore()
    const now = 1_700_000_000_000
    const sessions: Record<string, FakeSessionRecord> = {
      'goal-1': {
        header: { id: 'goal-1', createdAt: now - 60_000 },
        events: [
          { seq: 0, type: 'turn/start', time: now - 50_000, data: { turn: 1 } },
          {
            seq: 1,
            type: 'goal/change',
            time: now - 49_000,
            data: {
              operation: 'create',
              roundsStarted: 0,
              goal: { id: 'g-1', revision: 1, objective: 'Ship v1', phase: 'active', maxGoalRounds: 10 },
            },
          },
          { seq: 2, type: 'turn/end', time: now - 40_000, data: { turn: 1, reason: { kind: 'interrupted' } } },
        ],
        goal: { id: 'g-1', revision: 1, objective: 'Ship v1', phase: 'active', activation: 'disarmed', roundsStarted: 0, maxGoalRounds: 10 },
      },
    }

    const host = createFakeHost(sessions)
    const engine = new AutoResumeEngine(store, host.bridge, () => now)
    await engine.initialize()
    const summary = await engine.scanAndResume('boot')

    expect(summary.resumed).toBe(1)
    expect(host.goalResumes).toEqual([{ sessionId: 'goal-1', id: 'g-1', revision: 1 }])
    expect(host.followups).toHaveLength(0)
    expect(engine.getStatus().history[0]?.outcome).toBe('rearmed-goal')
    await engine.dispose()
  })

  it('wakes persisted pending inbox messages without injecting duplicate prompts', async () => {
    const store = await makeStore()
    const now = 1_700_000_000_000
    const sessions: Record<string, FakeSessionRecord> = {
      'inbox-1': {
        header: { id: 'inbox-1', createdAt: now - 30_000 },
        events: [{ seq: 0, type: 'turn/start', time: now - 10_000, data: { turn: 1 } }],
        pendingInbox: [{ id: 'msg-queued-1', text: 'Next step please' }],
      },
    }

    const host = createFakeHost(sessions)
    const engine = new AutoResumeEngine(store, host.bridge, () => now)
    await engine.initialize()
    const summary = await engine.scanAndResume('boot')

    expect(summary.resumed).toBe(1)
    expect(host.followups).toHaveLength(1)
    expect((host.followups[0]!.message as { id: string }).id).toBe('msg-queued-1')
    expect(engine.getStatus().history[0]?.outcome).toBe('woke-inbox')
    await engine.dispose()
  })

  it('trips crash-loop circuit breaker after maxAutoResumesPerSession and clears on human input or reset', async () => {
    const store = await makeStore()
    let clock = 1_700_000_000_000
    const sessions: Record<string, FakeSessionRecord> = {
      'loop-1': {
        header: { id: 'loop-1', createdAt: clock - 10_000 },
        events: [{ seq: 0, type: 'turn/start', time: clock - 5_000, data: { turn: 1 } }],
      },
    }

    const host = createFakeHost(sessions, { maxAutoResumesPerSession: 2, cooldownWindowMinutes: 15 })
    const engine = new AutoResumeEngine(store, host.bridge, () => clock)
    await engine.initialize()

    const r1 = await engine.scanAndResume('boot')
    expect(r1.resumed).toBe(1)
    clock += 60_000
    const r2 = await engine.scanAndResume('boot')
    expect(r2.resumed).toBe(1)
    clock += 60_000
    const r3 = await engine.scanAndResume('boot')
    expect(r3.resumed).toBe(0)
    expect(r3.circuitBroken).toBe(1)
    expect(engine.getStatus().circuitBrokenSessions).toHaveLength(1)

    // Resetting clears the breaker and allows resume again.
    const cleared = await engine.resetCircuitBreakers()
    expect(cleared).toBe(1)
    const r4 = await engine.scanAndResume('manual')
    expect(r4.resumed).toBe(1)

    // Human message also clears breaker automatically.
    engine.onSessionEvent(
      { id: 'loop-1', header: sessions['loop-1']!.header },
      { seq: 5, type: 'user/message', time: clock + 1000, data: { source: { kind: 'user' } } },
    )
    await store.flush()
    expect(store.snapshot().circuitBreakers['loop-1']).toBeUndefined()
    await engine.dispose()
  })

  it('skips archived, paused, stale, awaiting-input, and mode-filtered sessions', async () => {
    const store = await makeStore()
    const now = 1_700_000_000_000
    const sessions: Record<string, FakeSessionRecord> = {
      'arch-1': {
        header: { id: 'arch-1', createdAt: now - 10_000 },
        events: [{ seq: 0, type: 'turn/start', time: now - 5_000, data: { turn: 1 } }],
        archived: true,
      },
      'paused-1': {
        header: { id: 'paused-1', createdAt: now - 10_000 },
        events: [{ seq: 0, type: 'turn/start', time: now - 5_000, data: { turn: 1 } }],
      },
      'stale-1': {
        header: { id: 'stale-1', createdAt: now - 999 * 60_000 },
        events: [{ seq: 0, type: 'turn/start', time: now - 120 * 60_000, data: { turn: 1 } }],
      },
      'await-1': {
        header: { id: 'await-1', createdAt: now - 10_000 },
        events: [
          { seq: 0, type: 'turn/start', time: now - 5_000, data: { turn: 1 } },
          { seq: 1, type: 'approval/asked', time: now - 4_000, data: { callId: 'c1' } },
        ],
      },
      'grace-1': {
        header: { id: 'grace-1', createdAt: now - 10_000 },
        events: [
          { seq: 0, type: 'turn/start', time: now - 5_000, data: { turn: 1 } },
          { seq: 1, type: 'turn/end', time: now - 4_000, data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'disposed' } } } },
        ],
      },
      'busy-1': {
        header: { id: 'busy-1', createdAt: now - 10_000 },
        events: [{ seq: 0, type: 'turn/start', time: now - 5_000, data: { turn: 1 } }],
        liveStatus: 'running',
      },
    }

    const host = createFakeHost(sessions, {
      maxAgeMinutes: 60,
      skipAwaitingUserInput: true,
      includeGracefulRestart: false,
    })
    const engine = new AutoResumeEngine(store, host.bridge, () => now)
    await engine.initialize()
    await engine.setSessionPaused('paused-1', true)

    const summary = await engine.scanAndResume('boot')
    expect(summary.resumed).toBe(0)
    expect(host.followups).toHaveLength(0)
    await engine.dispose()
  })

  it('triages non-interrupted cold-scan sessions with zero stagger delay and supports clearHistory + resumeSession', async () => {
    const store = await makeStore()
    const now = 1_700_000_000_000
    const sessions: Record<string, FakeSessionRecord> = {
      'hit-1': {
        header: { id: 'hit-1', createdAt: now - 10_000 },
        events: [{ seq: 0, type: 'turn/start', time: now - 5_000, data: { turn: 1 } }],
      },
    }
    // Add 25 completed sessions — staggerMs (500ms) MUST NOT sleep across them!
    for (let i = 0; i < 25; i++) {
      sessions[`done-${i}`] = {
        header: { id: `done-${i}`, createdAt: now - 10_000 - i },
        events: [
          { seq: 0, type: 'turn/start', time: now - 8_000, data: { turn: 1 } },
          { seq: 1, type: 'turn/end', time: now - 7_000, data: { turn: 1, reason: { kind: 'completed' } } },
        ],
      }
    }

    const host = createFakeHost(sessions, { staggerMs: 500 })
    const engine = new AutoResumeEngine(store, host.bridge, () => now)
    await engine.initialize()

    const t0 = Date.now()
    const summary = await engine.scanAndResume('boot')
    const elapsed = Date.now() - t0

    expect(summary.scanned).toBe(26)
    expect(summary.resumed).toBe(1)
    // Would have taken >12,500ms if stagger slept across non-interrupted sessions!
    expect(elapsed).toBeLessThan(1000)

    // Clear history works cleanly.
    expect(engine.getStatus().history.length).toBeGreaterThan(0)
    const cleared = await engine.clearHistory()
    expect(cleared).toBeGreaterThan(0)
    expect(engine.getStatus().history).toHaveLength(0)

    // Single-session manual resume works cleanly.
    const singleOutcome = await engine.resumeSession('hit-1')
    expect(singleOutcome).toBe('resumed-turn')
    await engine.dispose()
  })
})
