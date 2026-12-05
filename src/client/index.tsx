/**
 * Browser/Desktop half for DSH Auto Resume: registers the Plugins-page
 * configuration card (`plugins.bundle.config`, keyed by package name).
 *
 * Guarded so any browser-side failure degrades cleanly to `console.error`
 * without ever affecting the host-side recovery runtime.
 *
 * @module dsh-auto-resume/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { CLIENT_PLUGIN_NAME, LOCALE_NAMESPACE, PLUGIN_PACKAGE_NAME } from '../brand.ts'
import { AutoResumeConfigPage } from './AutoResumeConfigPage.tsx'
import { de, en, es, fr, ja, ko, ru, zh, type AutoResumeLocaleKey } from './locales.ts'
import { installStyles } from './styles.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'autoResume': AutoResumeLocaleKey
  }
}

export const name = CLIENT_PLUGIN_NAME
export const BUNDLE_NAME = PLUGIN_PACKAGE_NAME
export const inject = ['slots', 'locale']

const FAILED_PREFIX = `[${PLUGIN_PACKAGE_NAME}] client contribution failed (host runtime unaffected):`
const NOOP_DISPOSER = (): void => {}

function guard<T>(label: string, fn: () => T): T | undefined {
  try {
    return fn()
  } catch (error: unknown) {
    console.error(`${FAILED_PREFIX} ${label}`, error)
    return undefined
  }
}

export function apply(ctx: ClientContext): void {
  guard('stylesheet', () => { installStyles() })
  guard('locale copy', () => {
    ctx.effect(
      () => ctx.locale.register(LOCALE_NAMESPACE, { en, zh, ja, ko, es, fr, de, ru }),
      `${PLUGIN_PACKAGE_NAME}: copy`,
    )
  })
  guard('plugins.bundle.config page', () => {
    ctx.slots.inject('plugins.bundle.config', () => (
      guard('plugins.bundle.config page', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: BUNDLE_NAME,
        locale: LOCALE_NAMESPACE,
      }, AutoResumeConfigPage)) ?? NOOP_DISPOSER
    ))
  })
}
