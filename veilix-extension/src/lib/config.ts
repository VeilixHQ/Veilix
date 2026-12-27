declare const __API_URL__: string
declare const __SITE_URL__: string
declare const __ALIAS_DOMAIN__: string
declare const __SHADOW__: ShadowRootMode

export const API_URL = typeof __API_URL__ === 'string' ? __API_URL__ : 'https://api.veilix.fr'
export const SITE_URL = typeof __SITE_URL__ === 'string' ? __SITE_URL__ : 'https://veilix.fr'
export const ALIAS_DOMAIN = typeof __ALIAS_DOMAIN__ === 'string' ? __ALIAS_DOMAIN__ : 'alias.veilix.fr'
export const SHADOW: ShadowRootMode = typeof __SHADOW__ === 'string' ? __SHADOW__ : 'closed'

export const CONNECT_PATH = '/extension/connexion'
export const CONNECT_URL = `${SITE_URL}${CONNECT_PATH}`
export const CLOSED_HOSTS: ReadonlySet<string> = new Set(['chromewebstore.google.com', 'addons.mozilla.org', 'accounts.firefox.com', 'support.mozilla.org', 'microsoftedge.microsoft.com', 'addons.opera.com'])
export const REQUEST_TIMEOUT_MS = 12_000
export const PENDING_LIFETIME_MS = 30 * 60_000
export const STALE_AFTER_MS = 60_000
export const CERTAIN_MS = 2_000
export const REGENERATE_WINDOW_MS = 30 * 60_000
export const MAX_SITES = 10
export const LEAK_MARK = '[Expéditeur inhabituel]'
export const MAX_RECENTS = 20
export const MAX_BATCH = 5000
export const MAX_JOTTED = 20
export const RESUME_MS = 10 * 60_000
export const SEARCH_RESULTS = 50
export const LABEL_MAX = 64
