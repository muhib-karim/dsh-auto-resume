import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CONTROL_KEY_HEADER } from '../src/brand.ts'
import { executeAutoResumeCommand } from '../src/commands.ts'
import { DEFAULT_CONFIG, resolveConfigSnapshot, sanitizeConfigPatch, type ResolvedAutoResumeConfig } from '../src/config.ts'
import { buildPanelData, buildPanelView } from '../src/dshgo-panel.ts'
import { AutoResumeEngine } from '../src/recovery.ts'
import { AutoResumeStore, MAX_HISTORY_ENTRIES } from '../src/store.ts'
import { createWebRouteHandlers } from '../src/web-routes.ts'

const tempDirs: string[] = []

async function makeTempStore(): Promise<AutoResumeStore> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-ar-surf-'))
  tempDirs.push(dir)
  return new AutoResumeStore(join(dir, 'state.json'))
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) await rm(dir, { recursive: true, force: true })
  }
})

function mockReq(method: string, headers: Record<string, string>, body?: unknown): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage & {
    [Symbol.asyncIterator]: () => AsyncGenerator<Buffer>
  }
  req.method = method
  req.headers = headers
  req[Symbol.asyncIterator] = async function* (): AsyncGenerator<Buffer, undefined> {
    if (body !== undefined) {
      yield Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
    }
  }
  return req
}

function mockRes(): { res: ServerResponse; status: () => number; header: (name: string) => string | undefined; json: () => unknown } {
  let code = 200
  let raw = ''
  const headers: Record<string, string> = {}
  const res = {
    get statusCode() { return code },
    set statusCode(v: number) { code = v },
    setHeader(k: string, v: string) { headers[k.toLowerCase()] = v },
    end(chunk?: string) { raw = chunk ?? '' },
  } as unknown as ServerResponse
  return {
    res,
    status: () => code,
    header: (name: string) => headers[name.toLowerCase()],
    json: () => JSON.parse(raw),
  }
}

describe('config & store', () => {
  it('unwraps Cordis volatile refs and clamps sanitized patches', () => {
    const resolved = resolveConfigSnapshot({
      enabled: { get: () => false },
      resumeMode: { get: () => 'goals-only' },
      startupDelaySeconds: { get: () => 999 },
      maxAutoResumesPerSession: { get: () => 0 },
    })
    expect(resolved.enabled).toBe(false)
    expect(resolved.resumeMode).toBe('goals-only')
    expect(resolved.startupDelaySeconds).toBe(120)
    expect(resolved.maxAutoResumesPerSession).toBe(1)

    const patch = sanitizeConfigPatch({
      enabled: true,
      resumeMode: 'invalid',
      startupDelaySeconds: -5,
      maxConcurrentResumes: 99,
      continuePrompt: '   ',
    })
    expect(patch.enabled).toBe(true)
    expect(patch.resumeMode).toBeUndefined()
    expect(patch.startupDelaySeconds).toBe(0)
    expect(patch.maxConcurrentResumes).toBe(10)
    expect(patch.continuePrompt).toBe(DEFAULT_CONFIG.continuePrompt)
  })

  it('recovers cleanly from corrupt state.json and caps history size', async () => {
    const store = await makeTempStore()
    await writeFile(store.filePath, '{not valid json', 'utf8')
    const loaded = await store.load()
    expect(loaded.history).toEqual([])

    await store.mutate((doc) => {
      for (let i = 0; i < MAX_HISTORY_ENTRIES + 15; i++) {
        doc.history.push({
          id: `e-${i}`,
          at: i,
          sessionId: `s-${i}`,
          trigger: 'boot',
          interruption: 'unclosed-turn',
          outcome: 'resumed-turn',
        })
      }
    })
    await store.flush()

    const reloaded = await new AutoResumeStore(store.filePath).load()
    expect(reloaded.history).toHaveLength(MAX_HISTORY_ENTRIES)
  })
})

