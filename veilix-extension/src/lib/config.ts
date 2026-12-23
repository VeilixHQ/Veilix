declare const __API_URL__: string
declare const __SITE_URL__: string
declare const __SHADOW__: ShadowRootMode

export const API_URL = typeof __API_URL__ === 'string' ? __API_URL__ : 'https://api.veilix.fr'
export const SITE_URL = typeof __SITE_URL__ === 'string' ? __SITE_URL__ : 'https://veilix.fr'
export const SHADOW: ShadowRootMode = typeof __SHADOW__ === 'string' ? __SHADOW__ : 'closed'

export const CONNECT_PATH = '/extension/connexion'
export const CONNECT_URL = `${SITE_URL}${CONNECT_PATH}`
export const REQUEST_TIMEOUT_MS = 20_000
export const PENDING_LIFETIME_MS = 30 * 60_000
export const STALE_AFTER_MS = 60_000
export const REGENERATE_WINDOW_MS = 30 * 60_000
export const MAX_SITES = 10
export const MAX_RECENTS = 20
export const LABEL_MAX = 64
