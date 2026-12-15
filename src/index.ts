/**
 * DSH Auto Resume — Cordis Host plugin entrypoint.
 *
 * Automatically resumes interrupted conversations and re-arms active `/goal`
 * sessions after DeepSeek Harness engine restarts, across Desktop, `dsh web`,
 * CLI/headless, and DSH-Go mobile.
 *
 * @module dsh-auto-resume
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { AUTO_RESUME_RPC_PREFIX, CORDIS_PLUGIN_NAME, LOG_PREFIX } from './brand.ts'
import { registerAutoResumeCommands } from './commands.ts'
import {
  Config,
  resolveConfigSnapshot,
  type RawAutoResumeConfig,
  type ResolvedAutoResumeConfig,
} from './config.ts'
import { registerDshGoPanel } from './dshgo-panel.ts'
import { pickLocale, resolveHostLocale, type HostLocale } from './i18n.ts'
import {
  AutoResumeEngine,
  type AutoResumeHostBridge,
  type GoalViewLike,
  type LiveAgentLike,
  type LiveSessionLike,
} from './recovery.ts'
import type { SessionEventLike, SessionHeaderLike } from './analyzer.ts'
import { AutoResumeStore, defaultStatePath } from './store.ts'
import { registerWebRoutes } from './web-routes.ts'

export { PLUGIN_VERSION } from './version.ts'
export {
  PLUGIN_PACKAGE_NAME,
  PLUGIN_DISPLAY_NAME,
  CORDIS_PLUGIN_NAME,
  AUTO_RESUME_RPC_PREFIX,
  DEFAULT_CONTINUE_PROMPT,
  DEFAULT_SUBAGENT_CONTINUE_PROMPT,
  formatParentResumedChildrenNote,
} from './brand.ts'
export {
  Config,
  DEFAULT_CONFIG,
  ALL_RESUME_MODES,
  resolveConfigSnapshot,
  sanitizeConfigPatch,
  unwrapVolatile,
  isResumeMode,
  type RawAutoResumeConfig,
  type ResolvedAutoResumeConfig,
  type ResumeMode,
} from './config.ts'
export {
  activeEngineName,
  computeBackoffDelayMs,
  evaluateBreakerBudget,
  classifyCommandInput,
  classifyCommandsBatch,
  classifyCommandOpcodes,
  type BreakerBudgetEvaluation,
  type ClassifiedCommand,
} from './native.ts'
export {
  analyzeSessionLog,
  analyzeSessionsBatch,
  analyzeJsonlTranscriptsBatch,
  classifyTurnEndReason,
  isSubagentHeader,
  isAutoResumeMessageData,
  isHumanUserMessageData,
  type SessionHeaderLike,
  type SessionEventLike,
  type SessionRecoveryAssessment,
  type InterruptionKind,
  type AnalyzeSessionOptions,
  type SubagentDescriptorMode,
  type DurableGoalSummary,
} from './analyzer.ts'
export {
  AutoResumeStore,
  defaultStatePath,
  emptyStateDocument,
  decodeStateDocument,
  type AutoResumeStateDocument,
  type ActiveSessionRecord,
  type CircuitBreakerRecord,
  type RecoveryHistoryEntry,
  type RecoveryOutcome,
  type BootSummary,
} from './store.ts'
export {
  AutoResumeEngine,
  type AutoResumeHostBridge,
  type AutoResumeStatusSnapshot,
  type LiveAgentLike,
  type LiveSessionLike,
  type GoalViewLike,
  type SubagentResumeRequest,
} from './recovery.ts'
export { executeAutoResumeCommand, registerAutoResumeCommands } from './commands.ts'
export {
  createControlKey,
  createWebRouteHandlers,
  buildWebStatus,
  hostIsLoopback,
  originIsLoopback,
  registerWebRoutes,
  type AutoResumeWebStatus,
} from './web-routes.ts'
export { buildPanelData, buildPanelView, registerDshGoPanel } from './dshgo-panel.ts'

export const name = CORDIS_PLUGIN_NAME
export const inject = ['agents', 'sessions']

interface AgentsServiceLike {
  get: (id: string) => LiveAgentLike | undefined
  list: () => readonly LiveAgentLike[]
  resume: (options: { resumeSessionId: string }) => Promise<{ agent: LiveAgentLike }>
  withoutInitiator: <T>(operation: () => Promise<T>) => Promise<T>
}

interface SessionsServiceLike {
  get: (id: string) => LiveSessionLike | undefined
  flush: (session: LiveSessionLike) => Promise<boolean>
}

interface SessionControllerLike {
  resolveAgent: (sessionId: string) => Promise<{ agent: LiveAgentLike } | { error: Error }>
  list?: (request?: Record<string, unknown>, signal?: AbortSignal) => Promise<{
    items: Array<{ sessionId: string; createdAt?: number; updatedAt?: number; origin?: string; parentSession?: string; parentSessionId?: string; delegationDepth?: number }>
  }>
}

interface SessionQueryLike {
  listSessions: (signal?: AbortSignal) => Promise<Array<{ header: SessionHeaderLike }>>
  load: (sessionId: string, signal?: AbortSignal) => Promise<{
    header: SessionHeaderLike
    events: readonly SessionEventLike[]
  }>
}

interface SessionPersistenceHandleLike {
  header: SessionHeaderLike
  read: (offset?: number, length?: number, options?: { signal?: AbortSignal }) => Promise<{
    events: readonly SessionEventLike[]
  }>
  close: () => Promise<void>
}

interface SessionPersistenceLike {
  list?: (options?: { signal?: AbortSignal }) => Promise<Array<{ header: SessionHeaderLike }>>
  open?: (
    sessionId: string,
    access: 'read' | 'write',
    options?: { signal?: AbortSignal },
  ) => Promise<SessionPersistenceHandleLike>
}

const DELIVER_SUBAGENT_PROMPT = Symbol.for('dsh.subagent.deliverPrompt')

interface SubagentsServiceLike {
  [DELIVER_SUBAGENT_PROMPT]?: (
    parent: LiveAgentLike,
    childId: string,
    content: Array<{ type: 'text'; text: string }>,
    source: Record<string, unknown>,
    signal: AbortSignal,
    delivery: 'queue' | 'steer',
  ) => Promise<string>
  prompt?: (
    request: {
      parentSessionId: string
      childSessionId: string
      mode: 'continuable'
      delivery: 'queue' | 'steer'
      requestId: string
      content: Array<{ type: 'text'; text: string }>
    },
    signal: AbortSignal,
  ) => Promise<{ messageId: string }>
}

function isNonResumableSubagentError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const rec = error as { code?: unknown; message?: unknown }
  const code = typeof rec.code === 'string' ? rec.code : ''
  if (
    code === 'NOT_RESUMABLE'
    || code === 'UNAUTHORIZED'
    || code === 'subagent/not-resumable'
    || code === 'subagent/unauthorized'
    || code === 'session/agent-busy'
  ) {
    return true
  }
  const msg = typeof rec.message === 'string' ? rec.message : ''
  return msg.includes('cannot be resumed') || msg.includes('owned by subagent routing')
}

interface GoalsServiceLike {
  get: (agent: LiveAgentLike) => GoalViewLike | undefined
  resume: (agent: LiveAgentLike, ref: { id: string; revision: number }) => GoalViewLike
}

interface WorkspaceRegistryLike {
  archivedSessionIds?: readonly string[]
}

interface SettingsServiceLike {
  configure?: (presentation: { auto?: boolean }, owner?: unknown) => () => void
  describe?: () => Array<{ ns: string }>
  update?: (ns: string, patch: Record<string, unknown>) => Promise<void>
}

/** Resolve our Cordis entry namespace in `settings`, defaulting to `CORDIS_PLUGIN_NAME`. */
function resolveSettingsNamespace(settings: SettingsServiceLike): string {
  try {
    const entries = settings.describe?.() ?? []
    const exact = entries.find((e) => e.ns === CORDIS_PLUGIN_NAME)
    if (exact !== undefined) return exact.ns
    const fuzzy = entries.find((e) => e.ns.includes('auto-resume'))
    if (fuzzy !== undefined) return fuzzy.ns
  } catch {
    // Fall back to canonical patch id.
  }
  return CORDIS_PLUGIN_NAME
}

