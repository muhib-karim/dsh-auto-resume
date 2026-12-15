/**
 * Slash-command surface (`/auto-resume`, with collision-safe fallback `/ar`).
 *
 * Works across EVERY profile that mounts `commands` (DSH Web, Desktop, CLI,
 * Headless, and DSH-Go) with zero browser or UI dependencies.
 *
 * @module dsh-auto-resume/commands
 */

import type { Context } from '@deepseek-ai/cordis'
import { LOG_PREFIX } from './brand.ts'
import type { ResolvedAutoResumeConfig } from './config.ts'
import { pickLocale, t, type HostLocale } from './i18n.ts'
import { classifyCommandInput } from './native.ts'
import type { AutoResumeEngine } from './recovery.ts'
import type { RecoveryHistoryEntry } from './store.ts'

/** Structurally compatible with `@deepseek-ai/dsh-commands` CommandResult without bundling its types. */
export type AutoResumeCommandResult =
  | { readonly kind: 'success'; readonly text: string }
  | { readonly kind: 'error'; readonly text: string }

export interface CommandRegistrationDeps {
  engine: AutoResumeEngine
  updateConfig: (patch: Partial<ResolvedAutoResumeConfig>) => Promise<void>
  getLocale: () => HostLocale
}

interface CommandInvocationLike {
  rawInput?: string
  input?: string
  agent?: { id?: string }
  session?: { id?: string }
  sessionId?: string
}

interface CommandServiceLike {
  register: (definition: {
    definitionId: string
    name: string
    description: string
    input?: { hint?: string; attachments?: boolean }
    handler: (invocation: CommandInvocationLike) => Promise<AutoResumeCommandResult> | AutoResumeCommandResult
  }) => (() => void) | void
}

function formatOutcome(locale: HostLocale, outcome: RecoveryHistoryEntry['outcome']): string {
  switch (outcome) {
    case 'resumed-turn': return t(locale, 'outcomeResumedTurn')
    case 'rearmed-goal': return t(locale, 'outcomeRearmedGoal')
    case 'woke-inbox': return t(locale, 'outcomeWokeInbox')
    case 'skipped-archived': return t(locale, 'outcomeSkippedArchived')
    case 'skipped-paused': return t(locale, 'outcomeSkippedPaused')
    case 'skipped-awaiting-input': return t(locale, 'outcomeSkippedAwaiting')
    case 'skipped-stale': return t(locale, 'outcomeSkippedStale')
    case 'skipped-mode': return t(locale, 'outcomeSkippedMode')
    case 'skipped-busy': return t(locale, 'outcomeSkippedBusy')
    case 'skipped-no-work': return t(locale, 'outcomeSkippedNoWork')
    case 'circuit-broken': return t(locale, 'outcomeCircuitBroken')
    case 'failed': return t(locale, 'outcomeFailed')
  }
}

function formatMode(locale: HostLocale, mode: ResolvedAutoResumeConfig['resumeMode']): string {
  switch (mode) {
    case 'all': return t(locale, 'modeAll')
    case 'turns-only': return t(locale, 'modeTurnsOnly')
    case 'goals-only': return t(locale, 'modeGoalsOnly')
  }
}

function formatRelative(ts: number, now: number): string {
  const sec = Math.max(0, Math.floor((now - ts) / 1000))
  if (sec < 60) return `${sec}s ago`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  return `${Math.floor(hr / 24)}d ago`
}

function sessionIdFrom(arg: CommandInvocationLike | undefined): string | undefined {
  return arg?.agent?.id ?? arg?.session?.id ?? arg?.sessionId
}

