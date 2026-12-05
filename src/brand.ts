/** Stable identity and wire constants for DSH Auto Resume. */

export const PLUGIN_PACKAGE_NAME = 'dsh-auto-resume'
export const PLUGIN_DISPLAY_NAME = 'DSH Auto Resume'
export const CORDIS_PLUGIN_NAME = 'auto-resume'
export const CLIENT_PLUGIN_NAME = 'auto-resume-client'
export const LOCALE_NAMESPACE = 'autoResume'
export const LOG_PREFIX = '[dsh-auto-resume]'

export const DSHGO_PANEL_ID = 'auto-resume-console'

export const STATUS_ROUTE_PATH = '/plugins/dsh-auto-resume/status'
export const CONTROL_ROUTE_PATH = '/plugins/dsh-auto-resume/control'
export const CONTROL_KEY_HEADER = 'x-dsh-auto-resume-key'

export const DEFAULT_CONTINUE_PROMPT =
  'The engine restarted while this turn was in progress. Check the current workspace, files, and prior tool outputs before repeating any side-effecting step, then continue and finish the task.'