/** Cordis plugin entry point. */
export function apply(ctx: Context, rawConfig: RawAutoResumeConfig = {}): void {
  const store = new AutoResumeStore(defaultStatePath())

  let activeSessionController: SessionControllerLike | undefined
  let activeSettings: SettingsServiceLike | undefined
  let localOverrides: Partial<ResolvedAutoResumeConfig> = {}

  const getService = <T>(key: string): T | undefined => {
    try {
      return (ctx as unknown as { get?: (k: string) => unknown }).get?.(key) as T | undefined
    } catch {
      return undefined
    }
  }

  const getAgents = (): AgentsServiceLike =>
    (ctx as unknown as { agents: AgentsServiceLike }).agents

  const getSessions = (): SessionsServiceLike =>
    (ctx as unknown as { sessions: SessionsServiceLike }).sessions

  const getConfig = (): ResolvedAutoResumeConfig =>
    resolveConfigSnapshot(rawConfig, localOverrides)

  const getLocale = (): HostLocale =>
    pickLocale(getConfig().locale, resolveHostLocale())

  const bridge: AutoResumeHostBridge = {
    getConfig,

    getLiveAgent: (sessionId) => getAgents().get(sessionId),

    listLiveAgents: () => getAgents().list(),

    listPersistedSessions: async (signal) => {
      // Prefer `sessionController.list()` because it orders sessions by most-recent activity (`updatedAt`),
      // catching older long-running conversations that were actively running before restart.
      const controller = activeSessionController ?? getService<SessionControllerLike>('sessionController')
      if (controller?.list !== undefined) {
        try {
          const listed = await controller.list({}, signal)
          if (Array.isArray(listed?.items) && listed.items.length > 0) {
            return listed.items.map((item) => ({
              id: item.sessionId,
              ...(item.createdAt !== undefined ? { createdAt: item.createdAt } : {}),
              ...(item.origin !== undefined ? { origin: item.origin } : {}),
              ...(item.parentSessionId !== undefined
                ? { parentSession: item.parentSessionId }
                : item.parentSession !== undefined
                  ? { parentSession: item.parentSession }
                  : {}),
              ...(item.delegationDepth !== undefined ? { delegationDepth: item.delegationDepth } : {}),
            }))
          }
        } catch {
          // Fall through to sessionQuery / sessionPersistence.
        }
      }
      const query = getService<SessionQueryLike>('sessionQuery')
      if (query !== undefined && typeof query.listSessions === 'function') {
        const records = await query.listSessions(signal)
        return records.map((r) => r.header)
      }
      const persistence = getService<SessionPersistenceLike>('sessionPersistence')
      if (persistence?.list !== undefined) {
        const listed = await persistence.list(signal !== undefined ? { signal } : undefined)
        return listed.map((r) => r.header)
      }
      return []
    },

    loadSessionLog: async (sessionId, signal) => {
      const liveSession = getSessions().get(sessionId)
      if (liveSession !== undefined && typeof liveSession.snapshotEvents === 'function') {
        return {
          header: liveSession.header,
          events: liveSession.snapshotEvents(0),
        }
      }
      const query = getService<SessionQueryLike>('sessionQuery')
      if (query !== undefined && typeof query.load === 'function') {
        try {
          const loaded = await query.load(sessionId, signal)
          return { header: loaded.header, events: loaded.events }
        } catch {
          return undefined
        }
      }
      const persistence = getService<SessionPersistenceLike>('sessionPersistence')
      if (persistence?.open !== undefined) {
        let handle: SessionPersistenceHandleLike | undefined
        try {
          handle = await persistence.open(sessionId, 'read', signal !== undefined ? { signal } : undefined)
          const read = await handle.read(0, undefined, signal !== undefined ? { signal } : undefined)
          return { header: handle.header, events: read.events }
        } catch {
          return undefined
        } finally {
          await handle?.close().catch(() => {})
        }
      }
      return undefined
    },

    resolveAgent: async (sessionId) => {
      const live = getAgents().get(sessionId)
      if (live !== undefined) return live
      const controller = activeSessionController ?? getService<SessionControllerLike>('sessionController')
      if (controller !== undefined && typeof controller.resolveAgent === 'function') {
        const resolved = await controller.resolveAgent(sessionId)
        if ('error' in resolved) throw resolved.error
        return resolved.agent
      }
      const handle = await getAgents().resume({ resumeSessionId: sessionId })
      return handle.agent
    },

    resumeSubagent: async ({ parentSessionId, childSessionId, text, reason, attempt, signal }) => {
      const liveChild = getAgents().get(childSessionId)
      if (liveChild !== undefined && liveChild.status !== 'idle') return 'skipped-busy'

      const subagents = getService<SubagentsServiceLike>('subagents')
      if (subagents === undefined) return 'skipped-no-work'

      let parent = getAgents().get(parentSessionId)
      if (parent === undefined) {
        try {
          parent = await bridge.resolveAgent(parentSessionId)
        } catch (error) {
          if (isNonResumableSubagentError(error)) return 'skipped-no-work'
          throw error
        }
      }

      const activeSignal = signal ?? new AbortController().signal
      try {
        const deliver = subagents[DELIVER_SUBAGENT_PROMPT]
        if (typeof deliver === 'function') {
          await deliver.call(
            subagents,
            parent,
            childSessionId,
            [{ type: 'text', text }],
            { kind: 'user', autoResume: true, reason, attempt },
            activeSignal,
            'queue',
          )
        } else if (typeof subagents.prompt === 'function') {
          await subagents.prompt(
            {
              parentSessionId,
              childSessionId,
              mode: 'continuable',
              delivery: 'queue',
              requestId: `${AUTO_RESUME_RPC_PREFIX}${randomUUID()}`,
              content: [{ type: 'text', text }],
            },
            activeSignal,
          )
        } else {
          return 'skipped-no-work'
        }
      } catch (error) {
        if (isNonResumableSubagentError(error)) return 'skipped-no-work'
        throw error
      }

      const childSession = getSessions().get(childSessionId)
      if (childSession !== undefined) {
        await bridge.flushSession(childSession)
      }
      return 'resumed-turn'
    },

    flushSession: async (session) => {
      try {
        await getSessions().flush(session)
      } catch (error) {
        ctx.logger.warn(`${LOG_PREFIX} session flush failed for "${session.id}": ${String(error)}`)
      }
    },

    withoutInitiator: (fn) => getAgents().withoutInitiator(fn),

    isArchived: (sessionId) => {
      const registry = getService<WorkspaceRegistryLike>('workspaceRegistry')
      return registry?.archivedSessionIds?.includes(sessionId) ?? false
    },

    getGoal: (agent) => {
      const goals = getService<GoalsServiceLike>('goals')
      if (goals === undefined || typeof goals.get !== 'function') return undefined
      return goals.get(agent)
    },

    resumeGoal: (agent, ref) => {
      const goals = getService<GoalsServiceLike>('goals')
      if (goals === undefined || typeof goals.resume !== 'function') return undefined
      return goals.resume(agent, ref)
    },

    log: {
      info: (msg) => ctx.logger.info(`${LOG_PREFIX} ${msg}`),
      warn: (msg) => ctx.logger.warn(`${LOG_PREFIX} ${msg}`),
    },
  }

  const engine = new AutoResumeEngine(store, bridge)

  const updateConfig = async (patch: Partial<ResolvedAutoResumeConfig>): Promise<void> => {
    if (Object.keys(patch).length === 0) return
    const settings = activeSettings ?? getService<SettingsServiceLike>('settings')
    if (settings?.update !== undefined) {
      try {
        const ns = resolveSettingsNamespace(settings)
        await settings.update(ns, patch as Record<string, unknown>)
        // Clear any local override for keys successfully persisted into Cordis profile config.
        let clearedAny = false
        for (const key of Object.keys(patch) as Array<keyof ResolvedAutoResumeConfig>) {
          if (localOverrides[key] !== undefined) {
            delete localOverrides[key]
            clearedAny = true
          }
        }
        if (clearedAny) {
          await store.mutate((doc) => {
            if (Object.keys(localOverrides).length > 0) doc.localOverrides = { ...localOverrides }
            else delete doc.localOverrides
          })
        }
        engine.emitChange()
        return
      } catch (error) {
        ctx.logger.warn(`${LOG_PREFIX} settings.update fallback to local store: ${String(error)}`)
      }
    }
    localOverrides = { ...localOverrides, ...patch }
    await store.mutate((doc) => {
      doc.localOverrides = { ...localOverrides }
    })
    engine.emitChange()
  }

  // Bind optional sessionController so Web/Desktop/DSH-Go activation uses full workspace/preset setup.
  ctx.inject(['sessionController'], (webCtx) => {
    const controller = (webCtx as unknown as { sessionController?: SessionControllerLike }).sessionController
    if (controller === undefined) return
    webCtx.effect(() => {
      activeSessionController = controller
      return () => {
        if (activeSessionController === controller) activeSessionController = undefined
      }
    }, 'dsh-auto-resume:session-controller')
  })

  // Bind optional settings service: hide duplicate auto-form on Web (custom card owns it)
  // while DSH-Go still renders every volatile field natively in Plugin Settings!
  ctx.inject(['settings'], (settingsCtx) => {
    const settings = (settingsCtx as unknown as { settings?: SettingsServiceLike }).settings
    if (settings === undefined) return
    settingsCtx.effect(() => {
      activeSettings = settings
      let disposePolicy: (() => void) | undefined
      try {
        disposePolicy = settings.configure?.({ auto: false }, ctx.fiber)
      } catch {
        // Ignore if another policy or older settings API rejected configure().
      }
      return () => {
        disposePolicy?.()
        if (activeSettings === settings) activeSettings = undefined
      }
    }, 'dsh-auto-resume:settings')

    // Propagate external edits (e.g. from DSH-Go Plugin Settings) to live subscribers.
    ;(settingsCtx as unknown as { on: (event: string, listener: () => void) => void }).on(
      'settings/updated',
      () => engine.emitChange(),
    )
  })

  // Track live agent & session lifecycle events.
  const bus = ctx as unknown as {
    on: (event: string, listener: (...args: unknown[]) => void) => void
  }

  bus.on('agent/created', (payload) => {
    const agent = (payload as { agent?: LiveAgentLike } | undefined)?.agent
    if (agent !== undefined) engine.onAgentCreated(agent)
  })

  bus.on('agent/status', (payload) => {
    const p = payload as { agent?: LiveAgentLike; status?: string } | undefined
    if (p?.agent !== undefined && typeof p.status === 'string') {
      engine.onAgentStatus(p.agent, p.status)
    }
  })

  bus.on('agent/disposed', (payload) => {
    const agent = (payload as { agent?: LiveAgentLike } | undefined)?.agent
    if (agent !== undefined) engine.onAgentDisposed(agent)
  })

  bus.on('goal/changed', (payload) => {
    const agent = (payload as { agent?: LiveAgentLike } | undefined)?.agent
    if (agent !== undefined) engine.onGoalChanged(agent)
  })

  bus.on('session/event', (session, event) => {
    if (session !== undefined && event !== undefined) {
      engine.onSessionEvent(session as LiveSessionLike, event as SessionEventLike)
    }
  })

  // Register surfaces across CLI, Web/Desktop, and DSH-Go.
  registerAutoResumeCommands(ctx, { engine, updateConfig, getLocale })
  registerWebRoutes(ctx, { engine, updateConfig })
  registerDshGoPanel(ctx, { engine, updateConfig, getLocale })

  // Initialize durable ledger and schedule startup auto-recovery.
  ctx.effect(() => {
    void engine.initialize().then(() => {
      const savedOverrides = store.snapshot().localOverrides
      if (savedOverrides !== undefined) {
        localOverrides = { ...savedOverrides }
      }
      engine.scheduleBootRecovery()
    }).catch((error) => {
      ctx.logger.warn(`${LOG_PREFIX} initialization failed: ${String(error)}`)
    })

    return () => engine.dispose()
  }, 'dsh-auto-resume:lifecycle')
}
