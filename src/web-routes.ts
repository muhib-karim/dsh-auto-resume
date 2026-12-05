/**
 * Loopback-only HTTP status & control routes for the Web/Desktop Settings card.
 *
 * Dual-guard security model:
 * 1. Host + Origin must be loopback (`localhost` / `127.0.0.1` / `[::1]`) to
 *    defeat DNS rebinding from untrusted browser tabs.
 * 2. Mutating POST requests must carry the per-process random control key
 *    returned on the same-origin GET status document (`x-dsh-auto-resume-key`).
 *
 * @module dsh-auto-resume/web-routes
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import {
  CONTROL_KEY_HEADER,
  CONTROL_ROUTE_PATH,
  LOG_PREFIX,
  PLUGIN_PACKAGE_NAME,
  STATUS_ROUTE_PATH,
} from './brand.ts'
import { sanitizeConfigPatch, type ResolvedAutoResumeConfig } from './config.ts'
import type { AutoResumeEngine, AutoResumeStatusSnapshot } from './recovery.ts'
import { PLUGIN_VERSION } from './version.ts'

const MAX_BODY_BYTES = 16_384

export interface AutoResumeWebStatus extends AutoResumeStatusSnapshot {
  plugin: string
  version: string
  controlKey: string
  now: number
}

export type AutoResumeControlAction =
  | { action: 'update-config'; patch: Record<string, unknown> }
  | { action: 'scan-now' }
  | { action: 'resume-session'; sessionId: string }
  | { action: 'reset-breakers'; sessionId?: string }
  | { action: 'clear-history' }
  | { action: 'set-session-paused'; sessionId: string; paused: boolean }

export interface WebRoutesDeps {
  engine: AutoResumeEngine
  updateConfig: (patch: Partial<ResolvedAutoResumeConfig>) => Promise<void>
}

/** Mint a fresh 32-byte hex control key unique to this host process. */
export function createControlKey(): string {
  return randomBytes(32).toString('hex')
}

export function isLoopbackHostname(raw: string | undefined): boolean {
  if (raw === undefined || raw.length === 0) return false
  const stripped = raw.trim().toLowerCase()
  let host = ''
  if (stripped.startsWith('[')) {
    const closeIdx = stripped.indexOf(']')
    if (closeIdx <= 1) return false
    const trailing = stripped.slice(closeIdx + 1)
    if (trailing.length > 0 && !/^:\d{1,5}$/.test(trailing)) return false
    host = stripped.slice(1, closeIdx)
  } else {
    const colonIdx = stripped.lastIndexOf(':')
    if (colonIdx !== -1 && !stripped.slice(0, colonIdx).includes(':')) {
      const port = stripped.slice(colonIdx + 1)
      if (!/^\d{1,5}$/.test(port)) return false
      host = stripped.slice(0, colonIdx)
    } else {
      host = stripped
    }
  }
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost')
}

export function hostIsLoopback(req: IncomingMessage): boolean {
  return isLoopbackHostname(req.headers.host)
}

export function originIsLoopback(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (origin === undefined || origin.length === 0) return true
  try {
    const parsed = new URL(origin)
    return isLoopbackHostname(parsed.hostname)
  } catch {
    return false
  }
}

function keysEqual(expected: string, actual: string | undefined): boolean {
  if (actual === undefined || actual.length !== expected.length) return false
  try {
    return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(actual, 'utf8'))
  } catch {
    return false
  }
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(payload)
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body too large')
    this.name = 'PayloadTooLargeError'
  }
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    total += buf.length
    if (total > MAX_BODY_BYTES) throw new PayloadTooLargeError()
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text.length === 0) return {}
  return JSON.parse(text) as unknown
}

export function buildWebStatus(engine: AutoResumeEngine, controlKey: string): AutoResumeWebStatus {
  return {
    ...engine.getStatus(),
    plugin: PLUGIN_PACKAGE_NAME,
    version: PLUGIN_VERSION,
    controlKey,
    now: Date.now(),
  }
}

