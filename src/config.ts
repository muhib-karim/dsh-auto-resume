/**
 * Plugin configuration schema (Schemastery) and live volatile resolution.
 *
 * Every field is declared `.volatile()` so edits from DSH Web, DSH Desktop,
 * and DSH-Go (`Settings → Plugins → DSH Auto Resume → Settings`) apply
 * immediately without reloading the plugin or restarting the engine.
 *
 * @module dsh-auto-resume/config
 */

import z from '@deepseek-ai/schemastery'
import { DEFAULT_CONTINUE_PROMPT, DEFAULT_SUBAGENT_CONTINUE_PROMPT } from './brand.ts'
import { isHostLocale, type LocalePreference } from './i18n.ts'

export type ResumeMode = 'all' | 'turns-only' | 'goals-only'
export type PanelLayout = 'tabs' | 'compact'
export type PanelAccent = 'green' | 'app' | 'teal' | 'blue' | 'indigo' | 'violet' | 'amber'

export const ALL_RESUME_MODES: readonly ResumeMode[] = ['all', 'turns-only', 'goals-only']
export const ALL_PANEL_LAYOUTS: readonly PanelLayout[] = ['tabs', 'compact']
export const ALL_PANEL_ACCENTS: readonly PanelAccent[] = ['green', 'app', 'teal', 'blue', 'indigo', 'violet', 'amber']

/** A Cordis volatile config wrapper exposing `.get()`. */
export interface VolatileBox<T> {
  get(): T
}

export type MaybeVolatile<T> = T | VolatileBox<T> | undefined

/** Raw config object passed by Cordis `apply(ctx, config)` (or plain object in tests). */
export interface RawAutoResumeConfig {
  enabled?: MaybeVolatile<boolean>
  resumeMode?: MaybeVolatile<ResumeMode>
  includeGracefulRestart?: MaybeVolatile<boolean>
  includeColdScan?: MaybeVolatile<boolean>
  skipAwaitingUserInput?: MaybeVolatile<boolean>
  resumeSubagents?: MaybeVolatile<boolean>
  maxSubagentDepth?: MaybeVolatile<number>
  startupDelaySeconds?: MaybeVolatile<number>
  staggerMs?: MaybeVolatile<number>
  maxConcurrentResumes?: MaybeVolatile<number>
  maxAgeMinutes?: MaybeVolatile<number>
  maxAutoResumesPerSession?: MaybeVolatile<number>
  cooldownWindowMinutes?: MaybeVolatile<number>
  continuePrompt?: MaybeVolatile<string>
  subagentContinuePrompt?: MaybeVolatile<string>
  locale?: MaybeVolatile<LocalePreference>
  panelLayout?: MaybeVolatile<PanelLayout>
  panelAccent?: MaybeVolatile<PanelAccent>
}

/** Fully resolved, bounds-checked runtime configuration snapshot. */
export interface ResolvedAutoResumeConfig {
  enabled: boolean
  resumeMode: ResumeMode
  includeGracefulRestart: boolean
  includeColdScan: boolean
  skipAwaitingUserInput: boolean
  resumeSubagents: boolean
  maxSubagentDepth: number
  startupDelaySeconds: number
  staggerMs: number
  maxConcurrentResumes: number
  maxAgeMinutes: number
  maxAutoResumesPerSession: number
  cooldownWindowMinutes: number
  continuePrompt: string
  subagentContinuePrompt: string
  locale: LocalePreference
  panelLayout: PanelLayout
  panelAccent: PanelAccent
}

export const DEFAULT_CONFIG: Readonly<ResolvedAutoResumeConfig> = Object.freeze({
  enabled: true,
  resumeMode: 'all',
  includeGracefulRestart: true,
  includeColdScan: true,
  skipAwaitingUserInput: true,
  resumeSubagents: true,
  maxSubagentDepth: 3,
  startupDelaySeconds: 4,
  staggerMs: 1500,
  maxConcurrentResumes: 3,
  maxAgeMinutes: 60,
  maxAutoResumesPerSession: 2,
  cooldownWindowMinutes: 15,
  continuePrompt: DEFAULT_CONTINUE_PROMPT,
  subagentContinuePrompt: DEFAULT_SUBAGENT_CONTINUE_PROMPT,
  locale: 'auto',
  panelLayout: 'tabs',
  panelAccent: 'green',
})

