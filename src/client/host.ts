/**
 * Same-origin HTTP client for the Web/Desktop Settings card.
 * @module dsh-auto-resume/client/host
 */

import { CONTROL_KEY_HEADER, CONTROL_ROUTE_PATH, STATUS_ROUTE_PATH } from '../brand.ts'
import type { AutoResumeControlAction, AutoResumeWebStatus } from '../web-routes.ts'

export async function readStatus(): Promise<AutoResumeWebStatus> {
  const res = await fetch(STATUS_ROUTE_PATH, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as AutoResumeWebStatus
}

export async function sendControl(
  controlKey: string,
  action: AutoResumeControlAction,
): Promise<{ ok: boolean; status?: AutoResumeWebStatus; summary?: { resumed: number; skipped: number; circuitBroken: number; failed: number }; cleared?: number; error?: string }> {
  const res = await fetch(CONTROL_ROUTE_PATH, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      [CONTROL_KEY_HEADER]: controlKey,
    },
    body: JSON.stringify(action),
  })
  const data = (await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }))) as {
    ok: boolean
    status?: AutoResumeWebStatus
    summary?: { resumed: number; skipped: number; circuitBroken: number; failed: number }
    cleared?: number
    error?: string
  }
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `HTTP ${res.status}`)
  }
  return data
}