/** Pure handler factory (tested directly without starting an HTTP server). */
export function createWebRouteHandlers(deps: WebRoutesDeps, controlKey: string = createControlKey()): {
  controlKey: string
  handleStatus: (req: IncomingMessage, res: ServerResponse) => void
  handleControl: (req: IncomingMessage, res: ServerResponse) => Promise<void>
} {
  const handleStatus = (req: IncomingMessage, res: ServerResponse): void => {
    if (!hostIsLoopback(req) || !originIsLoopback(req)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden origin' })
      return
    }
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    sendJson(res, 200, buildWebStatus(deps.engine, controlKey))
  }

  const handleControl = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (!hostIsLoopback(req) || !originIsLoopback(req)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden origin' })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' })
      return
    }
    const headerVal = req.headers[CONTROL_KEY_HEADER]
    const provided = Array.isArray(headerVal) ? headerVal[0] : headerVal
    if (!keysEqual(controlKey, provided)) {
      sendJson(res, 403, { ok: false, error: 'Invalid control key' })
      return
    }

    let body: unknown
    try {
      body = await readJsonBody(req)
    } catch (error) {
      const code = error instanceof PayloadTooLargeError ? 413 : 400
      sendJson(res, code, { ok: false, error: error instanceof Error ? error.message : 'Invalid JSON' })
      return
    }

    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      sendJson(res, 400, { ok: false, error: 'Expected JSON object' })
      return
    }
    const payload = body as Record<string, unknown>
    const action = payload['action']

    try {
      if (action === 'update-config') {
        const rawPatch = payload['patch']
        if (typeof rawPatch !== 'object' || rawPatch === null || Array.isArray(rawPatch)) {
          sendJson(res, 400, { ok: false, error: 'Missing patch object' })
          return
        }
        const patch = sanitizeConfigPatch(rawPatch as Record<string, unknown>)
        await deps.updateConfig(patch)
        sendJson(res, 200, { ok: true, status: buildWebStatus(deps.engine, controlKey) })
        return
      }

      if (action === 'scan-now') {
        const summary = await deps.engine.scanAndResume('manual')
        sendJson(res, 200, { ok: true, summary, status: buildWebStatus(deps.engine, controlKey) })
        return
      }

      if (action === 'resume-session') {
        const sessionId = typeof payload['sessionId'] === 'string' ? payload['sessionId'] : ''
        if (sessionId.length === 0) {
          sendJson(res, 400, { ok: false, error: 'Missing sessionId' })
          return
        }
        const outcome = await deps.engine.resumeSession(sessionId)
        sendJson(res, 200, { ok: true, outcome, status: buildWebStatus(deps.engine, controlKey) })
        return
      }

      if (action === 'clear-history') {
        const cleared = await deps.engine.clearHistory()
        sendJson(res, 200, { ok: true, cleared, status: buildWebStatus(deps.engine, controlKey) })
        return
      }

      if (action === 'reset-breakers') {
        const sessionId = typeof payload['sessionId'] === 'string' && payload['sessionId'].length > 0
          ? payload['sessionId']
          : undefined
        const cleared = await deps.engine.resetCircuitBreakers(sessionId)
        sendJson(res, 200, { ok: true, cleared, status: buildWebStatus(deps.engine, controlKey) })
        return
      }

      if (action === 'set-session-paused') {
        const sessionId = typeof payload['sessionId'] === 'string' ? payload['sessionId'] : ''
        const paused = typeof payload['paused'] === 'boolean' ? payload['paused'] : undefined
        if (sessionId.length === 0 || paused === undefined) {
          sendJson(res, 400, { ok: false, error: 'Missing sessionId or paused boolean' })
          return
        }
        await deps.engine.setSessionPaused(sessionId, paused)
        sendJson(res, 200, { ok: true, status: buildWebStatus(deps.engine, controlKey) })
        return
      }

      sendJson(res, 400, { ok: false, error: `Unknown action: ${String(action)}` })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  return { controlKey, handleStatus, handleControl }
}

interface WebServerLike {
  register: (route: {
    kind: 'exact'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => unknown
  }) => () => void
}

/** Register loopback status & control routes whenever `webServer` is present. */
export function registerWebRoutes(ctx: Context, deps: WebRoutesDeps): void {
  ctx.inject(['webServer'], (webCtx) => {
    const server = (webCtx as unknown as { webServer?: WebServerLike }).webServer
    if (server === undefined || typeof server.register !== 'function') {
      ctx.logger.warn(`${LOG_PREFIX} webServer service unavailable`)
      return
    }
    const { handleStatus, handleControl } = createWebRouteHandlers(deps)
    webCtx.effect(() => {
      const disposeStatus = server.register({
        kind: 'exact',
        path: STATUS_ROUTE_PATH,
        handler: handleStatus,
      })
      const disposeControl = server.register({
        kind: 'exact',
        path: CONTROL_ROUTE_PATH,
        handler: handleControl,
      })
      return () => {
        disposeStatus()
        disposeControl()
      }
    }, 'dsh-auto-resume:web-routes')
  })
}
