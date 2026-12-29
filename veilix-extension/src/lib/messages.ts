import { LABEL_MAX, MAX_BATCH, MAX_JOTTED, MAX_RECENTS } from './config.ts'
import type { Alias, Choice, Created, Draft, ErrorCode, Gesture, Overview, Recent, Result, Settings, SiteState } from './types.ts'

export type PageRequest =
  | { type: 'site:state' }
  | { type: 'site:refresh' }
  | { type: 'site:verify' }
  | { type: 'site:search'; query: string; all: boolean }
  | { type: 'site:create'; another: boolean }
  | { type: 'site:regenerate'; id: number }
  | { type: 'site:used'; id: number }
  | { type: 'site:undone'; id: number }
  | { type: 'site:discard'; id: number }
  | { type: 'site:taken'; id: number }
  | { type: 'site:mute' }
  | { type: 'site:unmute' }
  | { type: 'site:frame' }
  | { type: 'open:connect' }
  | { type: 'open:settings' }
  | { type: 'open:aliases' }

export type PanelRequest =
  | { type: 'overview'; host: string | null; sync: boolean }
  | { type: 'create'; host: string | null; another: boolean }
  | { type: 'generate'; site: string; choice: Choice; former: number | null }
  | { type: 'swap:end'; id: number }
  | { type: 'swap:start'; id: number; fresh: number }
  | { type: 'alert:judge'; id: number; known: boolean }
  | { type: 'regenerate'; id: number; host: string | null; choice: Choice | null }
  | { type: 'used'; id: number; host: string | null }
  | { type: 'taken'; ids: number[] }
  | { type: 'alias:active'; id: number; active: boolean }
  | { type: 'alias:label'; id: number; label: string }
  | { type: 'alias:sites'; id: number; sites: string[] }
  | { type: 'alias:remove'; id: number }
  | { type: 'batch:start'; gesture: Gesture; ids: number[] }
  | { type: 'batch:halt' }
  | { type: 'batch:seen' }
  | { type: 'settings:save'; changes: Partial<Settings> }
  | { type: 'settings:reset' }
  | { type: 'history:clear' }
  | { type: 'history:restore'; recents: Recent[] }
  | { type: 'draft:save'; draft: Draft | null }
  | { type: 'jotted:save'; jotted: Record<string, string> }
  | { type: 'connect' }
  | { type: 'connect:cancel' }
  | { type: 'disconnect' }

export type BridgeRequest =
  | { type: 'bridge:present' }
  | { type: 'bridge:offer' }
  | { type: 'bridge:connected' }
  | { type: 'bridge:pinned' }

export type TabRequest =
  | { type: 'tab:panel'; view: 'new' | 'existing' }
  | { type: 'tab:copy'; address: string; name: string | null }
  | { type: 'tab:insert'; host: string | null; created: Created }
  | { type: 'tab:changed' }
  | { type: 'tab:probe' }

export type Placed = 'done' | 'gone' | 'long' | 'refused'

export type Presence = { connected: boolean; account: string | null }
export type Offer = { connected: true; account: string | null } | { connected: false; hash: string; name: string }

export type Replies = {
  'site:state': SiteState
  'site:refresh': SiteState
  'site:verify': SiteState
  'site:search': Alias[]
  'site:create': Created
  'site:regenerate': Created
  'site:used': Alias
  'site:undone': null
  'site:discard': boolean
  'site:taken': null
  'site:mute': null
  'site:unmute': null
  'site:frame': string
  'frame:claim': boolean
  'open:connect': null
  'open:settings': null
  'open:aliases': null
  'overview': Overview
  'create': Created
  'generate': Created
  'swap:end': null
  'swap:start': null
  'alert:judge': null
  'regenerate': Created
  'used': Alias
  'taken': null
  'alias:active': Alias
  'alias:label': Alias
  'alias:sites': Alias
  'alias:remove': null
  'batch:start': null
  'batch:halt': null
  'batch:seen': null
  'settings:save': Settings
  'settings:reset': Settings
  'history:clear': null
  'history:restore': null
  'draft:save': null
  'jotted:save': null
  'connect': null
  'connect:cancel': null
  'disconnect': boolean
  'bridge:present': Presence
  'bridge:offer': Offer
  'bridge:connected': null
  'bridge:pinned': boolean | null
}

export type FrameRequest = { type: 'frame:claim'; token: string }

export type Request = PageRequest | PanelRequest | BridgeRequest | FrameRequest

type Fields = Record<string, unknown>
type Check = (fields: Fields) => boolean

