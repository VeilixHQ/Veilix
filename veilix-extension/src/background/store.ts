import { readSettings } from '../lib/settings.ts'
import { normalizeHost } from '../lib/sites.ts'
import type { Batch, Draft, Recent, Settings, Snapshot, Swap } from '../lib/types.ts'

export type Area = {
  get(key: string): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
  remove(keys: string | string[]): Promise<void>
}

export type Session = { token: string; connectedAt: number }
export type Pending = { token: string; hash: string; createdAt: number; withdrawn?: boolean }
export type Doubt = { host: string | null; known: number[]; wish: string; at: number }
export type Fresh = { id: number; at: number; taken?: boolean }
export type Link = { id: number; host: string }

const MAX_LINKS = 20
const MAX_CLOSING = 5

type Kind = 'string' | 'number' | 'boolean' | 'object' | 'list' | 'text?' | 'number?' | 'object?'
type Shape = Record<string, Kind>

const KINDS: Record<Kind, (value: unknown) => boolean> = {
  'string': value => typeof value === 'string',
  'number': Number.isFinite,
  'boolean': value => typeof value === 'boolean',
  'object': value => typeof value === 'object' && value !== null && !Array.isArray(value),
  'list': Array.isArray,
  'text?': value => value === null || typeof value === 'string',
  'number?': value => value === null || Number.isFinite(value),
  'object?': value => value === null || KINDS.object(value),
}

const SNAPSHOT: Shape = { aliases: 'list', account: 'object?', domains: 'list', syncedAt: 'number' }
const ALIAS: Shape = { id: 'number', address: 'string', destination: 'string', label: 'text?', status: 'string', forwarded: 'number', blocked: 'number', leakAt: 'text?', sites: 'list', createdAt: 'text?' }

function fits(shape: Shape, value: unknown): boolean {
  if (!KINDS.object(value)) return false
  return Object.entries(shape).every(([key, kind]) => KINDS[kind]((value as Record<string, unknown>)[key]))
}

const numbers = (value: unknown): boolean => Array.isArray(value) && value.every(Number.isFinite)

export class Store {
  private readonly disk: Area
  private readonly memory: Area
  private readonly vault: Area

  constructor(disk: Area, memory: Area, vault = disk) {
    this.disk = disk
    this.memory = memory
    this.vault = vault
  }

  private async raw(area: Area, key: string): Promise<unknown> {
    return (await area.get(key))[key] ?? null
  }

  private async one<T>(area: Area, key: string, shape: Shape, check: (value: T) => boolean = () => true): Promise<T | null> {
    const value = await this.raw(area, key)
    return fits(shape, value) && check(value as T) ? value as T : null
  }

  private async many<T>(area: Area, key: string, shape: Shape, check: (value: T) => boolean = () => true): Promise<T[]> {
    const value = await this.raw(area, key)
    return Array.isArray(value) ? value.filter(item => fits(shape, item) && check(item as T)) as T[] : []
  }

  private async texts(area: Area, key: string): Promise<Record<string, string>> {
    const value = await this.raw(area, key)
    return KINDS.object(value) ? Object.fromEntries(Object.entries(value as object).filter(([, text]) => typeof text === 'string')) : {}
  }

  session(): Promise<Session | null> {
    return this.one(this.vault, 'session', { token: 'string', connectedAt: 'number' })
  }

  async setSession(session: Session): Promise<void> {
    await this.vault.set({ session })
    await this.disk.set({ linkedAt: session.connectedAt, ended: false })
  }

  pending(): Promise<Pending | null> {
    return this.one(this.vault, 'pending', { token: 'string', hash: 'string', createdAt: 'number' })
  }

  setPending(pending: Pending): Promise<void> {
    return this.vault.set({ pending })
  }

  dropPending(): Promise<void> {
    return this.vault.remove('pending')
  }

  async closing(): Promise<string[]> {
    const value = await this.raw(this.vault, 'closing')
    return Array.isArray(value) ? value.filter(token => typeof token === 'string') : []
  }

  setClosing(tokens: string[]): Promise<void> {
    return tokens.length ? this.vault.set({ closing: tokens.slice(-MAX_CLOSING) }) : this.vault.remove('closing')
  }

  async ended(): Promise<boolean> {
    return await this.raw(this.disk, 'ended') === true
  }

  async settings(): Promise<Settings> {
    return readSettings(await this.raw(this.disk, 'settings'))
  }

