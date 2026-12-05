/**
 * Web & Desktop Settings Console rendered inside `plugins.bundle.config`.
 * @module dsh-auto-resume/client/AutoResumeConfigPage
 */

import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { DEFAULT_CONTINUE_PROMPT, DEFAULT_SUBAGENT_CONTINUE_PROMPT } from '../brand.ts'
import type { ResumeMode } from '../config.ts'
import type { RecoveryOutcome } from '../store.ts'
import type { AutoResumeWebStatus } from '../web-routes.ts'
import { readStatus, sendControl } from './host.ts'
import type { AutoResumeLocaleKey } from './locales.ts'
import { installStyles } from './styles.ts'

export type AutoResumeConfigPageProps =
  PropsRuntime<'plugins.bundle.config'>
  & PropsLocale<'autoResume'>

function BrandIcon(): ReactNode {
  return (
    <svg className="dar-icon" viewBox="0 0 256 256" aria-hidden="true">
      <defs>
        <linearGradient id="dar-bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0F172A" />
          <stop offset="52%" stopColor="#134E4A" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id="dar-arc" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A7F3D0" />
          <stop offset="55%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>
      <rect width="256" height="256" fill="url(#dar-bg)" />
      <path
        d="M 192 128 A 64 64 0 1 1 174 83"
        fill="none"
        stroke="url(#dar-arc)"
        strokeWidth="18"
        strokeLinecap="round"
      />
      <polygon points="184,54 196,98 152,92" fill="#A7F3D0" />
      <polygon points="110,96 164,128 110,160" fill="#FFFFFF" />
    </svg>
  )
}

function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onToggle,
}: {
  label: string
  hint: string
  checked: boolean
  disabled: boolean
  onToggle: (next: boolean) => void
}): ReactNode {
  return (
    <div className="dar-row">
      <div className="dar-row-text">
        <span className="dar-row-label">{label}</span>
        <span className="dar-row-hint">{hint}</span>
      </div>
      <button
        type="button"
        role="switch"
        className="dar-switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onToggle(!checked)}
      >
        <span className="dar-switch-thumb" />
      </button>
    </div>
  )
}

function outcomeBadge(outcome: RecoveryOutcome): { key: AutoResumeLocaleKey; cls: string } {
  switch (outcome) {
    case 'resumed-turn': return { key: 'outcomeResumedTurn', cls: 'dar-pill-good' }
    case 'rearmed-goal': return { key: 'outcomeRearmedGoal', cls: 'dar-pill-good' }
    case 'woke-inbox': return { key: 'outcomeWokeInbox', cls: 'dar-pill-good' }
    case 'circuit-broken': return { key: 'outcomeCircuitBroken', cls: 'dar-pill-warn' }
    case 'failed': return { key: 'outcomeFailed', cls: 'dar-pill-bad' }
    case 'skipped-awaiting-input': return { key: 'outcomeSkippedAwaiting', cls: 'dar-pill-info' }
    case 'skipped-busy': return { key: 'outcomeSkippedBusy', cls: 'dar-pill-info' }
    case 'skipped-archived': return { key: 'outcomeSkippedArchived', cls: 'dar-pill-muted' }
    case 'skipped-paused': return { key: 'outcomeSkippedPaused', cls: 'dar-pill-muted' }
    case 'skipped-stale': return { key: 'outcomeSkippedStale', cls: 'dar-pill-muted' }
    case 'skipped-mode': return { key: 'outcomeSkippedMode', cls: 'dar-pill-muted' }
    case 'skipped-no-work': return { key: 'outcomeSkippedNoWork', cls: 'dar-pill-muted' }
  }
}

function relativeTime(ts: number, now: number): string {
  const sec = Math.max(0, Math.floor((now - ts) / 1000))
  if (sec < 60) return `${sec}s ago`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  return `${Math.floor(hr / 24)}d ago`
}

