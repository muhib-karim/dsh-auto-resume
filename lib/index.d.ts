import z from "@deepseek-ai/schemastery";
import { Context } from "@deepseek-ai/cordis";
import { IncomingMessage, ServerResponse } from "node:http";
/**
 * 8-language host & DSH-Go localization (English default + zh, ja, ko, es, fr, de, ru).
 *
 * Pure module with zero runtime dependencies.
 * @module dsh-auto-resume/i18n
 */
type HostLocale = 'en' | 'zh' | 'ja' | 'ko' | 'es' | 'fr' | 'de' | 'ru';
type LocalePreference = 'auto' | HostLocale;
type ResumeMode = 'all' | 'turns-only' | 'goals-only';
type PanelLayout = 'tabs' | 'compact';
type PanelAccent = 'green' | 'app' | 'teal' | 'blue' | 'indigo' | 'violet' | 'amber';
declare const ALL_RESUME_MODES: readonly ResumeMode[];
/** A Cordis volatile config wrapper exposing `.get()`. */
interface VolatileBox<T> {
  get(): T;
}
type MaybeVolatile<T> = T | VolatileBox<T> | undefined;
/** Raw config object passed by Cordis `apply(ctx, config)` (or plain object in tests). */
interface RawAutoResumeConfig {
  enabled?: MaybeVolatile<boolean>;
  resumeMode?: MaybeVolatile<ResumeMode>;
  includeGracefulRestart?: MaybeVolatile<boolean>;
  includeColdScan?: MaybeVolatile<boolean>;
  skipAwaitingUserInput?: MaybeVolatile<boolean>;
  resumeSubagents?: MaybeVolatile<boolean>;
  maxSubagentDepth?: MaybeVolatile<number>;
  startupDelaySeconds?: MaybeVolatile<number>;
  staggerMs?: MaybeVolatile<number>;
  maxConcurrentResumes?: MaybeVolatile<number>;
  maxAgeMinutes?: MaybeVolatile<number>;
  maxAutoResumesPerSession?: MaybeVolatile<number>;
  cooldownWindowMinutes?: MaybeVolatile<number>;
  continuePrompt?: MaybeVolatile<string>;
  subagentContinuePrompt?: MaybeVolatile<string>;
  locale?: MaybeVolatile<LocalePreference>;
  panelLayout?: MaybeVolatile<PanelLayout>;
  panelAccent?: MaybeVolatile<PanelAccent>;
}
/** Fully resolved, bounds-checked runtime configuration snapshot. */
interface ResolvedAutoResumeConfig {
  enabled: boolean;
  resumeMode: ResumeMode;
  includeGracefulRestart: boolean;
  includeColdScan: boolean;
  skipAwaitingUserInput: boolean;
  resumeSubagents: boolean;
  maxSubagentDepth: number;
  startupDelaySeconds: number;
  staggerMs: number;
  maxConcurrentResumes: number;
  maxAgeMinutes: number;
  maxAutoResumesPerSession: number;
  cooldownWindowMinutes: number;
  continuePrompt: string;
  subagentContinuePrompt: string;
  locale: LocalePreference;
  panelLayout: PanelLayout;
  panelAccent: PanelAccent;
}
declare const DEFAULT_CONFIG: Readonly<ResolvedAutoResumeConfig>;
/** Unwrap a Cordis `.volatile()` reference or accept a plain value in tests/CLI. */
declare function unwrapVolatile<T>(value: MaybeVolatile<T>, fallback: T): T;
declare function isResumeMode(value: unknown): value is ResumeMode;
/** Resolve live config values with optional local overrides (used when `settings` service is absent). */
declare function resolveConfigSnapshot(raw: RawAutoResumeConfig | undefined, overrides?: Partial<ResolvedAutoResumeConfig>): ResolvedAutoResumeConfig;
/** Validate and clamp a partial config update from Web/DSH-Go/CLI controls. */
declare function sanitizeConfigPatch(input: Record<string, unknown>): Partial<ResolvedAutoResumeConfig>;
/**
 * Exported Cordis/Schemastery Config schema.
 *
 * Every field carries `.volatile()` so DSH Web, Desktop, and DSH-Go render
 * live-editable controls that apply immediately without restarting the engine.
 */