const none: Check = () => true
const id: Check = fields => typeof fields.id === 'number' && Number.isSafeInteger(fields.id) && fields.id > 0
const former = (value: unknown): boolean => value === null || id({ id: value })
const host: Check = fields => fields.host === null || (typeof fields.host === 'string' && fields.host.length <= 253)
const ids = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.length <= MAX_BATCH && value.every(item => id({ id: item }))
const short = (value: unknown, max: number) => typeof value === 'string' && value.length <= max
const choice = (value: unknown): boolean => {
  if (typeof value !== 'object' || value === null) return false
  const { label, short: brief, domainId } = value as Fields
  return short(label, LABEL_MAX) && typeof brief === 'boolean' && (domainId === null || Number.isSafeInteger(domainId))
}

const recent = (value: unknown): boolean => {
  if (typeof value !== 'object' || value === null) return false
  const { at, kind } = value as Fields
  return id(value as Fields) && Number.isFinite(at) && (kind === 'created' || kind === 'used')
}

const jotted = (value: unknown): boolean => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const entries = Object.entries(value)
  return entries.length <= MAX_JOTTED && entries.every(([key, text]) => /^(note|site|refus|recherche):\d+$/.test(key) && short(text, 253))
}

export const PAGE_CHECKS: Record<PageRequest['type'], Check> = {
  'site:state': none,
  'site:refresh': none,
  'site:verify': none,
  'site:search': fields => short(fields.query, 100) && typeof fields.all === 'boolean',
  'site:create': fields => typeof fields.another === 'boolean',
  'site:regenerate': id,
  'site:used': id,
  'site:undone': id,
  'site:discard': id,
  'site:taken': id,
  'site:mute': none,
  'site:unmute': none,
  'site:frame': none,
  'open:connect': none,
  'open:settings': none,
  'open:aliases': none,
}

export const PANEL_CHECKS: Record<PanelRequest['type'], Check> = {
  'overview': fields => host(fields) && typeof fields.sync === 'boolean',
  'create': fields => host(fields) && typeof fields.another === 'boolean',
  'generate': fields => short(fields.site, 253) && choice(fields.choice) && former(fields.former),
  'swap:end': id,
  'swap:start': fields => id(fields) && id({ id: fields.fresh }),
  'alert:judge': fields => id(fields) && typeof fields.known === 'boolean',
  'regenerate': fields => id(fields) && host(fields) && (fields.choice === null || choice(fields.choice)),
  'used': fields => id(fields) && host(fields),
  'taken': fields => ids(fields.ids),
  'alias:active': fields => id(fields) && typeof fields.active === 'boolean',
  'alias:label': fields => id(fields) && short(fields.label, LABEL_MAX),
  'alias:sites': fields => id(fields) && Array.isArray(fields.sites) && fields.sites.length <= 10 && fields.sites.every(site => short(site, 253)),
  'alias:remove': id,
  'batch:start': fields => ['on', 'off', 'remove'].includes(fields.gesture as string) && ids(fields.ids),
  'batch:halt': none,
  'batch:seen': none,
  'settings:save': fields => typeof fields.changes === 'object' && fields.changes !== null && !Array.isArray(fields.changes),
  'settings:reset': none,
  'history:clear': none,
  'history:restore': fields => Array.isArray(fields.recents) && fields.recents.length <= MAX_RECENTS && fields.recents.every(recent),
  'draft:save': fields => fields.draft === null || (choice(fields.draft) && host(fields.draft as Fields) && short((fields.draft as Fields).site, 253) && Number.isFinite((fields.draft as Fields).at) && former((fields.draft as Fields).former)),
  'jotted:save': fields => jotted(fields.jotted),
  'connect': none,
  'connect:cancel': none,
  'disconnect': none,
}

export const FRAME_CHECKS: Record<FrameRequest['type'], Check> = {
  'frame:claim': fields => short(fields.token, 64),
}

export const BRIDGE_CHECKS: Record<BridgeRequest['type'], Check> = {
  'bridge:present': none,
  'bridge:offer': none,
  'bridge:connected': none,
  'bridge:pinned': none,
}

export function accepts<T extends { type: string }>(checks: Record<T['type'], Check>, message: unknown): message is T {
  if (typeof message !== 'object' || message === null) return false
  const fields = message as Fields
  if (typeof fields.type !== 'string' || !Object.hasOwn(checks, fields.type)) return false
  return checks[fields.type as T['type']](fields)
}

let secret = false

export function keepSecret(): void {
  secret = true
}

export async function ask<T extends Request>(message: T): Promise<Result<Replies[T['type']]>> {
  try {
    const reply = await chrome.runtime.sendMessage(secret ? { ...message, secret } : message) as Result<Replies[T['type']]> | undefined
    return reply ?? failure('unknown')
  } catch {
    return failure('unknown')
  }
}

function failure(error: ErrorCode): { ok: false; error: ErrorCode } {
  return { ok: false, error }
}

export async function askTab<T>(tabId: number, message: TabRequest): Promise<T | null> {
  try {
    return await chrome.tabs.sendMessage(tabId, message, { frameId: 0 }) as T
  } catch {
    return null
  }
}
