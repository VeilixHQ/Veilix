import type { Filter } from '../lib/aliases.ts'
import type { Replies, Request } from '../lib/messages.ts'
import type { Texts } from '../lib/texts.ts'
import type { Alias, Choice, Created, ErrorCode, Gesture, Overview, Result, SortOrder, Topic } from '../lib/types.ts'

export const TABS = ['home', 'aliases', 'generate', 'protection', 'settings'] as const
export type Tab = typeof TABS[number] | 'help'
export type Origin = 'home' | 'generate'
export type Move = 'none' | 'tab' | 'forward' | 'back'

export type Made = { value: Created; from: Origin; host: string | null; choice: Choice | null; replaced: boolean; former: number | null; taken?: boolean }
export type Form = Choice & { site: string }
export type Listing = { query: string; filter: Filter; sort: SortOrder; open: boolean; shown: number; picked: Set<number> | null }
export type Failure = { from: Origin; code: ErrorCode; again: () => unknown }

export type Page = 'field' | 'fieldless' | 'asleep' | 'closed' | null
export type Complaint = { lead?: string; undo?: () => unknown; again?: () => unknown }

export type Making = {
  from: Origin
  host: string | null
  choice: Choice | null
  work: () => Promise<Result<Created>>
  direct?: boolean
  replaced?: boolean
}

export type App = {
  readonly large: boolean
  readonly tab: Tab
  readonly data: Overview
  readonly t: Texts
  readonly host: string | null
  readonly fillable: boolean
  readonly offline: boolean
  readonly working: boolean
  recognised(alias: Alias): boolean
  readonly source: Tab | null
  readonly page: Page
  readonly commands: chrome.commands.Command[]
  readonly notified: boolean
  readonly listing: Listing
  readonly form: Form
  readonly busy: Origin | null
  readonly removing: boolean
  readonly syncing: boolean
  readonly former: number | null
  readonly relay: Alias | undefined
  topic: Topic | null
  readonly own: boolean
  made: Made | null
  failure: Failure | null
  aliases(): Alias[]
  load(sync?: boolean): Promise<boolean>
  refresh(): Promise<void>
  act<T extends Request>(message: T, again?: () => unknown): Promise<Replies[T['type']] | null>
  draw(focus?: string, move?: Move): void
  go(tab: Tab, focus?: string): void
  open(id: number, removing?: boolean): void
  beside(id: number): boolean
  leave(focus?: string): void
  reload(): void
  insert(alias: Alias, regenerable?: boolean): Promise<void>
  compose(former?: Alias): void
  resign(): void
  help(topic: Topic): void
  jotting(key: string): string | undefined
  scribble(key: string, text: string | null): void
  copy(address: string): Promise<boolean>
  batch(gesture: Gesture, ids: number[]): void
  copyAll(aliases: Alias[]): Promise<void>
  complain(code: ErrorCode, help?: Complaint): Promise<void>
  make(making: Making): Promise<void>
  jot(): void
  reset(): void
}

export type View = (app: App) => Node[]
