declare const __DSH_AUTO_RESUME_VERSION__: string | undefined

/** Package version injected at build time by tsdown (falls back cleanly in Vitest/tsx). */
export const PLUGIN_VERSION: string =
  typeof __DSH_AUTO_RESUME_VERSION__ === 'string' ? __DSH_AUTO_RESUME_VERSION__ : '0.2.5'