/** Pure command executor (tested directly in Vitest without Cordis). */
export async function executeAutoResumeCommand(
  rawInput: string,
  deps: CommandRegistrationDeps,
  callCtx?: CommandInvocationLike,
): Promise<AutoResumeCommandResult> {
  const status = deps.engine.getStatus()
  const locale = pickLocale(status.config.locale, deps.getLocale())
  const tokens = rawInput.trim().split(/\s+/).filter((s) => s.length > 0)
  const classified = classifyCommandInput(rawInput)
  const sub = classified.canonical

  if (sub === 'help' || sub === '-h' || sub === '--help') {
    const lines = locale === 'zh'
      ? [
          `${t(locale, 'cmdHelpTitle')}`,
          '• /auto-resume [status]         查看当前状态、运行中对话与上次恢复结果',
          '• /auto-resume on | off         开启或暂停引擎重启后自动续跑',
          '• /auto-resume subagents on|off 开启或关闭子代理与团队成员自动续跑',
          '• /auto-resume now              立即扫描并恢复被打断的对话或活跃目标',
          '• /auto-resume resume <id>      手动尝试恢复指定会话 ID',
          '• /auto-resume pause            将当前对话排除在自动续跑之外',
          '• /auto-resume allow            恢复当前对话的自动续跑资格',
          '• /auto-resume reset            重置所有防循环熔断状态',
          '• /auto-resume history          查看最近自动续跑记录',
          '• /auto-resume clear-history    清空历史恢复记录',
        ]
      : [
          `${t(locale, 'cmdHelpTitle')}`,
          '• /auto-resume [status]         Show status, tracked runs, and last boot summary',
          '• /auto-resume on | off         Enable or pause automatic recovery after restarts',
          '• /auto-resume subagents on|off Enable or disable subagent & teammate auto-resume',
          '• /auto-resume now              Scan and resume interrupted chats / active goals now',
          '• /auto-resume resume <id>      Manually inspect and resume a single session ID',
          '• /auto-resume pause            Exclude the current conversation from auto-resume',
          '• /auto-resume allow            Re-include the current conversation in auto-resume',
          '• /auto-resume reset            Clear consecutive-restart circuit breakers',
          '• /auto-resume history          Show recent auto-resume activity',
          '• /auto-resume clear-history    Clear recorded recovery history',
        ]
    return { kind: 'success', text: lines.join('\n') }
  }

  if (sub === 'on' || sub === 'enable') {
    await deps.updateConfig({ enabled: true })
    return { kind: 'success', text: t(locale, 'cmdEnabled') }
  }

  if (sub === 'off' || sub === 'disable') {
    await deps.updateConfig({ enabled: false })
    return { kind: 'success', text: t(locale, 'cmdDisabled') }
  }

  if (sub === 'subagents' || sub === 'teammates') {
    const flag = (tokens[1] ?? '').toLowerCase()
    if (flag === 'on' || flag === 'enable' || flag === 'true') {
      await deps.updateConfig({ resumeSubagents: true })
      return {
        kind: 'success',
        text: locale === 'zh'
          ? '已开启子代理与团队成员自动续跑。'
          : 'Subagent & teammate auto-resume is now ON.',
      }
    }
    if (flag === 'off' || flag === 'disable' || flag === 'false') {
      await deps.updateConfig({ resumeSubagents: false })
      return {
        kind: 'success',
        text: locale === 'zh'
          ? '已关闭子代理与团队成员自动续跑。'
          : 'Subagent & teammate auto-resume is now OFF.',
      }
    }
    return {
      kind: 'success',
      text: locale === 'zh'
        ? `子代理自动续跑: ${status.config.resumeSubagents ? '开启' : '关闭'}（最大深度 ${status.config.maxSubagentDepth}）`
        : `Subagents: ${status.config.resumeSubagents ? 'on' : 'off'} (max depth ${status.config.maxSubagentDepth})`,
    }
  }

  if (sub === 'now' || sub === 'scan' || sub === 'run') {
    const summary = await deps.engine.scanAndResume('manual')
    if (summary.resumed === 0 && summary.skipped === 0 && summary.failed === 0 && summary.circuitBroken === 0) {
      return { kind: 'success', text: t(locale, 'cmdScanEmpty') }
    }
    const ms = Math.max(0, (summary.completedAt ?? Date.now()) - summary.startedAt)
    return {
      kind: 'success',
      text: t(locale, 'cmdScanDone', {
        ms,
        resumed: summary.resumed,
        skipped: summary.skipped + summary.circuitBroken,
        failed: summary.failed,
        scanned: summary.scanned,
      }),
    }
  }

  if (sub === 'resume') {
    const sid = tokens[1]
    if (sid === undefined || sid.length === 0) {
      return { kind: 'error', text: t(locale, 'cmdResumeMissing') }
    }
    const outcome = await deps.engine.resumeSession(sid)
    return {
      kind: outcome === 'failed' ? 'error' : 'success',
      text: t(locale, 'cmdResumeOutcome', { sessionId: sid, outcome: formatOutcome(locale, outcome) }),
    }
  }

  if (sub === 'clear-history' || sub === 'clear') {
    await deps.engine.clearHistory()
    return { kind: 'success', text: t(locale, 'cmdHistoryCleared') }
  }

  if (sub === 'pause' || sub === 'exclude') {
    const sid = tokens[1] ?? sessionIdFrom(callCtx)
    if (sid === undefined || sid.length === 0) {
      return { kind: 'error', text: t(locale, 'cmdNoSession') }
    }
    await deps.engine.setSessionPaused(sid, true)
    return { kind: 'success', text: t(locale, 'cmdSessionPaused', { sessionId: sid }) }
  }

  if (sub === 'allow' || sub === 'include' || sub === 'unpause') {
    const sid = tokens[1] ?? sessionIdFrom(callCtx)
    if (sid === undefined || sid.length === 0) {
      return { kind: 'error', text: t(locale, 'cmdNoSession') }
    }
    await deps.engine.setSessionPaused(sid, false)
    return { kind: 'success', text: t(locale, 'cmdSessionAllowed', { sessionId: sid }) }
  }

  if (sub === 'reset' || sub === 'unblock') {
    const sid = tokens[1]
    const count = await deps.engine.resetCircuitBreakers(sid)
    return { kind: 'success', text: t(locale, 'cmdBreakersReset', { count }) }
  }

  if (sub === 'history' || sub === 'log') {
    if (status.history.length === 0) {
      return { kind: 'success', text: t(locale, 'cmdNoHistory') }
    }
    const now = Date.now()
    const lines = status.history.slice(0, 12).map((entry) => {
      const name = entry.title ?? entry.sessionId
      const outcome = formatOutcome(locale, entry.outcome)
      const detail = entry.detail !== undefined ? ` — ${entry.detail}` : ''
      return `• [${formatRelative(entry.at, now)}] ${name}: ${outcome}${detail}`
    })
    return { kind: 'success', text: lines.join('\n') }
  }

  if (sub === 'status') {
    const c = status.config
    const stateLabel = c.enabled ? t(locale, 'statusOn') : t(locale, 'statusOff')
    const modeLabel = formatMode(locale, c.resumeMode)
    const lines: string[] = [
      `${t(locale, 'title')} — ${stateLabel} (${modeLabel})`,
      locale === 'zh'
        ? `追踪运行中: ${status.trackedSessions.length} · 已排除: ${status.pausedSessions.length} · 熔断: ${status.circuitBrokenSessions.length}`
        : `Tracked running: ${status.trackedSessions.length} · Excluded: ${status.pausedSessions.length} · Circuit-broken: ${status.circuitBrokenSessions.length}`,
      locale === 'zh'
        ? `策略: 启动延迟 ${c.startupDelaySeconds}s · 最大并发 ${c.maxConcurrentResumes} · 时效 ${c.maxAgeMinutes}m · 防循环上限 ${c.maxAutoResumesPerSession}/${c.cooldownWindowMinutes}m · 子代理 ${c.resumeSubagents ? `开启(深度≤${c.maxSubagentDepth})` : '关闭'}`
        : `Policy: boot delay ${c.startupDelaySeconds}s · max concurrent ${c.maxConcurrentResumes} · max age ${c.maxAgeMinutes}m · breaker ${c.maxAutoResumesPerSession}/${c.cooldownWindowMinutes}m · Subagents: ${c.resumeSubagents ? `on (depth ≤${c.maxSubagentDepth})` : 'off'}`,
    ]
    if (status.lastBoot !== undefined) {
      const b = status.lastBoot
      lines.push(
        locale === 'zh'
          ? `最近扫描 (${b.trigger}): 恢复 ${b.resumed} · 跳过 ${b.skipped} · 熔断 ${b.circuitBroken} · 失败 ${b.failed}`
          : `Last scan (${b.trigger}): resumed ${b.resumed} · skipped ${b.skipped} · broken ${b.circuitBroken} · failed ${b.failed}`,
      )
    }
    const currentSid = sessionIdFrom(callCtx)
    if (currentSid !== undefined) {
      const paused = status.pausedSessions.includes(currentSid)
      lines.push(
        locale === 'zh'
          ? `当前对话: ${paused ? '已排除（/auto-resume allow 恢复）' : '已受保护（/auto-resume pause 排除）'}`
          : `Current chat: ${paused ? 'excluded (/auto-resume allow to re-enable)' : 'protected (/auto-resume pause to exclude)'}`,
      )
    }
    return { kind: 'success', text: lines.join('\n') }
  }

  return { kind: 'error', text: t(locale, 'cmdUnknown', { sub }) }
}

/** Register `/auto-resume` (falling back to `/ar` on name collision) inside `ctx.inject(['commands'])`. */
export function registerAutoResumeCommands(ctx: Context, deps: CommandRegistrationDeps): void {
  ctx.inject(['commands'], (cmdCtx) => {
    const commands = (cmdCtx as unknown as { commands?: CommandServiceLike }).commands
    if (commands === undefined || typeof commands.register !== 'function') return

    const candidates = ['auto-resume', 'ar']
    for (const cmdName of candidates) {
      try {
        const disposer = commands.register({
          definitionId: `dsh-auto-resume:${cmdName}`,
          name: cmdName,
          description: 'Manage automatic recovery of interrupted chats & active goals after restarts',
          input: {
            hint: '[status|on|off|now|pause|allow|reset|history|help]',
          },
          handler: (invocation) => executeAutoResumeCommand(invocation.rawInput ?? invocation.input ?? '', deps, invocation),
        })
        if (typeof disposer === 'function') {
          cmdCtx.effect(() => disposer, `dsh-auto-resume:cmd:${cmdName}`)
        }
        return
      } catch (error) {
        ctx.logger.warn(`${LOG_PREFIX} could not register /${cmdName}: ${String(error)}`)
      }
    }
  })
}
