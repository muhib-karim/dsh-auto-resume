import { describe, expect, it } from 'vitest'
import { analyzeSessionLog, classifyTurnEndReason, isAutoResumeMessageData, isHumanUserMessageData, isSubagentHeader } from '../src/analyzer.ts'

describe('analyzer', () => {
  it('classifies turn/end reasons accurately', () => {
    expect(classifyTurnEndReason({ kind: 'interrupted' })).toBe('interrupted-turn')
    expect(classifyTurnEndReason({ kind: 'aborted', reason: { kind: 'disposed' } })).toBe('disposed-turn')
    expect(classifyTurnEndReason({ kind: 'aborted', reason: { kind: 'user' } })).toBe('none')
    expect(classifyTurnEndReason({ kind: 'completed' })).toBe('none')
    expect(classifyTurnEndReason({ kind: 'error', error: { code: 'RATE_LIMIT' } })).toBe('none')
    expect(classifyTurnEndReason({ kind: 'max-tokens' })).toBe('none')
  })

  it('rejects subagents and blank sessions', () => {
    expect(isSubagentHeader({ id: 's1', origin: 'subagent' })).toBe(true)
    expect(isSubagentHeader({ id: 's2', delegationDepth: 1 })).toBe(true)
    expect(isSubagentHeader({ id: 's3', delegationDepth: 0 })).toBe(false)

    const sub = analyzeSessionLog({ id: 'sub-1', origin: 'subagent', createdAt: 1000 }, [
      { seq: 0, type: 'turn/start', time: 1001, data: { turn: 1 } },
    ])
    expect(sub.eligible).toBe(false)
    expect(sub.ineligibleReason).toBe('subagent')

    const blank = analyzeSessionLog({ id: 'blank-1', createdAt: 1000 }, [
      { seq: 0, type: 'session/title', time: 1001, data: { title: 'Empty' } },
    ])
    expect(blank.eligible).toBe(false)
    expect(blank.ineligibleReason).toBe('blank')
  })

  it('detects unclosed turns after a hard crash (SIGKILL/OOM)', () => {
    const res = analyzeSessionLog({ id: 's-crash', createdAt: 1000 }, [
      { seq: 0, type: 'session/title', time: 1000, data: { title: 'Build plugin' } },
      { seq: 1, type: 'user/message', time: 1001, data: { source: { kind: 'user' } } },
      { seq: 2, type: 'turn/start', time: 1002, data: { turn: 1 } },
      { seq: 3, type: 'tool/call', time: 1003, data: { callId: 'c1', name: 'bash' } },
    ])
    expect(res.eligible).toBe(true)
    expect(res.interruption).toBe('unclosed-turn')
    expect(res.hasInterruptedTurn).toBe(true)
    expect(res.awaitingUserInput).toBe(false)
    expect(res.title).toBe('Build plugin')
    expect(res.lastActivityAt).toBe(1003)
  })

  it('derives readable fallback title from first human prompt when session/title is absent', () => {
    const res = analyzeSessionLog({ id: 's-notitle', createdAt: 1000 }, [
      {
        seq: 0,
        type: 'user/message',
        time: 1001,
        data: {
          source: { kind: 'user' },
          content: [{ type: 'text', text: '  Build a super clean auto-resume plugin for DeepSeek Harness  ' }],
        },
      },
      { seq: 1, type: 'turn/start', time: 1002, data: { turn: 1 } },
    ])
    expect(res.title).toBe('Build a super clean auto-resume plugin for …')
  })

  it('detects interrupted and gracefully disposed turns, ignoring user stops', () => {
    const interrupted = analyzeSessionLog({ id: 's-int' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      { seq: 1, type: 'turn/end', time: 200, data: { turn: 1, reason: { kind: 'interrupted' } } },
    ])
    expect(interrupted.interruption).toBe('interrupted-turn')
    expect(interrupted.hasInterruptedTurn).toBe(true)

    const disposed = analyzeSessionLog({ id: 's-disp' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      { seq: 1, type: 'turn/end', time: 200, data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'disposed' } } } },
    ])
    expect(disposed.interruption).toBe('disposed-turn')
    expect(disposed.hasInterruptedTurn).toBe(true)

    const userStopped = analyzeSessionLog({ id: 's-user' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      { seq: 1, type: 'turn/end', time: 200, data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } } },
    ])
    expect(userStopped.interruption).toBe('none')
    expect(userStopped.hasInterruptedTurn).toBe(false)
  })

  it('flags interrupted turns paused on approval or ask_user_question', () => {
    const pendingApproval = analyzeSessionLog({ id: 's-app' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      { seq: 1, type: 'approval/asked', time: 110, data: { callId: 'c1' } },
      { seq: 2, type: 'turn/end', time: 120, data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'disposed' } } } },
    ])
    expect(pendingApproval.interruption).toBe('disposed-turn')
    expect(pendingApproval.awaitingUserInput).toBe(true)

    const decidedApproval = analyzeSessionLog({ id: 's-dec' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      { seq: 1, type: 'approval/asked', time: 110, data: { callId: 'c1' } },
      { seq: 2, type: 'approval/decided', time: 115, data: { callId: 'c1' } },
    ])
    expect(decidedApproval.interruption).toBe('unclosed-turn')
    expect(decidedApproval.awaitingUserInput).toBe(false)

    const pendingQuestion = analyzeSessionLog({ id: 's-q' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      { seq: 1, type: 'tool/call', time: 110, data: { callId: 'q1', name: 'ask_user_question' } },
    ])
    expect(pendingQuestion.interruption).toBe('unclosed-turn')
    expect(pendingQuestion.awaitingUserInput).toBe(true)
  })

  it('folds durable goals and detects disarmed active goals', () => {
    const activeGoal = analyzeSessionLog({ id: 's-goal' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      {
        seq: 1,
        type: 'goal/change',
        time: 101,
        data: {
          operation: 'create',
          roundsStarted: 0,
          goal: { id: 'g1', revision: 1, objective: 'Finish migration', phase: 'active', maxGoalRounds: 5 },
        },
      },
      { seq: 2, type: 'turn/end', time: 102, data: { turn: 1, reason: { kind: 'completed' } } },
      { seq: 3, type: 'user/message', time: 103, data: { source: { kind: 'goal', goalId: 'g1', revision: 1, round: 1 } } },
      { seq: 4, type: 'turn/start', time: 104, data: { turn: 2 } },
      { seq: 5, type: 'turn/end', time: 105, data: { turn: 2, reason: { kind: 'completed' } } },
    ])
    expect(activeGoal.interruption).toBe('disarmed-goal')
    expect(activeGoal.hasResumableGoal).toBe(true)
    expect(activeGoal.goal?.roundsStarted).toBe(1)

    const exhausted = analyzeSessionLog({ id: 's-goal-max' }, [
      { seq: 0, type: 'turn/start', time: 100, data: { turn: 1 } },
      {
        seq: 1,
        type: 'goal/change',
        time: 101,
        data: {
          operation: 'create',
          roundsStarted: 2,
          goal: { id: 'g1', revision: 1, objective: 'Done', phase: 'active', maxGoalRounds: 2 },
        },
      },
      { seq: 2, type: 'turn/end', time: 102, data: { turn: 1, reason: { kind: 'completed' } } },
    ])
    expect(exhausted.hasResumableGoal).toBe(false)
    expect(exhausted.interruption).toBe('none')
  })

  it('evaluates continuable subagents when resumeSubagents is enabled', () => {
    const res = analyzeSessionLog(
      { id: 'child-1', origin: 'subagent', parentSession: 'lead-1', delegationDepth: 1, createdAt: 1000 },
      [
        { seq: 0, type: 'subagent/descriptor', time: 1001, data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'Auth Researcher' } },
        { seq: 1, type: 'turn/start', time: 1002, data: { turn: 1 } },
      ],
      { resumeSubagents: true, maxSubagentDepth: 3 },
    )
    expect(res.eligible).toBe(true)
    expect(res.isSubagent).toBe(true)
    expect(res.parentSession).toBe('lead-1')
    expect(res.delegationDepth).toBe(1)
    expect(res.subagentMode).toBe('continuable')
    expect(res.hasInterruptedTurn).toBe(true)
    expect(res.hasResumableGoal).toBe(false)
    expect(res.title).toBe('Auth Researcher')
  })

  it('rejects one-shot subagents, excessive depth, and ignores completed subagents', () => {
    const oneShot = analyzeSessionLog(
      { id: 'child-os', origin: 'subagent', parentSession: 'lead-1', delegationDepth: 1, createdAt: 1000 },
      [
        { seq: 0, type: 'subagent/descriptor', time: 1001, data: { version: 3, mode: 'one-shot', provider: 'spawn', label: 'Quick lookup' } },
        { seq: 1, type: 'turn/start', time: 1002, data: { turn: 1 } },
      ],
      { resumeSubagents: true, maxSubagentDepth: 3 },
    )
    expect(oneShot.eligible).toBe(false)
    expect(oneShot.ineligibleReason).toBe('subagent-one-shot')

    const tooDeep = analyzeSessionLog(
      { id: 'child-deep', origin: 'subagent', parentSession: 'child-3', delegationDepth: 4, createdAt: 1000 },
      [
        { seq: 0, type: 'subagent/descriptor', time: 1001, data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'Deep' } },
        { seq: 1, type: 'turn/start', time: 1002, data: { turn: 1 } },
      ],
      { resumeSubagents: true, maxSubagentDepth: 3 },
    )
    expect(tooDeep.eligible).toBe(false)
    expect(tooDeep.ineligibleReason).toBe('subagent-depth')

    const completedWithGoal = analyzeSessionLog(
      { id: 'child-done', origin: 'subagent', parentSession: 'lead-1', delegationDepth: 1, createdAt: 1000 },
      [
        { seq: 0, type: 'subagent/descriptor', time: 1001, data: { version: 3, mode: 'continuable', provider: 'spawn', label: 'Done worker' } },
        { seq: 1, type: 'turn/start', time: 1002, data: { turn: 1 } },
        { seq: 2, type: 'goal/change', time: 1003, data: { operation: 'create', roundsStarted: 0, goal: { id: 'g1', revision: 1, objective: 'X', phase: 'active', maxGoalRounds: 5 } } },
        { seq: 3, type: 'turn/end', time: 1004, data: { turn: 1, reason: { kind: 'completed' } } },
      ],
      { resumeSubagents: true, maxSubagentDepth: 3 },
    )
    expect(completedWithGoal.eligible).toBe(true)
    expect(completedWithGoal.hasInterruptedTurn).toBe(false)
    expect(completedWithGoal.hasResumableGoal).toBe(false)
    expect(completedWithGoal.interruption).toBe('none')
  })

  it('identifies auto-resume rpcId messages and excludes them from human input', () => {
    const rpcMsg = { source: { kind: 'user', rpcId: 'dsh-auto-resume:abc123' } }
    expect(isAutoResumeMessageData(rpcMsg)).toBe(true)
    expect(isHumanUserMessageData(rpcMsg)).toBe(false)
    expect(isHumanUserMessageData({ source: { kind: 'user', rpcId: 'human-req-1' } })).toBe(true)
  })
})
