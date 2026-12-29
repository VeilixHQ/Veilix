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
  openedAt: string | null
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

export type SortOrder = 'recent' | 'used' | 'name' | 'blocked'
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
  sort: SortOrder
}

export type Recent = {
  id: number
  at: number
  kind: 'created' | 'used'
}

export type ErrorCode =
  | 'offline'
  | 'unreachable'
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
  | 'busy'
  | 'site'
  | 'gone'
  | 'domain'
  | 'permission'
  | 'uncertain'
  | 'refused'
  | 'late'
  | 'covered'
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
  draft: Draft | null
  jotted: Record<string, string>
  hint: Hint | null
  swaps: Swap[]
  domainLost: boolean
  device: string | null
  since: number | null
  batch: Batch | null
  recognised: number[]
}

export type Gesture = 'on' | 'off' | 'remove'
export type Batch = { gesture: Gesture; ids: number[]; done: number[]; running: boolean; error: ErrorCode | null }

export type Swap = { former: number; fresh: number }

export type Hint = 'noField' | 'notCopied'

export type SiteState = {
  session: SessionState
  site: string | null
  exposed: boolean
  known: boolean
  others: boolean
  full: 'quota' | 'quota-pro' | null
  matches: Alias[]
  detect: boolean
  suggest: boolean
  iconClick: Settings['iconClick']
  insert: Settings['insert']
  prefer: Settings['prefer']
  theme: Theme
  lang: 'fr' | 'en'
}

export const TOPICS = ['alias', 'field', 'inbox', 'leak', 'pending', 'stop', 'silent', 'room', 'privacy'] as const
export type Topic = typeof TOPICS[number]

export type Choice = {
  label: string
  short: boolean
  domainId: number | null
}

export type Draft = Choice & { site: string; host: string | null; at: number; former: number | null }

export type Created = {
  alias: Alias
  reused: boolean
  regenerable: boolean
  kept?: boolean
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorCode }
