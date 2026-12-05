/**
 * Native DSH-Go mobile console (View v2) for DSH Auto Resume.
 *
 * Distinct Guardian-style layout with:
 * - Tinted status hero banner card with inline ACTIVE/PAUSED pill and 3-stat KPI row
 * - Organized 3-tab mobile layout (Overview / Activity / Customize) or Compact single-screen view
 * - One-tap segmented resume scope switcher (All / Turns / Goals)
 * - Live timing & crash-loop guard steppers inside a collapsible section
 * - Built-in display customization (panel layout + brand accent color) and quick Web jump
 *
 * Registered strictly through `ctx.inject(['dshGo'], ...)` (never in top-level
 * `inject`) so DSH Desktop, `dsh web`, and CLI/headless profiles load cleanly
 * without requiring the DSH-Go bridge.
 *
 * @module dsh-auto-resume/dshgo-panel
 */

import type { Context } from '@deepseek-ai/cordis'
import { DSHGO_PANEL_ID } from './brand.ts'
import {
  isPanelAccent,
  isPanelLayout,
  isResumeMode,
  type PanelAccent,
  type PanelLayout,
  type ResolvedAutoResumeConfig,
  type ResumeMode,
} from './config.ts'
import { pickLocale, resolveHostLocale, t, type HostLocale } from './i18n.ts'
import type { AutoResumeEngine, AutoResumeStatusSnapshot } from './recovery.ts'
import type { RecoveryHistoryEntry } from './store.ts'

interface DshGoPanelScope {
  sessionId?: string
  locale?: string
}

interface DshGoPanelCaps {
  locale?: string
}

interface DshGoPanelEvent {
  action?: string
  value?: Record<string, unknown>
  locale?: string
}

interface DshGoHostService {
  panel: (
    id: string,
    definition: {
      view: (scope?: DshGoPanelScope, caps?: DshGoPanelCaps) => Record<string, unknown>
      data: (
        scope: DshGoPanelScope | undefined,
        emit: (snapshot: Record<string, unknown>) => void,
        caps?: DshGoPanelCaps,
      ) => (() => void) | void
      actions: Record<string, (scope: DshGoPanelScope | undefined, event?: DshGoPanelEvent) => unknown>
    },
  ) => (() => void) | void
  refresh?: (id: string, scope?: DshGoPanelScope) => void
}

export interface DshGoPanelDeps {
  engine: AutoResumeEngine
  updateConfig: (patch: Partial<ResolvedAutoResumeConfig>) => Promise<void>
  getLocale: () => HostLocale
}

export interface PanelViewOptions {
  enabled?: boolean
  panelLayout?: PanelLayout
  panelAccent?: PanelAccent
}

function accentOptions(locale: HostLocale): Array<{ value: PanelAccent; label: string }> {
  if (locale === 'zh') {
    return [
      { value: 'green', label: '翡翠绿（默认）' },
      { value: 'app', label: '跟随 App 主题色' },
      { value: 'teal', label: '松石青' },
      { value: 'blue', label: '雾海蓝' },
      { value: 'indigo', label: '靛青蓝' },
      { value: 'violet', label: '暮光紫' },
      { value: 'amber', label: '琥珀金' },
    ]
  }
  return [
    { value: 'green', label: 'Emerald (Default)' },
    { value: 'app', label: 'Match App Theme' },
    { value: 'teal', label: 'Teal' },
    { value: 'blue', label: 'Blue' },
    { value: 'indigo', label: 'Indigo' },
    { value: 'violet', label: 'Violet' },
    { value: 'amber', label: 'Amber' },
  ]
}

function panelLocale(
  deps: DshGoPanelDeps,
  caps?: DshGoPanelCaps,
  scope?: DshGoPanelScope,
  event?: DshGoPanelEvent,
): HostLocale {
  const pref = deps.engine.getStatus().config.locale
  if (pref === 'en' || pref === 'zh') return pref
  for (const candidate of [caps?.locale, event?.locale, scope?.locale]) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return resolveHostLocale(candidate)
    }
  }
  return pickLocale(pref, deps.getLocale())
}

function formatOutcome(locale: HostLocale, outcome: RecoveryHistoryEntry['outcome']): {
  label: string
  tone: 'good' | 'warn' | 'bad' | 'info' | 'muted'
  icon: string
} {
  switch (outcome) {
    case 'resumed-turn': return { label: t(locale, 'outcomeResumedTurn'), tone: 'good', icon: 'play' }
    case 'rearmed-goal': return { label: t(locale, 'outcomeRearmedGoal'), tone: 'good', icon: 'goal' }
    case 'woke-inbox': return { label: t(locale, 'outcomeWokeInbox'), tone: 'good', icon: 'send' }
    case 'circuit-broken': return { label: t(locale, 'outcomeCircuitBroken'), tone: 'warn', icon: 'warning' }
    case 'failed': return { label: t(locale, 'outcomeFailed'), tone: 'bad', icon: 'error' }
    case 'skipped-archived': return { label: t(locale, 'outcomeSkippedArchived'), tone: 'muted', icon: 'archive' }
    case 'skipped-paused': return { label: t(locale, 'outcomeSkippedPaused'), tone: 'muted', icon: 'pause' }
    case 'skipped-awaiting-input': return { label: t(locale, 'outcomeSkippedAwaiting'), tone: 'info', icon: 'question' }
    case 'skipped-stale': return { label: t(locale, 'outcomeSkippedStale'), tone: 'muted', icon: 'clock' }
    case 'skipped-mode': return { label: t(locale, 'outcomeSkippedMode'), tone: 'muted', icon: 'settings' }
    case 'skipped-busy': return { label: t(locale, 'outcomeSkippedBusy'), tone: 'info', icon: 'running' }
    case 'skipped-no-work': return { label: t(locale, 'outcomeSkippedNoWork'), tone: 'muted', icon: 'check' }
  }
}

