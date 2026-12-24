import { LABEL_MAX } from './config.ts'
import type { Alias, Choice, Created, ErrorCode, Fonts, Overview, Result, Settings, SiteState } from './types.ts'

export type PageRequest =
  | { type: 'site:state' }
  | { type: 'site:refresh' }
  | { type: 'site:search'; query: string }
  | { type: 'site:create'; another: boolean }
  | { type: 'site:regenerate'; id: number }
  | { type: 'site:used'; id: number }
  | { type: 'site:undone'; id: number }
  | { type: 'site:mute' }
  | { type: 'site:fonts' }
  | { type: 'open:connect' }
  | { type: 'open:settings' }

export type PanelRequest =
  | { type: 'overview'; host: string | null; sync: boolean }
  | { type: 'create'; host: string | null; another: boolean }
  | { type: 'generate'; site: string; choice: Choice }
  | { type: 'regenerate'; id: number; host: string | null; choice: Choice | null }
  | { type: 'used'; id: number; host: string | null }
  | { type: 'alias:active'; id: number; active: boolean }
  | { type: 'alias:label'; id: number; label: string }
  | { type: 'alias:sites'; id: number; sites: string[] }
  | { type: 'alias:remove'; id: number }
  | { type: 'settings:save'; changes: Partial<Settings> }
  | { type: 'settings:reset' }
  | { type: 'history:clear' }
  | { type: 'connect' }
  | { type: 'disconnect' }

export type BridgeRequest =
  | { type: 'bridge:present' }
  | { type: 'bridge:offer' }
  | { type: 'bridge:connected' }

export type TabRequest =
  | { type: 'tab:panel'; view: 'new' | 'existing' }
  | { type: 'tab:copy'; address: string }
  | { type: 'tab:insert'; address: string }
  | { type: 'tab:changed' }
  | { type: 'tab:probe' }

export type Offer = { connected: true } | { connected: false; hash: string; name: string }

export type Replies = {
  'site:state': SiteState
  'site:refresh': SiteState
  'site:search': Alias[]
  'site:create': Created
  'site:regenerate': Created
  'site:used': Alias
  'site:undone': null
  'site:mute': null
  'site:fonts': Fonts
  'open:connect': null
  'open:settings': null
  'overview': Overview
  'create': Created
  'generate': Created
  'regenerate': Created
  'used': Alias
  'alias:active': Alias
  'alias:label': Alias
  'alias:sites': Alias
  'alias:remove': null
  'settings:save': Settings
  'settings:reset': Settings
  'history:clear': null
  'connect': null
  'disconnect': boolean
  'bridge:present': boolean
  'bridge:offer': Offer
  'bridge:connected': null
}

export type Request = PageRequest | PanelRequest | BridgeRequest

type Fields = Record<string, unknown>
type Check = (fields: Fields) => boolean

const none: Check = () => true
const id: Check = fields => typeof fields.id === 'number' && Number.isSafeInteger(fields.id) && fields.id > 0
const host: Check = fields => fields.host === null || (typeof fields.host === 'string' && fields.host.length <= 253)
const short = (value: unknown, max: number) => typeof value === 'string' && value.length <= max
const choice = (value: unknown): boolean => {
  if (typeof value !== 'object' || value === null) return false
  const { label, short: brief, domainId } = value as Fields
  return short(label, LABEL_MAX) && typeof brief === 'boolean' && (domainId === null || Number.isSafeInteger(domainId))
}

export const PAGE_CHECKS: Record<PageRequest['type'], Check> = {
  'site:state': none,
  'site:refresh': none,
  'site:search': fields => short(fields.query, 100),
  'site:create': fields => typeof fields.another === 'boolean',
  'site:regenerate': id,
  'site:used': id,
  'site:undone': id,
  'site:mute': none,
  'site:fonts': none,
  'open:connect': none,
  'open:settings': none,
}

export const PANEL_CHECKS: Record<PanelRequest['type'], Check> = {
  'overview': fields => host(fields) && typeof fields.sync === 'boolean',
  'create': fields => host(fields) && typeof fields.another === 'boolean',
  'generate': fields => short(fields.site, 253) && choice(fields.choice),
  'regenerate': fields => id(fields) && host(fields) && (fields.choice === null || choice(fields.choice)),
  'used': fields => id(fields) && host(fields),
  'alias:active': fields => id(fields) && typeof fields.active === 'boolean',
  'alias:label': fields => id(fields) && short(fields.label, LABEL_MAX),
  'alias:sites': fields => id(fields) && Array.isArray(fields.sites) && fields.sites.length <= 10 && fields.sites.every(site => short(site, 253)),
  'alias:remove': id,
  'settings:save': fields => typeof fields.changes === 'object' && fields.changes !== null && !Array.isArray(fields.changes),
  'settings:reset': none,
  'history:clear': none,
  'connect': none,
  'disconnect': none,
}

export const BRIDGE_CHECKS: Record<BridgeRequest['type'], Check> = {
  'bridge:present': none,
  'bridge:offer': none,
  'bridge:connected': none,
}

export function accepts<T extends { type: string }>(checks: Record<T['type'], Check>, message: unknown): message is T {
  if (typeof message !== 'object' || message === null) return false
  const fields = message as Fields
  if (typeof fields.type !== 'string' || !Object.hasOwn(checks, fields.type)) return false
  return checks[fields.type as T['type']](fields)
}

export async function ask<T extends Request>(message: T): Promise<Result<Replies[T['type']]>> {
  try {
    const reply = await chrome.runtime.sendMessage(message) as Result<Replies[T['type']]> | undefined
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