declare const Config: z<RawAutoResumeConfig>;
/** Package version injected at build time by tsdown (falls back cleanly in Vitest/tsx). */
declare const PLUGIN_VERSION: string;
/** Stable identity and wire constants for DSH Auto Resume. */
declare const PLUGIN_PACKAGE_NAME = "dsh-auto-resume";
declare const PLUGIN_DISPLAY_NAME = "DSH Auto Resume";
declare const CORDIS_PLUGIN_NAME = "auto-resume";
declare const AUTO_RESUME_RPC_PREFIX = "dsh-auto-resume:";
declare const DEFAULT_CONTINUE_PROMPT = "The engine restarted while this turn was in progress. Check the current workspace, files, and prior tool outputs before repeating any side-effecting step, then continue and finish the task.";
declare const DEFAULT_SUBAGENT_CONTINUE_PROMPT = "The engine restarted while this subagent/teammate task was in progress. Check the current workspace, files, and prior tool outputs before repeating any side-effecting step, finish your assigned task, and report back to your parent/lead agent.";
declare function formatParentResumedChildrenNote(children: ReadonlyArray<{
  sessionId: string;
  title?: string;
}>): string;
interface BreakerBudgetEvaluation {
  tripped: boolean;
  recentAttempts: number;
  remainingBudget: number;
  nextEligibleAt: number;
}
interface ClassifiedCommand {
  canonical: string;
  subArg: string | null;
  detectedLocale: string | null;
  known: boolean;
}
declare function activeEngineName(): 'rust-napi' | 'ts-fallback';
/** Compute deterministic exponential backoff + bounded ±15% decorrelated jitter. */
declare function computeBackoffDelayMs(slotIndex: number, attempt: number, staggerMs: number, maxBackoffMs: number, seed: string): number;
/** Clock-skew-safe sliding-window circuit breaker budget check. */
declare function evaluateBreakerBudget(attempts: readonly number[], nowMs: number, windowMs: number, maxResumes: number): BreakerBudgetEvaluation;
/** Multi-locale (8-language) command classifier (O(1) in-process Map lookup). */
declare function classifyCommandInput(rawInput: string): ClassifiedCommand;
declare function classifyCommandsBatch(inputs: readonly string[]): ClassifiedCommand[];
/** Zero-JSON bulk 8-language command opcode classifier (Rust N-API Buffer accelerated). */
declare function classifyCommandOpcodes(linesBlob: string): Uint8Array;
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
/** Minimal shape of a DSH session header used for eligibility checks. */
interface SessionHeaderLike {
  id: string;
  createdAt?: number;
  cwd?: string;
  origin?: string;
  parentSession?: string;
  delegationDepth?: number;
}
/** Minimal shape of a DSH session log event. */
interface SessionEventLike {
  seq?: number;
  type: string;
  time?: number;
  data?: unknown;
}
type InterruptionKind = 'unclosed-turn' | 'interrupted-turn' | 'disposed-turn' | 'disarmed-goal' | 'none';
interface DurableGoalSummary {
  id: string;
  revision: number;
  objective: string;
  phase: 'active' | 'paused' | 'blocked' | 'complete';
  roundsStarted: number;
  maxGoalRounds: number;
}
type SubagentDescriptorMode = 'continuable' | 'one-shot' | 'external' | 'unknown';
interface AnalyzeSessionOptions {
  /** Allow evaluating continuable child subagents & teammates (default: false for backwards compatibility). */
  resumeSubagents?: boolean;
  /** Maximum subagent delegation depth to evaluate when `resumeSubagents` is enabled (default: 3). */
  maxSubagentDepth?: number;
}
interface SessionRecoveryAssessment {
  sessionId: string;
  eligible: boolean;
  ineligibleReason?: 'subagent' | 'subagent-one-shot' | 'subagent-depth' | 'blank';
  /** True when the header represents a delegated subagent or Agent Team teammate. */
  isSubagent?: boolean;
  /** Direct parent session ID when this session is a delegated child. */
  parentSession?: string;
  /** Delegation nesting depth (1 = direct child/teammate). */
  delegationDepth?: number;
  /** Subagent continuation mode from `subagent/descriptor`, when present. */
  subagentMode?: SubagentDescriptorMode;
  interruption: InterruptionKind;
  /** True when the turn itself was interrupted (unclosed, interrupted, or disposed). */
  hasInterruptedTurn: boolean;
  /** True when a durable goal is active and still has remaining round budget. */
  hasResumableGoal: boolean;
  /** True when the interrupted turn had an unanswered approval or ask_user_question. */
  awaitingUserInput: boolean;
  /** Latest title recorded by `session/title`, if any. */
  title?: string;
  /** Durable goal folded from `goal/change` and goal-round `user/message` events. */
  goal?: DurableGoalSummary;
  /** Latest event timestamp (or header.createdAt), in epoch ms. */
  lastActivityAt: number;
  /** Latest event sequence number seen, or -1 if empty. */
  lastSeq: number;
  /** Whether the most recent `user/message` was sent by DSH Auto Resume itself. */
  lastUserMessageWasAutoResume: boolean;
  /** Timestamp of the most recent human-authored `user/message`, if any. */
  lastHumanMessageAt?: number;
  /** Turn number of the interrupted/latest turn. */
  lastTurn: number;
}
/** Whether a session header represents a delegated subagent rather than a top-level conversation. */
declare function isSubagentHeader(header: SessionHeaderLike): boolean;
/** Whether a `turn/end` event's `reason` represents a host shutdown/restart interruption. */
declare function classifyTurnEndReason(reason: unknown): 'interrupted-turn' | 'disposed-turn' | 'none';
/** Whether a `user/message` payload was authored by this plugin. */
declare function isAutoResumeMessageData(data: unknown): boolean;
/** Whether a `user/message` payload represents genuine human input (clears crash-loop breaker). */
declare function isHumanUserMessageData(data: unknown): boolean;
/** Analyze a session's header and ordered event log to determine recovery eligibility. */
declare function analyzeSessionLog(header: SessionHeaderLike, events: readonly SessionEventLike[], options?: AnalyzeSessionOptions): SessionRecoveryAssessment;
interface BatchSessionInput {
  header: SessionHeaderLike;
  events: readonly SessionEventLike[];
}
/**
 * Batch-analyze multiple session logs (parallel Rust N-API accelerated when built,
 * with 100% parity pure-TS fallback).
 */
