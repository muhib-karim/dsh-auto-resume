/** Build-time version string injected by tsdown; falls back cleanly in Vitest/source runs. */
declare const __DSH_AUTO_RESUME_VERSION__: string | undefined

export const PLUGIN_VERSION: string =
  typeof __DSH_AUTO_RESUME_VERSION__ === 'string' && __DSH_AUTO_RESUME_VERSION__.length > 0
    ? __DSH_AUTO_RESUME_VERSION__
    : '0.2.0'