/** Unwrap a Cordis `.volatile()` reference or accept a plain value in tests/CLI. */
export function unwrapVolatile<T>(value: MaybeVolatile<T>, fallback: T): T {
  if (value === undefined) return fallback
  if (typeof value === 'object' && value !== null && typeof (value as { get?: unknown }).get === 'function') {
    const inner = (value as VolatileBox<T>).get()
    return inner === undefined ? fallback : inner
  }
  return value as T
}

export function isResumeMode(value: unknown): value is ResumeMode {
  return value === 'all' || value === 'turns-only' || value === 'goals-only'
}

export function isLocalePreference(value: unknown): value is LocalePreference {
  return value === 'auto' || isHostLocale(value)
}

export function isPanelLayout(value: unknown): value is PanelLayout {
  return value === 'tabs' || value === 'compact'
}

export function isPanelAccent(value: unknown): value is PanelAccent {
  return typeof value === 'string' && (ALL_PANEL_ACCENTS as readonly string[]).includes(value)
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

/** Resolve live config values with optional local overrides (used when `settings` service is absent). */
export function resolveConfigSnapshot(
  raw: RawAutoResumeConfig | undefined,
  overrides?: Partial<ResolvedAutoResumeConfig>,
): ResolvedAutoResumeConfig {
  const pick = <K extends keyof ResolvedAutoResumeConfig>(key: K): ResolvedAutoResumeConfig[K] => {
    const override = overrides?.[key]
    if (override !== undefined) return override
    return unwrapVolatile(raw?.[key] as MaybeVolatile<ResolvedAutoResumeConfig[K]>, DEFAULT_CONFIG[key])
  }

  const rawMode = pick('resumeMode')
  const rawLocale = pick('locale')
  const rawLayout = pick('panelLayout')
  const rawAccent = pick('panelAccent')
  const rawPrompt = pick('continuePrompt')
  const trimmedPrompt = typeof rawPrompt === 'string' && rawPrompt.trim().length > 0
    ? rawPrompt.trim()
    : DEFAULT_CONFIG.continuePrompt
  const rawSubagentPrompt = pick('subagentContinuePrompt')
  const trimmedSubagentPrompt = typeof rawSubagentPrompt === 'string' && rawSubagentPrompt.trim().length > 0
    ? rawSubagentPrompt.trim()
    : DEFAULT_CONFIG.subagentContinuePrompt

  return {
    enabled: Boolean(pick('enabled')),
    resumeMode: isResumeMode(rawMode) ? rawMode : DEFAULT_CONFIG.resumeMode,
    includeGracefulRestart: Boolean(pick('includeGracefulRestart')),
    includeColdScan: Boolean(pick('includeColdScan')),
    skipAwaitingUserInput: Boolean(pick('skipAwaitingUserInput')),
    resumeSubagents: Boolean(pick('resumeSubagents')),
    maxSubagentDepth: clampInt(pick('maxSubagentDepth'), 1, 10, DEFAULT_CONFIG.maxSubagentDepth),
    startupDelaySeconds: clampInt(pick('startupDelaySeconds'), 0, 120, DEFAULT_CONFIG.startupDelaySeconds),
    staggerMs: clampInt(pick('staggerMs'), 0, 30_000, DEFAULT_CONFIG.staggerMs),
    maxConcurrentResumes: clampInt(pick('maxConcurrentResumes'), 1, 10, DEFAULT_CONFIG.maxConcurrentResumes),
    maxAgeMinutes: clampInt(pick('maxAgeMinutes'), 1, 1440, DEFAULT_CONFIG.maxAgeMinutes),
    maxAutoResumesPerSession: clampInt(pick('maxAutoResumesPerSession'), 1, 10, DEFAULT_CONFIG.maxAutoResumesPerSession),
    cooldownWindowMinutes: clampInt(pick('cooldownWindowMinutes'), 1, 120, DEFAULT_CONFIG.cooldownWindowMinutes),
    continuePrompt: trimmedPrompt,
    subagentContinuePrompt: trimmedSubagentPrompt,
    locale: isLocalePreference(rawLocale) ? rawLocale : DEFAULT_CONFIG.locale,
    panelLayout: isPanelLayout(rawLayout) ? rawLayout : DEFAULT_CONFIG.panelLayout,
    panelAccent: isPanelAccent(rawAccent) ? rawAccent : DEFAULT_CONFIG.panelAccent,
  }
}

/** Validate and clamp a partial config update from Web/DSH-Go/CLI controls. */
export function sanitizeConfigPatch(input: Record<string, unknown>): Partial<ResolvedAutoResumeConfig> {
  const out: Partial<ResolvedAutoResumeConfig> = {}
  if (typeof input['enabled'] === 'boolean') out.enabled = input['enabled']
  if (isResumeMode(input['resumeMode'])) out.resumeMode = input['resumeMode']
  if (typeof input['includeGracefulRestart'] === 'boolean') out.includeGracefulRestart = input['includeGracefulRestart']
  if (typeof input['includeColdScan'] === 'boolean') out.includeColdScan = input['includeColdScan']
  if (typeof input['skipAwaitingUserInput'] === 'boolean') out.skipAwaitingUserInput = input['skipAwaitingUserInput']
  if (typeof input['resumeSubagents'] === 'boolean') out.resumeSubagents = input['resumeSubagents']
  if (typeof input['maxSubagentDepth'] === 'number' && Number.isFinite(input['maxSubagentDepth'])) {
    out.maxSubagentDepth = clampInt(input['maxSubagentDepth'], 1, 10, DEFAULT_CONFIG.maxSubagentDepth)
  }
  if (typeof input['startupDelaySeconds'] === 'number' && Number.isFinite(input['startupDelaySeconds'])) {
    out.startupDelaySeconds = clampInt(input['startupDelaySeconds'], 0, 120, DEFAULT_CONFIG.startupDelaySeconds)
  }
  if (typeof input['staggerMs'] === 'number' && Number.isFinite(input['staggerMs'])) {
    out.staggerMs = clampInt(input['staggerMs'], 0, 30_000, DEFAULT_CONFIG.staggerMs)
  }
  if (typeof input['maxConcurrentResumes'] === 'number' && Number.isFinite(input['maxConcurrentResumes'])) {
    out.maxConcurrentResumes = clampInt(input['maxConcurrentResumes'], 1, 10, DEFAULT_CONFIG.maxConcurrentResumes)
  }
  if (typeof input['maxAgeMinutes'] === 'number' && Number.isFinite(input['maxAgeMinutes'])) {
    out.maxAgeMinutes = clampInt(input['maxAgeMinutes'], 1, 1440, DEFAULT_CONFIG.maxAgeMinutes)
  }
  if (typeof input['maxAutoResumesPerSession'] === 'number' && Number.isFinite(input['maxAutoResumesPerSession'])) {
    out.maxAutoResumesPerSession = clampInt(
      input['maxAutoResumesPerSession'],
      1,
      10,
      DEFAULT_CONFIG.maxAutoResumesPerSession,
    )
  }
  if (typeof input['cooldownWindowMinutes'] === 'number' && Number.isFinite(input['cooldownWindowMinutes'])) {
    out.cooldownWindowMinutes = clampInt(
      input['cooldownWindowMinutes'],
      1,
      120,
      DEFAULT_CONFIG.cooldownWindowMinutes,
    )
  }
  if (typeof input['continuePrompt'] === 'string') {
    const trimmed = input['continuePrompt'].trim()
    out.continuePrompt = trimmed.length > 0 ? trimmed.slice(0, 2000) : DEFAULT_CONFIG.continuePrompt
  }
  if (typeof input['subagentContinuePrompt'] === 'string') {
    const trimmed = input['subagentContinuePrompt'].trim()
    out.subagentContinuePrompt = trimmed.length > 0 ? trimmed.slice(0, 2000) : DEFAULT_CONFIG.subagentContinuePrompt
  }
  if (isLocalePreference(input['locale'])) out.locale = input['locale']
  if (isPanelLayout(input['panelLayout'])) out.panelLayout = input['panelLayout']
  if (isPanelAccent(input['panelAccent'])) out.panelAccent = input['panelAccent']
  return out
}

/**
 * Exported Cordis/Schemastery Config schema.
 *
 * Every field carries `.volatile()` so DSH Web, Desktop, and DSH-Go render
 * live-editable controls that apply immediately without restarting the engine.
 */
export const Config: z<RawAutoResumeConfig> = z.object({
  enabled: z.boolean().default(DEFAULT_CONFIG.enabled).volatile()
    .description('Automatically resume interrupted conversations and active goals after engine restarts.'),
  resumeMode: z.union([
    z.const('all').description('Resume both interrupted turns and disarmed active goals'),
    z.const('turns-only').description('Resume interrupted conversation turns only'),
    z.const('goals-only').description('Re-arm disarmed active /goal sessions only'),
  ]).default(DEFAULT_CONFIG.resumeMode).volatile()
    .description('Choose which interrupted work should be resumed automatically.'),
  includeGracefulRestart: z.boolean().default(DEFAULT_CONFIG.includeGracefulRestart).volatile()
    .description('Also resume turns interrupted by manual engine restarts or plugin reloads (aborted/disposed), not only crashes.'),
  includeColdScan: z.boolean().default(DEFAULT_CONFIG.includeColdScan).volatile()
    .description('Scan recent persisted sessions on startup even if the crash happened before live state was saved.'),
  skipAwaitingUserInput: z.boolean().default(DEFAULT_CONFIG.skipAwaitingUserInput).volatile()
    .description('Skip auto-resuming turns that were paused waiting for a command approval or user question.'),
  resumeSubagents: z.boolean().default(DEFAULT_CONFIG.resumeSubagents).volatile()
    .description('Also auto-resume interrupted continuable subagents and Agent Team teammates after restarts.'),
  maxSubagentDepth: z.number().step(1).min(1).max(10).default(DEFAULT_CONFIG.maxSubagentDepth).volatile()
    .description('Maximum subagent delegation depth to auto-resume (1 = direct children/teammates only).'),
  startupDelaySeconds: z.number().step(1).min(0).max(120).default(DEFAULT_CONFIG.startupDelaySeconds).volatile()
    .description('Seconds to wait after engine startup so providers, plugins, and MCP servers finish initializing.'),
  staggerMs: z.number().step(100).min(0).max(30_000).default(DEFAULT_CONFIG.staggerMs).volatile()
    .description('Delay in milliseconds between resuming multiple conversations.'),
  maxConcurrentResumes: z.number().step(1).min(1).max(10).default(DEFAULT_CONFIG.maxConcurrentResumes).volatile()
    .description('Maximum number of conversations to resume in parallel on startup.'),
  maxAgeMinutes: z.number().step(1).min(1).max(1440).default(DEFAULT_CONFIG.maxAgeMinutes).volatile()
    .description('Only resume conversations that were active within the last N minutes.'),
  maxAutoResumesPerSession: z.number().step(1).min(1).max(10).default(DEFAULT_CONFIG.maxAutoResumesPerSession).volatile()
    .description('Crash-loop protection: stop auto-resuming a session after this many consecutive restarts within the cooldown window.'),
  cooldownWindowMinutes: z.number().step(1).min(1).max(120).default(DEFAULT_CONFIG.cooldownWindowMinutes).volatile()
    .description('Rolling time window in minutes for the consecutive-restart circuit breaker.'),
  continuePrompt: z.string().role('textarea').default(DEFAULT_CONFIG.continuePrompt).volatile()
    .description('Prompt sent to resume a normal interrupted conversation (not used when re-arming /goal).'),
  subagentContinuePrompt: z.string().role('textarea').default(DEFAULT_CONFIG.subagentContinuePrompt).volatile()
    .description('Prompt sent to resume an interrupted continuable subagent or teammate.'),
  locale: z.union([
    z.const('auto').description('Follow host / app language (defaults to English)'),
    z.const('en').description('English'),
    z.const('zh').description('简体中文'),
    z.const('ja').description('日本語'),
    z.const('ko').description('한국어'),
    z.const('es').description('Español'),
    z.const('fr').description('Français'),
    z.const('de').description('Deutsch'),
    z.const('ru').description('Русский'),
  ]).default(DEFAULT_CONFIG.locale).volatile()
    .description('Language used by slash commands and the DSH-Go console.'),
  panelLayout: z.union([
    z.const('tabs').description('Organized tabs (Overview / Activity / Customize)'),
    z.const('compact').description('Compact single-screen summary'),
  ]).default(DEFAULT_CONFIG.panelLayout).volatile()
    .description('Layout style for the native DSH-Go console.'),
  panelAccent: z.union([
    z.const('green').description('Emerald Green (default)'),
    z.const('app').description('Follow DSH-Go app theme color'),
    z.const('teal').description('Teal'),
    z.const('blue').description('Blue'),
    z.const('indigo').description('Indigo'),
    z.const('violet').description('Violet'),
    z.const('amber').description('Amber'),
  ]).default(DEFAULT_CONFIG.panelAccent).volatile()
    .description('Accent color for the native DSH-Go console.'),
}).i18n({
  en: {
    $description: 'Automatically resume interrupted conversations and active goals after engine restarts.',
    enabled: 'Automatically resume interrupted conversations and active goals after engine restarts.',
    resumeMode: 'What to resume automatically after a restart (all, turns-only, or goals-only).',
    includeGracefulRestart: 'Resume turns stopped by manual engine restarts or plugin reloads in addition to crashes.',
    includeColdScan: 'Also inspect recent sessions on disk at startup in case a hard kill bypassed the live tracker.',
    skipAwaitingUserInput: 'Skip sessions that were waiting on a command approval or ask_user_question prompt.',
    resumeSubagents: 'Also auto-resume interrupted continuable subagents and Agent Team teammates.',
    maxSubagentDepth: 'Maximum subagent delegation depth to auto-resume (1 = direct children only).',
    startupDelaySeconds: 'Grace delay (seconds) after engine boot before resuming conversations.',
    staggerMs: 'Spacing (ms) between resuming multiple conversations.',
    maxConcurrentResumes: 'Maximum conversations resumed at once.',
    maxAgeMinutes: 'Ignore interrupted sessions older than this many minutes.',
    maxAutoResumesPerSession: 'Crash-loop guard: max consecutive auto-resumes per session before pausing it.',
    cooldownWindowMinutes: 'Rolling window (minutes) for counting consecutive auto-resumes.',
    continuePrompt: 'Continuation message sent to resume an interrupted chat turn.',
    subagentContinuePrompt: 'Continuation message sent to resume an interrupted subagent or teammate.',
    locale: 'Display language for commands and DSH-Go console.',
    panelLayout: 'Layout style for the native DSH-Go mobile console (tabs or compact).',
    panelAccent: 'Accent color for the native DSH-Go mobile console.',
  },
  zh: {
    $description: '引擎重启后自动续跑被打断的对话，并重新激活运行中的长期目标。',
    enabled: '开启后，引擎重启或异常退出恢复时自动续跑被打断的对话与活跃目标。',
    resumeMode: '自动续跑范围：全部（对话+目标）、仅中断对话、或仅长期目标。',
    includeGracefulRestart: '手动点击“重启引擎”或重载插件导致的中断也自动续跑（不仅限于崩溃/OOM）。',
    includeColdScan: '启动时同时扫描磁盘上最近活跃的会话，防止进程被强杀来不及写状态。',
    skipAwaitingUserInput: '跳过重启前正停在“等待审批”或“等待用户回答问题”的对话。',
    resumeSubagents: '引擎重启后同时自动续跑被打断的可续跑子代理与团队成员（Teammate）。',
    maxSubagentDepth: '允许自动续跑的子代理最大嵌套深度（1 表示仅直接子代理/队友）。',
    startupDelaySeconds: '引擎启动后等待多少秒再开始续跑（等待模型、插件和 MCP 就绪）。',
    staggerMs: '同时恢复多个对话时的间隔时间（毫秒），避免并发请求风暴。',
    maxConcurrentResumes: '单次启动最多同时恢复的对话数量。',
    maxAgeMinutes: '仅恢复最近 N 分钟内仍有活动的被打断对话。',
    maxAutoResumesPerSession: '防重启循环保护：单个会话在冷却窗口内最多连续自动续跑几次。',
    cooldownWindowMinutes: '防循环熔断的滚动统计窗口（分钟）。',
    continuePrompt: '恢复普通被打断对话时发送给模型的续跑提示词（/goal 目标直接复用目标续跑）。',
    subagentContinuePrompt: '恢复被打断的子代理或团队成员时发送的续跑提示词。',
    locale: '命令与 DSH-Go 面板显示语言。',
    panelLayout: 'DSH-Go 原生面板布局风格（分标签或精简单页）。',
    panelAccent: 'DSH-Go 原生面板主题强调色。',
  },
  ja: {
    $description: 'エンジン再起動後、中断された会話とアクティブな /goal 目標を自動的に再開します。',
    enabled: '再起動後に中断された会話と目標を自動で再開します。',
    resumeMode: '自動再開の対象（すべて、会話のみ、目標のみ）。',
    includeGracefulRestart: 'クラッシュだけでなく手動再起動やプラグイン再読み込みによる中断も再開します。',
    includeColdScan: '強制終了時に備え、起動時にディスク上の最近のセッションもスキャンします。',
    skipAwaitingUserInput: '承認待ちや質問待ちだった会話はスキップします。',
    resumeSubagents: '再起動時に中断された継続可能なサブエージェントやチームメイトも自動再開します。',
    maxSubagentDepth: '自動再開するサブエージェントの最大ネスト深度（1 = 直接の子のみ）。',
    startupDelaySeconds: '起動後、再開を開始するまでの待機秒数。',
    staggerMs: '複数の会話を再開する際の間隔（ミリ秒）。',
    maxConcurrentResumes: '同時に再開する最大会話数。',
    maxAgeMinutes: 'この分数より古い中断セッションは無視します。',
    maxAutoResumesPerSession: 'ループ防止：連続自動再開の上限回数。',
    cooldownWindowMinutes: 'ループ防止カウントの時間枠（分）。',
    continuePrompt: '中断された通常会話の再開時に送信するプロンプト。',
    subagentContinuePrompt: '中断されたサブエージェントやチームメイトの再開時に送信するプロンプト。',
    locale: 'コマンドと DSH-Go パネルの表示言語。',
    panelLayout: 'DSH-Go ネイティブパネルのレイアウト（タブ / コンパクト）。',
    panelAccent: 'DSH-Go ネイティブパネルのアクセントカラー。',
  },
  ko: {
    $description: '엔진 재시작 후 중단된 대화와 활성 /goal 목표를 자동으로 이어갑니다.',
    enabled: '재시작 후 중단된 대화와 목표를 자동으로 재개합니다.',
    resumeMode: '자동 재개 대상(전체, 대화만, 목표만).',
    includeGracefulRestart: '강제 종료뿐 아니라 수동 재시작 및 플러그인 리로드로 중단된 대화도 재개합니다.',
    includeColdScan: '갑작스러운 종료에 대비해 시작 시 최근 저장된 세션도 검사합니다.',
    skipAwaitingUserInput: '승인 또는 사용자 질문 대기 중이던 대화는 건너뜁니다.',
    resumeSubagents: '재시작 시 중단된 지속형 서브에이전트와 팀원도 자동으로 재개합니다.',
    maxSubagentDepth: '자동 재개할 서브에이전트 최대 중첩 깊이(1 = 직속 자식만).',
    startupDelaySeconds: '엔진 시작 후 재개 전 대기 시간(초).',
    staggerMs: '여러 대화를 재개할 때의 간격(밀리초).',
    maxConcurrentResumes: '동시에 재개할 최대 대화 수.',
    maxAgeMinutes: '이 시간(분)보다 오래된 중단 세션은 무시합니다.',
    maxAutoResumesPerSession: '반복 재시작 방지: 세션당 최대 연속 자동 재개 횟수.',
    cooldownWindowMinutes: '회로 차단기 집계 시간 창(분).',
    continuePrompt: '중단된 일반 대화를 재개할 때 전송할 프롬프트.',
    subagentContinuePrompt: '중단된 서브에이전트나 팀원을 재개할 때 전송할 프롬프트.',
    locale: '명령어 및 DSH-Go 콘솔 표시 언어.',
    panelLayout: 'DSH-Go 네이티브 패널 레이아웃(탭 또는 컴팩트).',
    panelAccent: 'DSH-Go 네이티브 패널 강조 색상.',
  },
  es: {
    $description: 'Reanuda automáticamente conversaciones interrumpidas y metas /goal activas tras reiniciar el motor.',
    enabled: 'Reanuda automáticamente conversaciones y metas tras reinicios del motor.',
    resumeMode: 'Qué reanudar automáticamente (todo, solo turnos o solo metas).',
    includeGracefulRestart: 'Incluir reinicios manuales o recargas de plugins además de cierres inesperados.',
    includeColdScan: 'Analizar sesiones recientes en disco al iniciar por si un cierre brusco omitió el registro.',
    skipAwaitingUserInput: 'Omitir turnos que esperaban aprobación o respuesta del usuario.',
    resumeSubagents: 'Reanudar también subagentes continuables y compañeros de equipo interrumpidos.',
    maxSubagentDepth: 'Profundidad máxima de subagentes a reanudar automáticamente.',
    startupDelaySeconds: 'Espera inicial en segundos tras arrancar el motor.',
    staggerMs: 'Intervalo en ms entre reanudaciones múltiples.',
    maxConcurrentResumes: 'Máximo de conversaciones reanudadas simultáneamente.',
    maxAgeMinutes: 'Ignorar sesiones interrumpidas más antiguas que estos minutos.',
    maxAutoResumesPerSession: 'Protección anti-bucle: máximo de reanudaciones consecutivas por sesión.',
    cooldownWindowMinutes: 'Ventana de tiempo (minutos) del protector anti-bucle.',
    continuePrompt: 'Mensaje enviado para reanudar una conversación interrumpida.',
    subagentContinuePrompt: 'Mensaje enviado para reanudar un subagente o compañero interrumpido.',
    locale: 'Idioma de los comandos y la consola DSH-Go.',
    panelLayout: 'Diseño de la consola nativa DSH-Go (pestañas o compacto).',
    panelAccent: 'Color de acento de la consola nativa DSH-Go.',
  },
  fr: {
    $description: 'Reprend automatiquement les conversations interrompues et les objectifs /goal actifs après un redémarrage.',
    enabled: 'Reprendre automatiquement les conversations et objectifs après redémarrage.',
    resumeMode: 'Portée de reprise automatique (tout, tours seuls ou objectifs seuls).',
    includeGracefulRestart: 'Inclure les redémarrages manuels et rechargements de plugins en plus des plantages.',
    includeColdScan: 'Analyser les sessions récentes sur disque au démarrage.',
    skipAwaitingUserInput: 'Ignorer les tours en attente de validation ou de réponse utilisateur.',
    resumeSubagents: 'Reprendre aussi les sous-agents et coéquipiers continuables interrompus.',
    maxSubagentDepth: 'Profondeur maximale de délégation des sous-agents à reprendre.',
    startupDelaySeconds: 'Délai en secondes après démarrage avant de reprendre.',
    staggerMs: 'Espacement en ms entre plusieurs reprises.',
    maxConcurrentResumes: 'Nombre maximal de reprises simultanées.',
    maxAgeMinutes: 'Ignorer les sessions interrompues plus anciennes que ce délai (minutes).',
    maxAutoResumesPerSession: 'Protection anti-boucle : reprises consécutives max par session.',
    cooldownWindowMinutes: 'Fenêtre glissante (minutes) du coupe-circuit.',
    continuePrompt: 'Message envoyé pour reprendre un tour interrompu.',
    subagentContinuePrompt: 'Message envoyé pour reprendre un sous-agent ou coéquipier interrompu.',
    locale: 'Langue des commandes et de la console DSH-Go.',
    panelLayout: 'Disposition de la console native DSH-Go (onglets ou compact).',
    panelAccent: 'Couleur d’accent de la console native DSH-Go.',
  },
  de: {
    $description: 'Setzt unterbrochene Chats und aktive /goal-Ziele nach Engine-Neustarts automatisch fort.',
    enabled: 'Unterbrochene Chats und Ziele nach Neustarts automatisch fortsetzen.',
    resumeMode: 'Umfang der automatischen Wiederaufnahme (alle, nur Chats, nur Ziele).',
    includeGracefulRestart: 'Auch bei manuellem Neustart oder Plugin-Reload fortsetzen.',
    includeColdScan: 'Beim Start auch kürzliche Sitzungen auf der Festplatte prüfen.',
    skipAwaitingUserInput: 'Chats überspringen, die auf Freigabe oder Nutzereingabe warteten.',
    resumeSubagents: 'Auch unterbrochene fortsetzbare Subagenten und Teammitglieder automatisch fortsetzen.',
    maxSubagentDepth: 'Maximale Verschachtelungstiefe für automatisch fortgesetzte Subagenten.',
    startupDelaySeconds: 'Startverzögerung in Sekunden vor der Wiederaufnahme.',
    staggerMs: 'Abstand in ms zwischen mehreren Wiederaufnahmen.',
    maxConcurrentResumes: 'Maximale gleichzeitige Wiederaufnahmen.',
    maxAgeMinutes: 'Unterbrochene Sitzungen älter als N Minuten ignorieren.',
    maxAutoResumesPerSession: 'Schleifenschutz: max. automatische Neustarts pro Sitzung.',
    cooldownWindowMinutes: 'Zeitfenster in Minuten für den Schleifenschutz.',
    continuePrompt: 'Nachricht zum Fortsetzen eines unterbrochenen Chats.',
    subagentContinuePrompt: 'Nachricht zum Fortsetzen eines unterbrochenen Subagenten oder Teammitglieds.',
    locale: 'Anzeigesprache für Befehle und DSH-Go-Konsole.',
    panelLayout: 'Layout der nativen DSH-Go-Konsole (Tabs oder Kompakt).',
    panelAccent: 'Akzentfarbe der nativen DSH-Go-Konsole.',
  },
  ru: {
    $description: 'Автоматически продолжает прерванные чаты и активные цели /goal после перезапуска движка.',
    enabled: 'Автоматически продолжать прерванные диалоги и цели после перезапуска.',
    resumeMode: 'Что восстанавливать автоматически (всё, только чаты или только цели).',
    includeGracefulRestart: 'Восстанавливать также после ручного перезапуска движка или плагинов.',
    includeColdScan: 'Сканировать недавние сессии на диске при запуске.',
    skipAwaitingUserInput: 'Пропускать чаты, ожидавшие подтверждения или ответа пользователя.',
    resumeSubagents: 'Также автоматически продолжать прерванных продолжаемых субагентов и участников команды.',
    maxSubagentDepth: 'Максимальная глубина вложенности субагентов для автопродолжения.',
    startupDelaySeconds: 'Задержка (в секундах) после старта движка перед восстановлением.',
    staggerMs: 'Интервал (мс) между запуском нескольких восстановлений.',
    maxConcurrentResumes: 'Максимум одновременных восстановлений.',
    maxAgeMinutes: 'Игнорировать прерванные сессии старше N минут.',
    maxAutoResumesPerSession: 'Защита от цикла: максимум подряд автоперезапусков на сессию.',
    cooldownWindowMinutes: 'Окно времени (в минутах) для счётчика защиты от цикла.',
    continuePrompt: 'Сообщение для продолжения прерванного диалога.',
    subagentContinuePrompt: 'Сообщение для продолжения прерванного субагента или участника команды.',
    locale: 'Язык команд и панели DSH-Go.',
    panelLayout: 'Стиль панели DSH-Go (вкладки или компактный вид).',
    panelAccent: 'Цвет акцента панели DSH-Go.',
  },
}) as unknown as z<RawAutoResumeConfig>