  setSettings(settings: Settings): Promise<void> {
    return this.disk.set({ settings })
  }

  recents(): Promise<Recent[]> {
    return this.many(this.disk, 'recents', { id: 'number', at: 'number', kind: 'string' })
  }

  setRecents(recents: Recent[]): Promise<void> {
    return this.disk.set({ recents })
  }

  snapshot(): Promise<Snapshot | null> {
    return this.one<Snapshot>(this.memory, 'snapshot', SNAPSHOT, ({ aliases }) => aliases.every(alias => fits(ALIAS, alias)))
  }

  setSnapshot(snapshot: Snapshot): Promise<void> {
    return this.memory.set({ snapshot })
  }

  doubts(): Promise<Doubt[]> {
    return this.many<Doubt>(this.memory, 'doubts', { host: 'text?', known: 'list', wish: 'string', at: 'number' }, doubt => numbers(doubt.known))
  }

  setDoubts(doubts: Doubt[]): Promise<void> {
    return this.memory.set({ doubts })
  }

  fresh(): Promise<Fresh[]> {
    return this.many(this.memory, 'fresh', { id: 'number', at: 'number' })
  }

  setFresh(fresh: Fresh[]): Promise<void> {
    return this.memory.set({ fresh })
  }

  links(): Promise<Link[]> {
    return this.many(this.memory, 'links', { id: 'number', host: 'string' })
  }

  setLinks(links: Link[]): Promise<void> {
    return this.memory.set({ links: links.slice(-MAX_LINKS) })
  }

  draft(): Promise<Draft | null> {
    return this.one(this.memory, 'draft', { label: 'string', short: 'boolean', domainId: 'number?', site: 'string', host: 'text?', at: 'number' })
  }

  setDraft(draft: Draft | null): Promise<void> {
    return draft ? this.memory.set({ draft }) : this.memory.remove('draft')
  }

  jotted(): Promise<Record<string, string>> {
    return this.texts(this.memory, 'jotted')
  }

  setJotted(jotted: Record<string, string>): Promise<void> {
    return this.memory.set({ jotted })
  }

  swaps(): Promise<Swap[]> {
    return this.many(this.disk, 'swaps', { former: 'number', fresh: 'number' })
  }

  setSwaps(swaps: Swap[]): Promise<void> {
    return this.disk.set({ swaps })
  }

  recognised(): Promise<Record<string, string>> {
    return this.texts(this.disk, 'recognised')
  }

  setRecognised(recognised: Record<string, string>): Promise<void> {
    return this.disk.set({ recognised })
  }

  async alerted(): Promise<Record<string, string> | null> {
    return await this.raw(this.disk, 'alerted') === null ? null : this.texts(this.disk, 'alerted')
  }

  setAlerted(alerted: Record<string, string>): Promise<void> {
    return this.disk.set({ alerted })
  }

  async hushed(): Promise<string[]> {
    const value = await this.raw(this.memory, 'hushed')
    return Array.isArray(value) ? value.filter(site => typeof site === 'string' && normalizeHost(site) === site) : []
  }

  setHushed(hushed: string[]): Promise<void> {
    return this.memory.set({ hushed })
  }

  batch(): Promise<Batch | null> {
    return this.one<Batch>(this.memory, 'batch', { gesture: 'string', ids: 'list', done: 'list', running: 'boolean', error: 'text?' }, batch => numbers(batch.ids) && numbers(batch.done))
  }

  setBatch(batch: Batch | null): Promise<void> {
    return batch ? this.memory.set({ batch }) : this.memory.remove('batch')
  }

  async domainLost(): Promise<boolean> {
    return await this.raw(this.disk, 'domainLost') === true
  }

  setDomainLost(domainLost: boolean): Promise<void> {
    return this.disk.set({ domainLost })
  }

  async forget(ended: boolean): Promise<void> {
    await this.vault.remove(['session', 'pending'])
    await this.disk.remove(['linkedAt', 'recents', 'swaps', 'domainLost', 'recognised', 'alerted'])
    await this.memory.remove(['snapshot', 'doubts', 'fresh', 'links', 'draft', 'jotted', 'batch', 'hushed'])
    const settings = await this.settings()
    if (!ended && settings.domainId !== null) await this.setSettings({ ...settings, domainId: null })
    await this.disk.set({ ended })
  }
}