declare function analyzeSessionsBatch(items: readonly BatchSessionInput[], options?: AnalyzeSessionOptions): SessionRecoveryAssessment[];
/**
 * Batch-analyze persisted DSH JSONL transcript files directly from disk
 * (parallel multi-threaded Rust streaming I/O when built, pure-TS fallback otherwise).
 */
declare function analyzeJsonlTranscriptsBatch(paths: readonly string[], options?: AnalyzeSessionOptions): Array<SessionRecoveryAssessment | null>;
interface ActiveSessionRecord {
  sessionId: string;
  title?: string;
  startedAt: number;
  updatedAt: number;
  hadRunningTurn: boolean;
  hadArmedGoal: boolean;
  awaitingUserInput: boolean;
  interruptedReason?: 'disposed' | 'interrupted';
  isSubagent?: boolean;
  parentSession?: string;
  delegationDepth?: number;
}
interface CircuitBreakerRecord {
  /** Epoch ms timestamps of recent consecutive auto-resume attempts. */
  attempts: number[];
  /** Epoch ms when the breaker tripped, if currently tripped. */
  trippedAt?: number;
  /** Human-readable explanation when tripped. */
  reason?: string;
}
type RecoveryOutcome = 'resumed-turn' | 'rearmed-goal' | 'woke-inbox' | 'skipped-archived' | 'skipped-paused' | 'skipped-awaiting-input' | 'skipped-stale' | 'skipped-mode' | 'skipped-busy' | 'skipped-no-work' | 'circuit-broken' | 'failed';
interface RecoveryHistoryEntry {
  id: string;
  at: number;
  sessionId: string;
  title?: string;
  trigger: 'boot' | 'manual';
  interruption: string;
  outcome: RecoveryOutcome;
  detail?: string;
  isSubagent?: boolean;
}
interface BootSummary {
  bootId: string;
  trigger: 'boot' | 'manual';
  startedAt: number;
  completedAt?: number;
  scanned: number;
  resumed: number;
  skipped: number;
  circuitBroken: number;
  failed: number;
}
interface AutoResumeStateDocument {
  version: number;
  activeSessions: Record<string, ActiveSessionRecord>;
  pausedSessions: string[];
  circuitBreakers: Record<string, CircuitBreakerRecord>;
  history: RecoveryHistoryEntry[];
  lastBoot?: BootSummary;
  localOverrides?: Partial<ResolvedAutoResumeConfig>;
}
declare function emptyStateDocument(): AutoResumeStateDocument;
/** Resolve the default state file path inside `$DSH_HOME/plugins/dsh-auto-resume/state.json`. */
declare function defaultStatePath(env?: NodeJS.ProcessEnv): string;
declare function decodeStateDocument(raw: unknown): AutoResumeStateDocument;
/** In-memory state backed by coalesced, fsync-durable atomic persistence and O(1) lookup sets. */
declare class AutoResumeStore {
  readonly filePath: string;
  private doc;
  private pausedSet;
  private loaded;
  private dirty;
  private activeWrite;
  constructor(filePath?: string);
  load(): Promise<AutoResumeStateDocument>;
  /** O(1) paused-session check (avoids structuredClone + O(N) array scan). */
  isPaused(sessionId: string): boolean;
  /** O(1) read of a single active session record without cloning the entire store. */
  getActiveSession(sessionId: string): ActiveSessionRecord | undefined;
  /** O(1) read of a single circuit breaker record without cloning the entire store. */
  getCircuitBreaker(sessionId: string): CircuitBreakerRecord | undefined;
  snapshot(): AutoResumeStateDocument;
  /** Synchronously mutate in-memory state and schedule a coalesced atomic flush. */
  mutate(updater: (doc: AutoResumeStateDocument) => boolean | void): Promise<void>;
  /** Wait for every queued write (including coalesced mutations) to settle on disk. */
  flush(): Promise<void>;
  private schedulePersist;
  private drainWrites;
  private rebuildIndexes;
  private pruneBoundedCollections;
}
/** Minimal live agent interface required by the recovery engine. */
interface LiveAgentLike {
  id: string;
  status: 'idle' | 'running' | string;
  session: LiveSessionLike;
  inbox?: {
    hasPending?: boolean;
    nextTurn?: ReadonlyArray<{
      id: string;
    }>;
    nextStep?: ReadonlyArray<{
      id: string;
    }>;
    remove?: (messageId: string) => unknown;
  };
  followup: (message: unknown) => void;
}
interface LiveSessionLike {
  id: string;
  header: SessionHeaderLike;
  snapshotEvents?: (offset?: number) => readonly SessionEventLike[];
}
interface GoalViewLike {
  id: string;
  revision: number;
  objective: string;
  phase: 'active' | 'paused' | 'blocked' | 'complete';
  activation?: 'armed' | 'disarmed';
  roundsStarted: number;
  maxGoalRounds: number;
}
interface SubagentResumeRequest {
  parentSessionId: string;
  childSessionId: string;
  text: string;
  reason: InterruptionKind;
  attempt: number;
  signal?: AbortSignal;
}
/** Host adapter abstracting DSH Cordis services so tests and any DSH profile plug in cleanly. */
interface AutoResumeHostBridge {
  getConfig: () => ResolvedAutoResumeConfig;
  getLiveAgent: (sessionId: string) => LiveAgentLike | undefined;
  listLiveAgents: () => readonly LiveAgentLike[];
  /** List persisted session headers (cold scan). Optional when persistence is absent. */
  listPersistedSessions?: (signal?: AbortSignal) => Promise<readonly SessionHeaderLike[]>;
  /** Read a session's header + events without activating an agent. */
  loadSessionLog: (sessionId: string, signal?: AbortSignal) => Promise<{
    header: SessionHeaderLike;
    events: readonly SessionEventLike[];
  } | undefined>;
  /** Resolve or activate a persisted top-level session into a live Agent. */
  resolveAgent: (sessionId: string) => Promise<LiveAgentLike>;
  /** Optional continuable subagent/teammate cold-resume hook routed through its direct parent. */
  resumeSubagent?: (request: SubagentResumeRequest) => Promise<'resumed-turn' | 'skipped-busy' | 'skipped-no-work'>;
  /** Flush durable session persistence after enqueueing a continuation or goal resume. */
  flushSession: (session: LiveSessionLike) => Promise<void>;
  /** Run work outside any active agent initiator context (top-level root attribution). */
  withoutInitiator: <T>(fn: () => Promise<T>) => Promise<T>;
  /** Whether the session is archived in workspaceRegistry. */
  isArchived: (sessionId: string) => boolean;
  /** Optional `dsh-goal` read & resume hooks. */
  getGoal?: (agent: LiveAgentLike) => GoalViewLike | undefined;
  resumeGoal?: (agent: LiveAgentLike, ref: {
    id: string;
    revision: number;
  }) => GoalViewLike | undefined;
  /** Optional logger. */
  log?: {
    info: (message: string) => void;
    warn: (message: string) => void;
  };
}
interface AutoResumeStatusSnapshot {
  bootId: string;
  config: ResolvedAutoResumeConfig;
  scanning: boolean;
  bootDelayPending: boolean;
  trackedSessions: ActiveSessionRecord[];
  pausedSessions: string[];
  circuitBrokenSessions: Array<{
    sessionId: string;
    attempts: number;
    trippedAt: number;
    reason?: string;
  }>;
  history: RecoveryHistoryEntry[];
  lastBoot?: BootSummary;
}
declare class AutoResumeEngine {
  readonly bootId: string;
  readonly store: AutoResumeStore;
  private readonly host;
  private readonly now;
  private readonly listeners;
  private readonly stopController;
  private disposed;
  private scanning;
  private bootDelayPending;
  private bootScheduled;
  private activeScan;
  /** Per-session deduplication map preventing concurrent double-resumes. */
  private readonly inFlightResumes;
  /** Snapshot of sessions that were recorded active in the PREVIOUS engine process. */
  private previousActiveSessions;
  /** In-memory title cache for live sessions. */
  private readonly liveTitles;
  /** Tracks pending approval/question state per live session during this process. */
  private readonly liveAwaitingInput;
  constructor(store: AutoResumeStore, host: AutoResumeHostBridge, now?: () => number);
  subscribe(listener: () => void): () => void;
  emitChange(): void;
  /** Load durable ledger from disk and capture the previous run's active session set. */
  initialize(): Promise<void>;
  /** Stop timers, abort in-flight startup waits, and flush pending ledger writes. */
  dispose(): Promise<void>;
  getStatus(): AutoResumeStatusSnapshot;
  private isTrackableHeader;
  private headerSubagentFields;
  onAgentCreated(agent: LiveAgentLike): void;
  onAgentStatus(agent: LiveAgentLike, status: string): void;
  private rememberTitle;
  onAgentDisposed(agent: LiveAgentLike): void;
  onGoalChanged(agent: LiveAgentLike): void;
  onSessionEvent(session: LiveSessionLike, event: SessionEventLike): void;
  private hasArmedGoal;
  private syncLiveAgent;
  private syncIdleAgent;
  private markSessionActive;
  private updateAwaitingFlag;
  setSessionPaused(sessionId: string, paused: boolean): Promise<void>;
  resetCircuitBreakers(sessionId?: string): Promise<number>;
  clearHistory(): Promise<number>;
  /** Manually inspect and attempt recovery on a single specific session ID (deduplicated). */
  resumeSession(sessionId: string): Promise<RecoveryOutcome>;
  /** Schedule the one-shot startup recovery pass after `startupDelaySeconds` (idempotent). */
  scheduleBootRecovery(): void;
  /** Run a serialized scan & recovery pass across ledger + (optional) persisted sessions. */
  scanAndResume(trigger: 'boot' | 'manual'): Promise<BootSummary>;
  private executeScan;
  private runRecoveryWave;
  private collectCandidateIds;
  /** Phase 1: Pure read-only inspection & guardrail checks with O(1) store lookups. */
  private triageOneSession;
  /** Phase 2: Activate one triaged session and deliver its continuation / goal re-arm. */
  private executePreparedResume;
  private executePreparedResumeInner;
  private activateAndResume;
  private evaluateBreaker;
  private recordBreakerAttempt;
  private tripBreaker;
  private recordHistory;
}
/** Structurally compatible with `@deepseek-ai/dsh-commands` CommandResult without bundling its types. */
type AutoResumeCommandResult = {
  readonly kind: 'success';
  readonly text: string;
} | {
  readonly kind: 'error';
  readonly text: string;
};
interface CommandRegistrationDeps {
  engine: AutoResumeEngine;
  updateConfig: (patch: Partial<ResolvedAutoResumeConfig>) => Promise<void>;
  getLocale: () => HostLocale;
}
interface CommandInvocationLike {
  rawInput?: string;
  input?: string;
  agent?: {
    id?: string;
  };
  session?: {
    id?: string;
  };
  sessionId?: string;
}
/** Pure command executor (tested directly in Vitest without Cordis). */
declare function executeAutoResumeCommand(rawInput: string, deps: CommandRegistrationDeps, callCtx?: CommandInvocationLike): Promise<AutoResumeCommandResult>;
/** Register `/auto-resume` (falling back to `/ar` on name collision) inside `ctx.inject(['commands'])`. */
declare function registerAutoResumeCommands(ctx: Context, deps: CommandRegistrationDeps): void;
interface AutoResumeWebStatus extends AutoResumeStatusSnapshot {
  plugin: string;
  version: string;
  controlKey: string;
  now: number;
}
interface WebRoutesDeps {
  engine: AutoResumeEngine;
  updateConfig: (patch: Partial<ResolvedAutoResumeConfig>) => Promise<void>;
}
/** Mint a fresh 32-byte hex control key unique to this host process. */
declare function createControlKey(): string;
declare function hostIsLoopback(req: IncomingMessage): boolean;
declare function originIsLoopback(req: IncomingMessage): boolean;
declare function buildWebStatus(engine: AutoResumeEngine, controlKey: string): AutoResumeWebStatus;
/** Pure handler factory (tested directly without starting an HTTP server). */
declare function createWebRouteHandlers(deps: WebRoutesDeps, controlKey?: string): {
  controlKey: string;
  handleStatus: (req: IncomingMessage, res: ServerResponse) => void;
  handleControl: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
};
/** Register loopback status & control routes whenever `webServer` is present. */
declare function registerWebRoutes(ctx: Context, deps: WebRoutesDeps): void;
interface DshGoPanelScope {
  sessionId?: string;
  locale?: string;
}
interface DshGoPanelDeps {
  engine: AutoResumeEngine;
  updateConfig: (patch: Partial<ResolvedAutoResumeConfig>) => Promise<void>;
  getLocale: () => HostLocale;
}
interface PanelViewOptions {
  enabled?: boolean;
  panelLayout?: PanelLayout;
  panelAccent?: PanelAccent;
}
declare function buildPanelData(status: AutoResumeStatusSnapshot, locale: HostLocale, scope?: DshGoPanelScope, now?: number): Record<string, unknown>;
declare function buildPanelView(locale: HostLocale, scope?: DshGoPanelScope, options?: PanelViewOptions): Record<string, unknown>;
/** Register the native DSH-Go View v2 console strictly inside `ctx.inject(['dshGo'])`. */
declare function registerDshGoPanel(ctx: Context, deps: DshGoPanelDeps): void;
declare const name = "auto-resume";
declare const inject: string[];
/** Cordis plugin entry point. */
declare function apply(ctx: Context, rawConfig?: RawAutoResumeConfig): void;
export { ALL_RESUME_MODES, AUTO_RESUME_RPC_PREFIX, type ActiveSessionRecord, type AnalyzeSessionOptions, AutoResumeEngine, type AutoResumeHostBridge, type AutoResumeStateDocument, type AutoResumeStatusSnapshot, AutoResumeStore, type AutoResumeWebStatus, type BootSummary, type BreakerBudgetEvaluation, CORDIS_PLUGIN_NAME, type CircuitBreakerRecord, type ClassifiedCommand, Config, DEFAULT_CONFIG, DEFAULT_CONTINUE_PROMPT, DEFAULT_SUBAGENT_CONTINUE_PROMPT, type DurableGoalSummary, type GoalViewLike, type InterruptionKind, type LiveAgentLike, type LiveSessionLike, PLUGIN_DISPLAY_NAME, PLUGIN_PACKAGE_NAME, PLUGIN_VERSION, type RawAutoResumeConfig, type RecoveryHistoryEntry, type RecoveryOutcome, type ResolvedAutoResumeConfig, type ResumeMode, type SessionEventLike, type SessionHeaderLike, type SessionRecoveryAssessment, type SubagentDescriptorMode, type SubagentResumeRequest, activeEngineName, analyzeJsonlTranscriptsBatch, analyzeSessionLog, analyzeSessionsBatch, apply, buildPanelData, buildPanelView, buildWebStatus, classifyCommandInput, classifyCommandOpcodes, classifyCommandsBatch, classifyTurnEndReason, computeBackoffDelayMs, createControlKey, createWebRouteHandlers, decodeStateDocument, defaultStatePath, emptyStateDocument, evaluateBreakerBudget, executeAutoResumeCommand, formatParentResumedChildrenNote, hostIsLoopback, inject, isAutoResumeMessageData, isHumanUserMessageData, isResumeMode, isSubagentHeader, name, originIsLoopback, registerAutoResumeCommands, registerDshGoPanel, registerWebRoutes, resolveConfigSnapshot, sanitizeConfigPatch, unwrapVolatile };