function shortTime(ts: number, now: number, locale: HostLocale): string {
  const sec = Math.max(0, Math.floor((now - ts) / 1000))
  if (sec < 60) return locale === 'zh' ? `${sec}秒前` : `${sec}s ago`
  const min = Math.floor(sec / 60)
  if (min < 60) return locale === 'zh' ? `${min}分钟前` : `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return locale === 'zh' ? `${hr}小时前` : `${hr}h ago`
  return locale === 'zh' ? `${Math.floor(hr / 24)}天前` : `${Math.floor(hr / 24)}d ago`
}

export function buildPanelData(
  status: AutoResumeStatusSnapshot,
  locale: HostLocale,
  scope?: DshGoPanelScope,
  now: number = Date.now(),
): Record<string, unknown> {
  const c = status.config
  const sid = scope?.sessionId
  const currentPaused = sid !== undefined && status.pausedSessions.includes(sid)
  const currentBroken = sid !== undefined && status.circuitBrokenSessions.some((b) => b.sessionId === sid)

  const trackedItems = status.trackedSessions.slice(0, 8).map((rec) => ({
    icon: rec.hadArmedGoal ? 'goal' : 'running',
    tone: 'info',
    title: rec.title ?? rec.sessionId.slice(0, 22),
    subtitle: rec.hadArmedGoal ? t(locale, 'modeGoalsOnly') : t(locale, 'metricTracked'),
    trailing: shortTime(rec.updatedAt, now, locale),
  }))

  const historyItems = status.history.slice(0, 10).map((entry) => {
    const vis = formatOutcome(locale, entry.outcome)
    return {
      icon: vis.icon,
      tone: vis.tone,
      title: entry.title ?? entry.sessionId.slice(0, 22),
      subtitle: entry.detail !== undefined ? `${vis.label} · ${entry.detail}` : vis.label,
      trailing: shortTime(entry.at, now, locale),
    }
  })

  const statusLabel = c.enabled ? t(locale, 'statusOn') : t(locale, 'statusOff')
  const statusPill = c.enabled ? `● ${statusLabel.toUpperCase()}` : `○ ${statusLabel.toUpperCase()}`
  const statusColor = c.enabled ? 'green' : 'gray'
  const lastBootText = status.lastBoot !== undefined
    ? `${status.lastBoot.resumed} ${t(locale, 'metricResumed').toLowerCase()} · ${shortTime(status.lastBoot.completedAt ?? status.lastBoot.startedAt, now, locale)}`
    : '—'

  const policyItems: Array<{ label: string; value: string; tone?: string }> = [
    {
      label: t(locale, 'kvPolicyLabel'),
      value: `${c.startupDelaySeconds}s · max ${c.maxConcurrentResumes}`,
    },
    {
      label: t(locale, 'kvGuardLabel'),
      value: `${c.maxAutoResumesPerSession} / ${c.cooldownWindowMinutes}m`,
      tone: status.circuitBrokenSessions.length > 0 ? 'warn' : 'good',
    },
    {
      label: t(locale, 'kvLastBootLabel'),
      value: lastBootText,
    },
  ]

  const webUtilityRows = [
    {
      icon: 'web',
      title: t(locale, 'openWebTitle'),
      subtitle: t(locale, 'openWebSub'),
      action: 'openWeb',
    },
  ]

  return {
    enabled: c.enabled,
    resumeMode: c.resumeMode,
    includeGracefulRestart: c.includeGracefulRestart,
    includeColdScan: c.includeColdScan,
    skipAwaitingUserInput: c.skipAwaitingUserInput,
    startupDelaySeconds: c.startupDelaySeconds,
    maxConcurrentResumes: c.maxConcurrentResumes,
    maxAutoResumesPerSession: c.maxAutoResumesPerSession,
    panelLayout: c.panelLayout,
    panelAccent: c.panelAccent,
    heroTitleFallback: `${t(locale, 'title')} · ${statusLabel}`,
    statusPill,
    statusColor,
    statusLabel,
    statusTone: c.enabled ? 'good' : 'muted',
    subtitle: c.enabled ? t(locale, 'panelSubtitleOn') : t(locale, 'panelSubtitleOff'),
    trackedCount: status.trackedSessions.length,
    resumedCount: status.lastBoot?.resumed ?? 0,
    breakerCount: status.circuitBrokenSessions.length,
    breakerTone: status.circuitBrokenSessions.length > 0 ? 'warn' : 'muted',
    policySummary: `Delay ${c.startupDelaySeconds}s · Max ${c.maxConcurrentResumes} · Guard ${c.maxAutoResumesPerSession}/${c.cooldownWindowMinutes}m`,
    policyItems,
    chatIncluded: !currentPaused,
    chatNote: currentBroken
      ? t(locale, 'chatCircuitBroken')
      : currentPaused
        ? t(locale, 'chatExcluded')
        : t(locale, 'chatIncluded'),
    chatNoteColor: currentBroken ? 'amber' : currentPaused ? 'gray' : 'green',
    chatNoteTone: currentBroken ? 'warn' : currentPaused ? 'muted' : 'good',
    trackedItems,
    historyItems,
    webUtilityRows,
  }
}

export function buildPanelView(
  locale: HostLocale,
  scope?: DshGoPanelScope,
  options?: PanelViewOptions,
): Record<string, unknown> {
  const enabled = options?.enabled ?? true
  const layout: PanelLayout = options?.panelLayout ?? 'tabs'
  const accent: PanelAccent = options?.panelAccent ?? 'green'
  const hasSession = scope?.sessionId !== undefined && scope.sessionId.length > 0

  const heroCard: Record<string, unknown> = {
    type: 'stack',
    style: {
      card: 'tinted',
      background: enabled ? 'accent' : 'gray',
      padding: 'M',
      gap: 'S',
    },
    children: [
      {
        type: 'text',
        text: { $: 'data.heroTitleFallback' },
        style: { size: 'body', weight: 'bold', maxLines: 1 },
        spans: [
          { text: t(locale, 'title'), weight: 'bold' },
          { text: '  ' },
          {
            text: { $: 'data.statusPill' },
            weight: 'semibold',
            mono: true,
            color: { $: 'data.statusColor' },
            background: { $: 'data.statusColor' },
          },
        ],
      },
      {
        type: 'text',
        text: { $: 'data.subtitle' },
        tone: 'muted',
        style: { size: 'caption', maxLines: 2 },
      },
      {
        type: 'row',
        style: { columns: [1, 1, 1], gap: 'S' },
        children: [
          {
            type: 'metric',
            label: t(locale, 'metricTracked'),
            value: { $: 'data.trackedCount' },
            tone: 'info',
          },
          {
            type: 'metric',
            label: t(locale, 'metricResumed'),
            value: { $: 'data.resumedCount' },
            tone: 'good',
          },
          {
            type: 'metric',
            label: t(locale, 'metricBreakers'),
            value: { $: 'data.breakerCount' },
            tone: { $: 'data.breakerTone' },
          },
        ],
      },
    ],
  }

  const modeOptions = [
    { value: 'all', label: t(locale, 'modeShortAll') },
    { value: 'turns-only', label: t(locale, 'modeShortTurns') },
    { value: 'goals-only', label: t(locale, 'modeShortGoals') },
  ]

  const quickControlChildren: Array<Record<string, unknown>> = [
    {
      type: 'toggle',
      label: t(locale, 'toggleEnabled'),
      bind: 'data.enabled',
      onChange: 'setEnabled',
    },
    {
      type: 'segmented',
      label: t(locale, 'labelResumeScope'),
      bind: 'data.resumeMode',
      options: modeOptions,
      onChange: 'setMode',
    },
  ]

  if (hasSession) {
    quickControlChildren.push(
      { type: 'divider' },
      {
        type: 'toggle',
        label: t(locale, 'toggleThisChat'),
        bind: 'data.chatIncluded',
        onChange: 'setChatIncluded',
      },
      {
        type: 'text',
        text: { $: 'data.chatNote' },
        style: { size: 'caption', color: { $: 'data.chatNoteColor' }, maxLines: 2 },
      },
    )
  }

  const quickControlCard: Record<string, unknown> = {
    type: 'stack',
    style: { card: 'surface', padding: 'M', gap: 'S' },
    children: quickControlChildren,
  }

  const layoutControl = {
    type: 'segmented',
    label: t(locale, 'labelLayout'),
    bind: 'data.panelLayout',
    options: [
      { value: 'tabs', label: t(locale, 'layoutTabs') },
      { value: 'compact', label: t(locale, 'layoutCompact') },
    ],
    onChange: 'setPanelLayout',
  }

  const accentControl = {
    type: 'select',
    label: t(locale, 'labelAccent'),
    bind: 'data.panelAccent',
    options: accentOptions(locale),
    onChange: 'setPanelAccent',
  }

  if (layout === 'compact') {
    return {
      v: 2,
      accent,
      type: 'stack',
      title: t(locale, 'title'),
      style: { gap: 'M' },
      children: [
        heroCard,
        quickControlCard,
        {
          type: 'actions',
          items: [
            { label: t(locale, 'actionScanNow'), action: 'scanNow', icon: 'restart' },
            { label: t(locale, 'actionResetBreakers'), action: 'resetBreakers', icon: 'refresh' },
          ],
        },
        {
          type: 'text',
          text: t(locale, 'sectionHistory'),
          style: { size: 'body', weight: 'semibold' },
        },
        {
          type: 'list',
          items: { $: 'data.historyItems' },
        },
        {
          type: 'collapsible',
          label: t(locale, 'labelDisplaySection'),
          expanded: false,
          children: [
            layoutControl,
            accentControl,
            {
              type: 'toggle',
              label: t(locale, 'toggleGraceful'),
              bind: 'data.includeGracefulRestart',
              onChange: 'setGraceful',
            },
            {
              type: 'toggle',
              label: t(locale, 'toggleSkipAwaiting'),
              bind: 'data.skipAwaitingUserInput',
              onChange: 'setSkipAwaiting',
            },
            {
              type: 'list',
              items: { $: 'data.webUtilityRows' },
            },
          ],
        },
      ],
    }
  }

  const overviewTabChildren: Array<Record<string, unknown>> = [
    quickControlCard,
    {
      type: 'actions',
      items: [
        { label: t(locale, 'actionScanNow'), action: 'scanNow', icon: 'restart' },
        { label: t(locale, 'actionResetBreakers'), action: 'resetBreakers', icon: 'refresh' },
      ],
    },
    {
      type: 'text',
      text: t(locale, 'sectionTracked'),
      style: { size: 'body', weight: 'semibold' },
    },
    {
      type: 'list',
      items: { $: 'data.trackedItems' },
    },
  ]

  const activityTabChildren: Array<Record<string, unknown>> = [
    {
      type: 'stack',
      style: { card: 'surface', padding: 'M', gap: 'S' },
      children: [
        {
          type: 'keyValue',
          items: { $: 'data.policyItems' },
        },
      ],
    },
    {
      type: 'list',
      items: { $: 'data.historyItems' },
    },
    {
      type: 'actions',
      items: [
        { label: t(locale, 'actionScanNow'), action: 'scanNow', icon: 'restart' },
        { label: t(locale, 'actionClearHistory'), action: 'clearHistory', icon: 'clear' },
      ],
    },
  ]

  const customizeTabChildren: Array<Record<string, unknown>> = [
    {
      type: 'stack',
      style: { card: 'surface', padding: 'M', gap: 'S' },
      children: [
        {
          type: 'text',
          text: t(locale, 'labelDisplaySection'),
          style: { size: 'body', weight: 'semibold' },
        },
        layoutControl,
        accentControl,
      ],
    },
    {
      type: 'stack',
      style: { card: 'surface', padding: 'M', gap: 'S' },
      children: [
        {
          type: 'text',
          text: t(locale, 'labelBehaviorSection'),
          style: { size: 'body', weight: 'semibold' },
        },
        {
          type: 'toggle',
          label: t(locale, 'toggleGraceful'),
          bind: 'data.includeGracefulRestart',
          onChange: 'setGraceful',
        },
        {
          type: 'toggle',
          label: t(locale, 'toggleSkipAwaiting'),
          bind: 'data.skipAwaitingUserInput',
          onChange: 'setSkipAwaiting',
        },
        {
          type: 'toggle',
          label: t(locale, 'toggleColdScan'),
          bind: 'data.includeColdScan',
          onChange: 'setColdScan',
        },
      ],
    },
    {
      type: 'collapsible',
      label: t(locale, 'labelTimingSection'),
      expanded: false,
      children: [
        {
          type: 'stepper',
          label: t(locale, 'labelStartupDelay'),
          bind: 'data.startupDelaySeconds',
          min: 0,
          max: 60,
          step: 1,
          onChange: 'setStartupDelay',
        },
        {
          type: 'stepper',
          label: t(locale, 'labelMaxConcurrent'),
          bind: 'data.maxConcurrentResumes',
          min: 1,
          max: 10,
          step: 1,
          onChange: 'setMaxConcurrent',
        },
        {
          type: 'stepper',
          label: t(locale, 'labelMaxGuard'),
          bind: 'data.maxAutoResumesPerSession',
          min: 1,
          max: 10,
          step: 1,
          onChange: 'setMaxGuard',
        },
      ],
    },
    {
      type: 'list',
      items: { $: 'data.webUtilityRows' },
    },
  ]

  return {
    v: 2,
    accent,
    type: 'stack',
    title: t(locale, 'title'),
    style: { gap: 'M' },
    children: [
      heroCard,
      {
        type: 'tabs',
        items: [
          { label: t(locale, 'tabOverview'), children: overviewTabChildren },
          { label: t(locale, 'tabActivity'), children: activityTabChildren },
          { label: t(locale, 'tabCustomize'), children: customizeTabChildren },
        ],
      },
    ],
  }
}

function readBoolArg(event?: DshGoPanelEvent): boolean | undefined {
  const v = event?.value
  if (v === undefined) return undefined
  if (typeof v['value'] === 'boolean') return v['value']
  if (typeof v['checked'] === 'boolean') return v['checked']
  return undefined
}

function readNumberArg(event?: DshGoPanelEvent): number | undefined {
  const raw = event?.value?.['value']
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
}

function viewFingerprint(cfg: ResolvedAutoResumeConfig): string {
  return `${cfg.enabled ? '1' : '0'}:${cfg.panelLayout}:${cfg.panelAccent}`
}

/** Register the native DSH-Go View v2 console strictly inside `ctx.inject(['dshGo'])`. */
export function registerDshGoPanel(ctx: Context, deps: DshGoPanelDeps): void {
  ctx.inject(['dshGo'], (goCtx) => {
    const dshGo = (goCtx as unknown as { dshGo?: DshGoHostService }).dshGo
    if (dshGo === undefined || typeof dshGo.panel !== 'function') return

    const disposer = dshGo.panel(DSHGO_PANEL_ID, {
      view: (scope, caps) => {
        const cfg = deps.engine.getStatus().config
        return buildPanelView(panelLocale(deps, caps, scope), scope, {
          enabled: cfg.enabled,
          panelLayout: cfg.panelLayout,
          panelAccent: cfg.panelAccent,
        })
      },
      data: (scope, emit, caps) => {
        let lastFp = viewFingerprint(deps.engine.getStatus().config)
        const push = (): void => {
          const status = deps.engine.getStatus()
          const locale = panelLocale(deps, caps, scope)
          emit(buildPanelData(status, locale, scope))
          const nextFp = viewFingerprint(status.config)
          if (nextFp !== lastFp) {
            lastFp = nextFp
            try {
              dshGo.refresh?.(DSHGO_PANEL_ID, scope)
            } catch {
              // Ignore refresh race if panel closed.
            }
          }
        }
        push()
        return deps.engine.subscribe(push)
      },
      actions: {
        setEnabled: async (scope, event) => {
          const locale = panelLocale(deps, undefined, scope, event)
          const next = readBoolArg(event) ?? !deps.engine.getStatus().config.enabled
          await deps.updateConfig({ enabled: next })
          return {
            refresh: true,
            patch: buildPanelData(deps.engine.getStatus(), locale, scope),
          }
        },
        setMode: async (scope, event) => {
          const raw = event?.value?.['value']
          if (!isResumeMode(raw)) return {}
          const mode: ResumeMode = raw
          await deps.updateConfig({ resumeMode: mode })
          const locale = panelLocale(deps, undefined, scope, event)
          return {
            patch: buildPanelData(deps.engine.getStatus(), locale, scope),
          }
        },
        setGraceful: async (scope, event) => {
          const next = readBoolArg(event) ?? !deps.engine.getStatus().config.includeGracefulRestart
          await deps.updateConfig({ includeGracefulRestart: next })
          return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope) }
        },
        setSkipAwaiting: async (scope, event) => {
          const next = readBoolArg(event) ?? !deps.engine.getStatus().config.skipAwaitingUserInput
          await deps.updateConfig({ skipAwaitingUserInput: next })
          return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope) }
        },
        setColdScan: async (scope, event) => {
          const next = readBoolArg(event) ?? !deps.engine.getStatus().config.includeColdScan
          await deps.updateConfig({ includeColdScan: next })
          return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope) }
        },
        setStartupDelay: async (scope, event) => {
          const n = readNumberArg(event)
          if (n === undefined) return {}
          await deps.updateConfig({ startupDelaySeconds: Math.min(60, Math.max(0, Math.round(n))) })
          return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope) }
        },
        setMaxConcurrent: async (scope, event) => {
          const n = readNumberArg(event)
          if (n === undefined) return {}
          await deps.updateConfig({ maxConcurrentResumes: Math.min(10, Math.max(1, Math.round(n))) })
          return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope) }
        },
        setMaxGuard: async (scope, event) => {
          const n = readNumberArg(event)
          if (n === undefined) return {}
          await deps.updateConfig({ maxAutoResumesPerSession: Math.min(10, Math.max(1, Math.round(n))) })
          return { patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope) }
        },
        setPanelLayout: async (scope, event) => {
          const raw = event?.value?.['value']
          if (!isPanelLayout(raw)) return {}
          await deps.updateConfig({ panelLayout: raw })
          return {
            refresh: true,
            patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope),
          }
        },
        setPanelAccent: async (scope, event) => {
          const raw = event?.value?.['value']
          if (!isPanelAccent(raw)) return {}
          await deps.updateConfig({ panelAccent: raw })
          return {
            refresh: true,
            patch: buildPanelData(deps.engine.getStatus(), panelLocale(deps, undefined, scope, event), scope),
          }
        },
        scanNow: async (scope, event) => {
          const locale = panelLocale(deps, undefined, scope, event)
          const summary = await deps.engine.scanAndResume('manual')
          return {
            patch: buildPanelData(deps.engine.getStatus(), locale, scope),
            toast: t(locale, 'toastScanned', {
              resumed: summary.resumed,
              skipped: summary.skipped + summary.circuitBroken,
            }),
          }
        },
        resetBreakers: async (scope, event) => {
          const locale = panelLocale(deps, undefined, scope, event)
          const count = await deps.engine.resetCircuitBreakers()
          return {
            patch: buildPanelData(deps.engine.getStatus(), locale, scope),
            toast: t(locale, 'toastBreakersReset', { count }),
          }
        },
        clearHistory: async (scope, event) => {
          const locale = panelLocale(deps, undefined, scope, event)
          await deps.engine.clearHistory()
          return {
            patch: buildPanelData(deps.engine.getStatus(), locale, scope),
            toast: t(locale, 'toastHistoryCleared'),
          }
        },
        setChatIncluded: async (scope, event) => {
          const sid = scope?.sessionId
          if (sid === undefined || sid.length === 0) return {}
          const locale = panelLocale(deps, undefined, scope, event)
          const include = readBoolArg(event) ?? deps.engine.getStatus().pausedSessions.includes(sid)
          await deps.engine.setSessionPaused(sid, !include)
          return {
            patch: buildPanelData(deps.engine.getStatus(), locale, scope),
          }
        },
        openWeb: (scope, event) => ({
          open: 'web',
          toast: t(panelLocale(deps, undefined, scope, event), 'toastOpenWeb'),
        }),
      },
    })

    if (typeof disposer === 'function') {
      goCtx.effect(() => disposer, 'dsh-auto-resume:dshgo-panel')
    }
  })
}
