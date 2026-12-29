import type { PageRequest, Placed } from './messages.ts'
import type { Created, SiteState } from './types.ts'

export type View = 'start' | 'new' | 'existing' | 'suggest'

export type Opening = {
  state: SiteState
  view: View
  pointer: boolean
  field: number
  returning: boolean
  host: string
  kept: number | null
}

export type Delivery = Omit<Opening, 'view' | 'pointer' | 'kept'> & { created: Created; insertion: number }

export type ToFrame =
  | { type: 'open'; opening: Opening }
  | { type: 'deliver'; delivery: Delivery }
  | { type: 'update'; state: SiteState }
  | { type: 'room'; height: number; below: number }
  | { type: 'enter' }
  | { type: 'away'; at: number }
  | { type: 'close'; over: boolean }
  | { type: 'tell'; text: string; state: SiteState }
  | { type: 'answer'; id: number; value: unknown }

export type Inserted = { placed: 'done'; insertion: number } | { placed: Exclude<Placed, 'done'> | 'taken' | 'covered' }

export type Stake = 'own' | 'new' | 'foreign'

export type Task =
  | { kind: 'ask'; message: PageRequest }
  | { kind: 'clear'; stake: Stake }
  | { kind: 'insert'; field: number; address: string; vacant: boolean; foreign: boolean }
  | { kind: 'undo'; insertion: number }
  | { kind: 'holds'; field: number; address: string }

export type FromFrame =
  | { type: 'ready' }
  | { type: 'shape'; height: number; light: boolean; done: boolean }
  | { type: 'close'; focus: boolean }
  | { type: 'reopen'; field: number }
  | { type: 'refocus' }
  | { type: 'say'; text: string }
  | { type: 'task'; id: number; task: Task }