describe('commands, web routes, and DSH-Go panel', () => {
  async function createHarness() {
    const store = await makeTempStore()
    let config: ResolvedAutoResumeConfig = { ...DEFAULT_CONFIG, startupDelaySeconds: 0, staggerMs: 0 }
    const engine = new AutoResumeEngine(store, {
      getConfig: () => config,
      getLiveAgent: () => undefined,
      listLiveAgents: () => [],
      listPersistedSessions: async () => [],
      loadSessionLog: async () => undefined,
      resolveAgent: async () => { throw new Error('unused') },
      flushSession: async () => {},
      withoutInitiator: async (fn) => fn(),
      isArchived: () => false,
    })
    await engine.initialize()
    const updateConfig = async (patch: Partial<ResolvedAutoResumeConfig>) => {
      config = { ...config, ...patch }
      engine.emitChange()
    }
    return { engine, updateConfig, getConfig: () => config }
  }

  it('handles slash commands across status, on/off, pause/allow, reset, help, and zh locale', async () => {
    const h = await createHarness()
    const deps = { engine: h.engine, updateConfig: h.updateConfig, getLocale: () => 'en' as const }

    const off = await executeAutoResumeCommand('off', deps)
    expect(off.kind).toBe('success')
    expect(h.getConfig().enabled).toBe(false)

    const on = await executeAutoResumeCommand('on', deps)
    expect(on.kind).toBe('success')
    expect(h.getConfig().enabled).toBe(true)

    const noSid = await executeAutoResumeCommand('pause', deps)
    expect(noSid.kind).toBe('error')

    const paused = await executeAutoResumeCommand('pause', deps, { sessionId: 'chat-42' })
    expect(paused.kind).toBe('success')
    expect(h.engine.getStatus().pausedSessions).toContain('chat-42')

    const allowed = await executeAutoResumeCommand('allow', deps, { sessionId: 'chat-42' })
    expect(allowed.kind).toBe('success')
    expect(h.engine.getStatus().pausedSessions).not.toContain('chat-42')

    const zhStatus = await executeAutoResumeCommand('status', { ...deps, getLocale: () => 'zh' })
    expect(zhStatus.kind).toBe('success')
    expect(zhStatus.text).toContain('DSH 自动续跑')

    const jaStatus = await executeAutoResumeCommand('status', { ...deps, getLocale: () => 'ja' })
    expect(jaStatus.kind).toBe('success')
    expect(jaStatus.text).toContain('DSH 自動再開')

    const koStatus = await executeAutoResumeCommand('status', { ...deps, getLocale: () => 'ko' })
    expect(koStatus.kind).toBe('success')
    expect(koStatus.text).toContain('DSH 자동 재개')

    const cleared = await executeAutoResumeCommand('clear-history', deps)
    expect(cleared.kind).toBe('success')

    const unknown = await executeAutoResumeCommand('bogus', deps)
    expect(unknown.kind).toBe('error')
    await h.engine.dispose()
  })

  it('enforces loopback + control key guards on web routes', async () => {
    const h = await createHarness()
    const { controlKey, handleStatus, handleControl } = createWebRouteHandlers({
      engine: h.engine,
      updateConfig: h.updateConfig,
    })

    // Non-loopback host rejected.
    const rEvil = mockRes()
    handleStatus(mockReq('GET', { host: 'evil.example.com' }), rEvil.res)
    expect(rEvil.status()).toBe(403)

    // Loopback GET succeeds, sets nosniff, and returns control key.
    const rOk = mockRes()
    handleStatus(mockReq('GET', { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' }), rOk.res)
    expect(rOk.status()).toBe(200)
    expect(rOk.header('x-content-type-options')).toBe('nosniff')
    expect((rOk.json() as { controlKey: string }).controlKey).toBe(controlKey)

    // Malformed bracketed IPv6 host rejected.
    const rBadIpv6 = mockRes()
    handleStatus(mockReq('GET', { host: '[::1]evil.example.com' }), rBadIpv6.res)
    expect(rBadIpv6.status()).toBe(403)

    // Valid bracketed IPv6 host accepted.
    const rGoodIpv6 = mockRes()
    handleStatus(mockReq('GET', { host: '[::1]:3080' }), rGoodIpv6.res)
    expect(rGoodIpv6.status()).toBe(200)

    // Array JSON payload rejected with 400.
    const rArray = mockRes()
    await handleControl(
      mockReq('POST', { host: '127.0.0.1:3080', [CONTROL_KEY_HEADER]: controlKey }, ['not-an-object']),
      rArray.res,
    )
    expect(rArray.status()).toBe(400)

    // Oversized body rejected with 413.
    const rHuge = mockRes()
    await handleControl(
      mockReq('POST', { host: '127.0.0.1:3080', [CONTROL_KEY_HEADER]: controlKey }, 'x'.repeat(20_000)),
      rHuge.res,
    )
    expect(rHuge.status()).toBe(413)

    // POST without key rejected.
    const rNoKey = mockRes()
    await handleControl(
      mockReq('POST', { host: '127.0.0.1:3080' }, { action: 'update-config', patch: { enabled: false } }),
      rNoKey.res,
    )
    expect(rNoKey.status()).toBe(403)

    // POST with valid key updates config.
    const rPatch = mockRes()
    await handleControl(
      mockReq(
        'POST',
        { host: 'localhost:3080', origin: 'http://localhost:3080', [CONTROL_KEY_HEADER]: controlKey },
        { action: 'update-config', patch: { enabled: false, resumeMode: 'goals-only' } },
      ),
      rPatch.res,
    )
    expect(rPatch.status()).toBe(200)
    expect(h.getConfig().enabled).toBe(false)
    expect(h.getConfig().resumeMode).toBe('goals-only')
    await h.engine.dispose()
  })

  it('produces valid, bounded DSH-Go View v2 structures across all 8 languages and layouts', async () => {
    const h = await createHarness()
    const status = h.engine.getStatus()
    for (const locale of ['en', 'zh', 'ja', 'ko', 'es', 'fr', 'de', 'ru'] as const) {
      for (const panelLayout of ['tabs', 'compact'] as const) {
        const view = buildPanelView(locale, { sessionId: 'chat-1' }, { panelLayout, panelAccent: 'green', enabled: true })
        const data = buildPanelData(status, locale, { sessionId: 'chat-1' })
        expect(view['v']).toBe(2)
        expect(view['type']).toBe('stack')
        expect(view['accent']).toBe('green')
        if (panelLayout === 'tabs' && locale !== 'en') {
          const tabsNode = (view['children'] as Array<Record<string, unknown>>)[1]
          const tabLabels = (tabsNode?.['items'] as Array<{ label: string }>).map((it) => it.label)
          expect(tabLabels[0]).not.toBe('Overview')
          expect(tabLabels[2]).not.toBe('Customize')
        }
        expect(Buffer.byteLength(JSON.stringify(view), 'utf8')).toBeLessThan(32 * 1024)
        expect(Buffer.byteLength(JSON.stringify(data), 'utf8')).toBeLessThan(32 * 1024)
      }
    }
    const patch = sanitizeConfigPatch({ panelLayout: 'compact', panelAccent: 'indigo' })
    expect(patch.panelLayout).toBe('compact')
    expect(patch.panelAccent).toBe('indigo')
    await h.engine.dispose()
  })

  it('exposes subagent recovery defaults, config sanitization, and panel data', async () => {
    expect(DEFAULT_CONFIG.resumeSubagents).toBe(true)
    expect(DEFAULT_CONFIG.maxSubagentDepth).toBe(3)
    expect(DEFAULT_CONFIG.subagentContinuePrompt.length).toBeGreaterThan(20)

    const patch = sanitizeConfigPatch({
      resumeSubagents: false,
      maxSubagentDepth: 99,
      subagentContinuePrompt: '  Finish your assigned subtask.  ',
    })
    expect(patch.resumeSubagents).toBe(false)
    expect(patch.maxSubagentDepth).toBe(10)
    expect(patch.subagentContinuePrompt).toBe('Finish your assigned subtask.')

    const h = await createHarness()
    const data = buildPanelData(h.engine.getStatus(), 'en', { sessionId: 'chat-1' })
    expect(data['resumeSubagents']).toBe(true)
    expect(data['maxSubagentDepth']).toBe(3)

    const statusCmd = await executeAutoResumeCommand('status', {
      engine: h.engine,
      updateConfig: h.updateConfig,
      getLocale: () => 'en',
    })
    expect(statusCmd.kind).toBe('success')
    expect(statusCmd.text).toContain('Subagents')
    await h.engine.dispose()
  })
})