export function AutoResumeConfigPage({ t }: AutoResumeConfigPageProps): ReactNode {
  const [status, setStatus] = useState<AutoResumeWebStatus | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [toast, setToast] = useState<string | undefined>(undefined)

  // Local draft fields for numeric inputs & prompt textarea so typing feels snappy.
  const [delayDraft, setDelayDraft] = useState('4')
  const [staggerDraft, setStaggerDraft] = useState('1500')
  const [concurrentDraft, setConcurrentDraft] = useState('3')
  const [maxAgeDraft, setMaxAgeDraft] = useState('60')
  const [maxAttemptsDraft, setMaxAttemptsDraft] = useState('2')
  const [cooldownDraft, setCooldownDraft] = useState('15')
  const [depthDraft, setDepthDraft] = useState('3')
  const [promptDraft, setPromptDraft] = useState(DEFAULT_CONTINUE_PROMPT)
  const [subagentPromptDraft, setSubagentPromptDraft] = useState(DEFAULT_SUBAGENT_CONTINUE_PROMPT)

  const syncDrafts = useCallback((doc: AutoResumeWebStatus) => {
    setDelayDraft(String(doc.config.startupDelaySeconds))
    setStaggerDraft(String(doc.config.staggerMs))
    setConcurrentDraft(String(doc.config.maxConcurrentResumes))
    setMaxAgeDraft(String(doc.config.maxAgeMinutes))
    setMaxAttemptsDraft(String(doc.config.maxAutoResumesPerSession))
    setCooldownDraft(String(doc.config.cooldownWindowMinutes))
    setDepthDraft(String(doc.config.maxSubagentDepth))
    setPromptDraft(doc.config.continuePrompt)
    setSubagentPromptDraft(doc.config.subagentContinuePrompt)
  }, [])

  const load = useCallback(async (hydrateDrafts: boolean) => {
    try {
      const next = await readStatus()
      setStatus(next)
      setError(undefined)
      if (hydrateDrafts) syncDrafts(next)
    } catch {
      setError(t('errorLoad'))
    }
  }, [syncDrafts, t])

  useEffect(() => {
    installStyles()
    void load(true)
    const timer = window.setInterval(() => {
      void load(false)
    }, 8_000)
    return () => window.clearInterval(timer)
  }, [load])

  const patchConfig = useCallback(async (patch: Record<string, unknown>, showSaved = false) => {
    if (status === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      const res = await sendControl(status.controlKey, { action: 'update-config', patch })
      if (res.status !== undefined) {
        setStatus(res.status)
        syncDrafts(res.status)
      }
      if (showSaved) setToast(t('savedToast'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [status, syncDrafts, t])

  const handleScanNow = useCallback(async () => {
    if (status === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      const res = await sendControl(status.controlKey, { action: 'scan-now' })
      if (res.status !== undefined) setStatus(res.status)
      if (res.summary !== undefined) {
        setToast(
          t('scanToast')
            .replace('{resumed}', String(res.summary.resumed))
            .replace('{skipped}', String(res.summary.skipped + res.summary.circuitBroken))
            .replace('{failed}', String(res.summary.failed)),
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [status, t])

  const handleResetBreakers = useCallback(async (sessionId?: string) => {
    if (status === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      const res = await sendControl(status.controlKey, {
        action: 'reset-breakers',
        ...(sessionId !== undefined ? { sessionId } : {}),
      })
      if (res.status !== undefined) setStatus(res.status)
      setToast(t('resetToast').replace('{count}', String(res.cleared ?? 0)))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [status, t])

  const handleSetSessionPaused = useCallback(async (sessionId: string, paused: boolean) => {
    if (status === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      const res = await sendControl(status.controlKey, {
        action: 'set-session-paused',
        sessionId,
        paused,
      })
      if (res.status !== undefined) setStatus(res.status)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [status])

  const handleClearHistory = useCallback(async () => {
    if (status === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      const res = await sendControl(status.controlKey, { action: 'clear-history' })
      if (res.status !== undefined) setStatus(res.status)
      setToast(t('clearedToast'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [status, t])

  const handleSaveNumbersAndPrompt = useCallback(async () => {
    await patchConfig(
      {
        startupDelaySeconds: Number(delayDraft),
        staggerMs: Number(staggerDraft),
        maxConcurrentResumes: Number(concurrentDraft),
        maxAgeMinutes: Number(maxAgeDraft),
        maxAutoResumesPerSession: Number(maxAttemptsDraft),
        cooldownWindowMinutes: Number(cooldownDraft),
        maxSubagentDepth: Number(depthDraft),
        continuePrompt: promptDraft,
        subagentContinuePrompt: subagentPromptDraft,
      },
      true,
    )
  }, [
    cooldownDraft,
    depthDraft,
    concurrentDraft,
    delayDraft,
    maxAgeDraft,
    maxAttemptsDraft,
    patchConfig,
    promptDraft,
    subagentPromptDraft,
    staggerDraft,
  ])

  if (status === undefined) {
    return (
      <div className="dar-root">
        <div className="dar-card">
          {error !== undefined ? <div className="dar-error">{error}</div> : <div className="dar-muted">{t('loading')}</div>}
        </div>
      </div>
    )
  }

  const c = status.config
  const badgeClass = status.scanning
    ? 'dar-pill-info'
    : c.enabled
      ? 'dar-pill-good'
      : 'dar-pill-muted'
  const badgeText = status.scanning
    ? t('badgeScanning')
    : c.enabled
      ? t('badgeActive')
      : t('badgePaused')

  return (
    <div className="dar-root">
      <div className="dar-card">
        <div className="dar-header">
          <div className="dar-brand">
            <BrandIcon />
            <div className="dar-title-wrap">
              <div className="dar-title-row">
                <span className="dar-title">{t('title')}</span>
                <span className={`dar-pill ${badgeClass}`}>{badgeText}</span>
                <span className="dar-version">v{status.version}</span>
              </div>
              <span className="dar-subtitle">{t('subtitle')}</span>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            className="dar-switch"
            aria-checked={c.enabled}
            aria-label={t('fieldEnabled')}
            disabled={busy}
            onClick={() => void patchConfig({ enabled: !c.enabled })}
          >
            <span className="dar-switch-thumb" />
          </button>
        </div>

        <div className="dar-metrics">
          <div className="dar-metric">
            <span className="dar-metric-val">{status.trackedSessions.length}</span>
            <span className="dar-metric-label">{t('metricRunning')}</span>
          </div>
          <div className="dar-metric">
            <span className="dar-metric-val">{status.lastBoot?.resumed ?? 0}</span>
            <span className="dar-metric-label">{t('metricResumed')}</span>
          </div>
          <div className="dar-metric">
            <span className="dar-metric-val">{status.pausedSessions.length}</span>
            <span className="dar-metric-label">{t('metricExcluded')}</span>
          </div>
          <div className="dar-metric">
            <span className="dar-metric-val">{status.circuitBrokenSessions.length}</span>
            <span className="dar-metric-label">{t('metricBroken')}</span>
          </div>
        </div>

        <div className="dar-actions">
          <button type="button" className="dar-btn dar-btn-primary" disabled={busy} onClick={() => void handleScanNow()}>
            {t('btnScanNow')}
          </button>
          <button
            type="button"
            className="dar-btn"
            disabled={busy || status.circuitBrokenSessions.length === 0}
            onClick={() => void handleResetBreakers()}
          >
            {t('btnResetBreakers')}
          </button>
          <button type="button" className="dar-btn" disabled={busy} onClick={() => void load(true)}>
            {t('btnRefresh')}
          </button>
        </div>

        {toast !== undefined && <div className="dar-toast">{toast}</div>}
        {error !== undefined && <div className="dar-error">{error}</div>}
      </div>

      <div className="dar-card">
        <div className="dar-section-title">{t('secBehavior')}</div>
        <div className="dar-row">
          <div className="dar-row-text">
            <span className="dar-row-label">{t('fieldMode')}</span>
            <span className="dar-row-hint">{t('hintMode')}</span>
          </div>
          <select
            className="dar-select"
            value={c.resumeMode}
            disabled={busy}
            onChange={(e) => void patchConfig({ resumeMode: e.target.value as ResumeMode })}
          >
            <option value="all">{t('modeAll')}</option>
            <option value="turns-only">{t('modeTurnsOnly')}</option>
            <option value="goals-only">{t('modeGoalsOnly')}</option>
          </select>
        </div>

        <SwitchRow
          label={t('fieldGraceful')}
          hint={t('hintGraceful')}
          checked={c.includeGracefulRestart}
          disabled={busy}
          onToggle={(next) => void patchConfig({ includeGracefulRestart: next })}
        />
        <SwitchRow
          label={t('fieldColdScan')}
          hint={t('hintColdScan')}
          checked={c.includeColdScan}
          disabled={busy}
          onToggle={(next) => void patchConfig({ includeColdScan: next })}
        />
        <SwitchRow
          label={t('fieldSkipAwaiting')}
          hint={t('hintSkipAwaiting')}
          checked={c.skipAwaitingUserInput}
          disabled={busy}
          onToggle={(next) => void patchConfig({ skipAwaitingUserInput: next })}
        />
        <SwitchRow
          label={t('fieldResumeSubagents')}
          hint={t('hintResumeSubagents')}
          checked={c.resumeSubagents}
          disabled={busy}
          onToggle={(next) => void patchConfig({ resumeSubagents: next })}
        />
      </div>

      <div className="dar-card">
        <div className="dar-section-title">{t('secGuards')}</div>
        <div className="dar-grid">
          <div className="dar-field">
            <label htmlFor="dar-delay">{t('fieldDelay')}</label>
            <input id="dar-delay" className="dar-input" type="number" min={0} max={120} value={delayDraft} onChange={(e) => setDelayDraft(e.target.value)} />
          </div>
          <div className="dar-field">
            <label htmlFor="dar-stagger">{t('fieldStagger')}</label>
            <input id="dar-stagger" className="dar-input" type="number" min={0} max={30000} step={100} value={staggerDraft} onChange={(e) => setStaggerDraft(e.target.value)} />
          </div>
          <div className="dar-field">
            <label htmlFor="dar-concurrent">{t('fieldConcurrent')}</label>
            <input id="dar-concurrent" className="dar-input" type="number" min={1} max={10} value={concurrentDraft} onChange={(e) => setConcurrentDraft(e.target.value)} />
          </div>
          <div className="dar-field">
            <label htmlFor="dar-maxage">{t('fieldMaxAge')}</label>
            <input id="dar-maxage" className="dar-input" type="number" min={1} max={1440} value={maxAgeDraft} onChange={(e) => setMaxAgeDraft(e.target.value)} />
          </div>
          <div className="dar-field">
            <label htmlFor="dar-attempts">{t('fieldMaxAttempts')}</label>
            <input id="dar-attempts" className="dar-input" type="number" min={1} max={10} value={maxAttemptsDraft} onChange={(e) => setMaxAttemptsDraft(e.target.value)} />
          </div>
          <div className="dar-field">
            <label htmlFor="dar-cooldown">{t('fieldCooldown')}</label>
            <input id="dar-cooldown" className="dar-input" type="number" min={1} max={120} value={cooldownDraft} onChange={(e) => setCooldownDraft(e.target.value)} />
          </div>
          <div className="dar-field">
            <label htmlFor="dar-depth">{t('fieldMaxSubagentDepth')}</label>
            <input id="dar-depth" className="dar-input" type="number" min={1} max={10} value={depthDraft} onChange={(e) => setDepthDraft(e.target.value)} />
          </div>
        </div>

        <div className="dar-section-title">{t('secPrompt')}</div>
        <span className="dar-row-hint">{t('hintPrompt')}</span>
        <textarea
          className="dar-textarea"
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
        />
        <div className="dar-section-title">{t('secSubagentPrompt')}</div>
        <span className="dar-row-hint">{t('hintSubagentPrompt')}</span>
        <textarea
          className="dar-textarea"
          value={subagentPromptDraft}
          onChange={(e) => setSubagentPromptDraft(e.target.value)}
        />
        <div className="dar-actions">
          <button type="button" className="dar-btn dar-btn-primary" disabled={busy} onClick={() => void handleSaveNumbersAndPrompt()}>
            {t('btnSave')}
          </button>
          <button
            type="button"
            className="dar-btn"
            disabled={busy}
            onClick={() => {
              setPromptDraft(DEFAULT_CONTINUE_PROMPT)
              setSubagentPromptDraft(DEFAULT_SUBAGENT_CONTINUE_PROMPT)
              void patchConfig({ continuePrompt: DEFAULT_CONTINUE_PROMPT, subagentContinuePrompt: DEFAULT_SUBAGENT_CONTINUE_PROMPT }, true)
            }}
          >
            {t('btnResetPrompt')}
          </button>
        </div>
      </div>

      {status.trackedSessions.length > 0 && (
        <div className="dar-card">
          <div className="dar-section-title">{t('secRunning')}</div>
          <div className="dar-list">
            {status.trackedSessions.slice(0, 10).map((rec) => {
              const isPaused = status.pausedSessions.includes(rec.sessionId)
              return (
                <div key={`run-${rec.sessionId}`} className="dar-item">
                  <div className="dar-item-main">
                    <span className="dar-item-title">{rec.title ?? rec.sessionId}</span>
                    <span className="dar-item-sub">{relativeTime(rec.updatedAt, status.now)}</span>
                  </div>
                  <span className={`dar-pill ${rec.hadArmedGoal ? 'dar-pill-good' : 'dar-pill-info'}`}>
                    {rec.isSubagent ? t('tagSubagent') : rec.hadArmedGoal ? t('tagGoal') : t('tagRunning')}
                  </span>
                  <button
                    type="button"
                    className="dar-btn dar-btn-sm"
                    disabled={busy}
                    onClick={() => void handleSetSessionPaused(rec.sessionId, !isPaused)}
                  >
                    {isPaused ? t('btnAllow') : t('btnExclude')}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {(status.pausedSessions.length > 0 || status.circuitBrokenSessions.length > 0) && (
        <div className="dar-card">
          <div className="dar-section-title">{t('secExcluded')}</div>
          <div className="dar-list">
            {status.circuitBrokenSessions.map((b) => (
              <div key={`brk-${b.sessionId}`} className="dar-item">
                <div className="dar-item-main">
                  <span className="dar-item-title">{b.sessionId}</span>
                  <span className="dar-item-sub">{b.reason ?? `${b.attempts} attempts`}</span>
                </div>
                <span className="dar-pill dar-pill-warn">{t('outcomeCircuitBroken')}</span>
                <button
                  type="button"
                  className="dar-btn dar-btn-sm"
                  disabled={busy}
                  onClick={() => void handleResetBreakers(b.sessionId)}
                >
                  {t('btnUnblock')}
                </button>
              </div>
            ))}
            {status.pausedSessions.map((sid) => (
              <div key={`psd-${sid}`} className="dar-item">
                <div className="dar-item-main">
                  <span className="dar-item-title">{sid}</span>
                </div>
                <span className="dar-pill dar-pill-muted">{t('badgePaused')}</span>
                <button
                  type="button"
                  className="dar-btn dar-btn-sm"
                  disabled={busy}
                  onClick={() => void handleSetSessionPaused(sid, false)}
                >
                  {t('btnAllow')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="dar-card">
        <div className="dar-header">
          <div className="dar-section-title">{t('secHistory')}</div>
          {status.history.length > 0 && (
            <button type="button" className="dar-btn dar-btn-sm" disabled={busy} onClick={() => void handleClearHistory()}>
              {t('btnClearLog')}
            </button>
          )}
        </div>
        {status.history.length === 0 ? (
          <div className="dar-muted">{t('emptyHistory')}</div>
        ) : (
          <div className="dar-list">
            {status.history.slice(0, 15).map((entry) => {
              const badge = outcomeBadge(entry.outcome)
              return (
                <div key={entry.id} className="dar-item">
                  <div className="dar-item-main">
                    <span className="dar-item-title">{entry.title ?? entry.sessionId}</span>
                    <span className="dar-item-sub">
                      {relativeTime(entry.at, status.now)} · {entry.trigger}
                      {entry.detail !== undefined ? ` · ${entry.detail}` : ''}
                    </span>
                  </div>
                  <span className={`dar-pill ${badge.cls}`}>{t(badge.key)}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
