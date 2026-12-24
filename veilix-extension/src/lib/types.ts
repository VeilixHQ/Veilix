export type AliasStatus = 'active' | 'disabled' | 'pending'

export type Alias = {
  id: number
  address: string
  destination: string
  label: string | null
  status: AliasStatus
  forwarded: number
  blocked: number
  leakAt: string | null
  sites: string[]
  createdAt: string | null
}

export type Account = {
  plan: string
  used: number
  quota: number | null
}

export type Domain = {
  id: number
  name: string
}

export type Snapshot = {
  aliases: Alias[]
  account: Account | null
  domains: Domain[]
  syncedAt: number
}

export type Theme = 'system' | 'light' | 'dark'
export type LangChoice = 'auto' | 'fr' | 'en'

export type Settings = {
  theme: Theme
  lang: LangChoice
  detect: boolean
  suggest: boolean
  prefer: 'existing' | 'new'
  iconClick: 'panel' | 'direct'
  insert: 'direct' | 'ask'
  short: boolean
  domainId: number | null
  history: boolean
  notifications: boolean
  mutedSites: string[]
}

export type Recent = {
  id: number
  at: number
  kind: 'created' | 'used'
}

export type ErrorCode =
  | 'offline'
  | 'timeout'
  | 'server'
  | 'invalid'
  | 'signed-out'
  | 'expired'
  | 'device-limit'
  | 'payment'
  | 'suspended'
  | 'quota-pro'
  | 'quota'
  | 'credits'
  | 'destination'
  | 'destination-limit'
  | 'rate'
  | 'site'
  | 'gone'
  | 'domain'
  | 'permission'
  | 'uncertain'
  | 'refused'
  | 'unknown'

export type SessionState = 'signed-out' | 'pending' | 'connected' | 'expired'

export type Overview = {
  session: SessionState
  permitted: boolean
  site: string | null
  snapshot: Snapshot | null
  recents: Recent[]
  settings: Settings
  problem: ErrorCode | null
}

export type SiteState = {
  session: SessionState
  site: string | null
  known: boolean
  others: boolean
  matches: Alias[]
  detect: boolean
  suggest: boolean
  iconClick: Settings['iconClick']
  insert: Settings['insert']
  prefer: Settings['prefer']
  theme: Theme
  lang: 'fr' | 'en'
}

export type Fonts = { sans: string; mono: string }

export type Choice = {
  label: string
  short: boolean
  domainId: number | null
}

export type Created = {
  alias: Alias
  reused: boolean
  regenerable: boolean
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorCode }
