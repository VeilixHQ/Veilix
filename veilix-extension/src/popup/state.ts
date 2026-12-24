import type { Filter, SortOrder } from '../lib/aliases.ts'
import type { Replies, Request } from '../lib/messages.ts'
import type { Texts } from '../lib/texts.ts'
import type { Alias, Choice, Created, ErrorCode, Overview } from '../lib/types.ts'

export const TABS = ['home', 'aliases', 'generate', 'protection', 'settings'] as const
export type Tab = typeof TABS[number]
export type Origin = 'home' | 'generate'
export type Move = 'none' | 'tab' | 'forward' | 'back'

export type Made = { value: Created; from: Origin; host: string | null; choice: Choice | null }
export type Form = Choice & { site: string }
export type Listing = { query: string; filter: Filter; sort: SortOrder; open: boolean; shown: number }

export type App = {
  readonly large: boolean
  readonly data: Overview
  readonly t: Texts
  readonly host: string | null
  readonly fillable: boolean
  readonly commands: chrome.commands.Command[]
  readonly notified: boolean
  readonly listing: Listing
  readonly form: Form
  busy: Origin | null
  made: Made | null
  failure: { from: Origin; code: ErrorCode } | null
  aliases(): Alias[]
  load(sync?: boolean): Promise<boolean>
  refresh(): Promise<void>
  act<T extends Request>(message: T): Promise<Replies[T['type']] | null>
  draw(focus?: string, move?: Move): void
  go(tab: Tab, focus?: string): void
  open(id: number): void
  leave(focus?: string): void
  insert(alias: Alias): Promise<void>
  copy(address: string): Promise<boolean>
  make(from: Origin, host: string | null, choice: Choice | null, work: () => Promise<{ ok: true; value: Created } | { ok: false; error: ErrorCode }>): Promise<void>
}

export type View = (app: App) => Node[]
