import { readSettings } from '../lib/settings.ts'
import type { Batch, Draft, Recent, Settings, Snapshot, Swap } from '../lib/types.ts'

export type Area = {
  get(key: string): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
  remove(keys: string | string[]): Promise<void>
}

export type Session = { token: string; connectedAt: number }
export type Pending = { token: string; hash: string; createdAt: number }
export type Doubt = { host: string | null; known: number[]; at: number }
export type Fresh = { id: number; at: number }
export type Link = { id: number; host: string }

export class Store {
  private readonly disk: Area
  private readonly memory: Area

  constructor(disk: Area, memory: Area) {
    this.disk = disk
    this.memory = memory
  }

  private async read<T>(area: Area, key: string): Promise<T | null> {
    return ((await area.get(key))[key] as T | undefined) ?? null
  }

  session(): Promise<Session | null> {
    return this.read(this.disk, 'session')
  }

  setSession(session: Session): Promise<void> {
    return this.disk.set({ session, ended: false })
  }

  pending(): Promise<Pending | null> {
    return this.read(this.disk, 'pending')
  }

  setPending(pending: Pending): Promise<void> {
    return this.disk.set({ pending })
  }

  dropPending(): Promise<void> {
    return this.disk.remove('pending')
  }

  async ended(): Promise<boolean> {
    return (await this.read<boolean>(this.disk, 'ended')) === true
  }

  async settings(): Promise<Settings> {
    return readSettings(await this.read(this.disk, 'settings'))
  }

  setSettings(settings: Settings): Promise<void> {
    return this.disk.set({ settings })
  }

  async recents(): Promise<Recent[]> {
    return (await this.read<Recent[]>(this.disk, 'recents')) ?? []
  }

  setRecents(recents: Recent[]): Promise<void> {
    return this.disk.set({ recents })
  }

  snapshot(): Promise<Snapshot | null> {
    return this.read(this.memory, 'snapshot')
  }

  setSnapshot(snapshot: Snapshot): Promise<void> {
    return this.memory.set({ snapshot })
  }

  async doubts(): Promise<Doubt[]> {
    return (await this.read<Doubt[]>(this.memory, 'doubts')) ?? []
  }

  setDoubts(doubts: Doubt[]): Promise<void> {
    return this.memory.set({ doubts })
  }

  async fresh(): Promise<Fresh[]> {
    return (await this.read<Fresh[]>(this.memory, 'fresh')) ?? []
  }

  setFresh(fresh: Fresh[]): Promise<void> {
    return this.memory.set({ fresh })
  }

  link(): Promise<Link | null> {
    return this.read(this.memory, 'link')
  }

  setLink(link: Link | null): Promise<void> {
    return link ? this.memory.set({ link }) : this.memory.remove('link')
  }

  draft(): Promise<Draft | null> {
    return this.read(this.memory, 'draft')
  }

  setDraft(draft: Draft | null): Promise<void> {
    return draft ? this.memory.set({ draft }) : this.memory.remove('draft')
  }

  async jotted(): Promise<Record<string, string>> {
    return (await this.read<Record<string, string>>(this.memory, 'jotted')) ?? {}
  }

  setJotted(jotted: Record<string, string>): Promise<void> {
    return this.memory.set({ jotted })
  }

  async swaps(): Promise<Swap[]> {
    return (await this.read<Swap[]>(this.disk, 'swaps')) ?? []
  }

  setSwaps(swaps: Swap[]): Promise<void> {
    return this.disk.set({ swaps })
  }

  async recognised(): Promise<Record<string, string>> {
    return (await this.read<Record<string, string>>(this.disk, 'recognised')) ?? {}
  }

  setRecognised(recognised: Record<string, string>): Promise<void> {
    return this.disk.set({ recognised })
  }

  batch(): Promise<Batch | null> {
    return this.read(this.memory, 'batch')
  }

  setBatch(batch: Batch | null): Promise<void> {
    return batch ? this.memory.set({ batch }) : this.memory.remove('batch')
  }

  async domainLost(): Promise<boolean> {
    return (await this.read<boolean>(this.disk, 'domainLost')) === true
  }

  setDomainLost(domainLost: boolean): Promise<void> {
    return this.disk.set({ domainLost })
  }

  async forget(ended: boolean): Promise<void> {
    await this.disk.remove(['session', 'pending', 'recents', 'swaps', 'domainLost', 'recognised'])
    await this.memory.remove(['snapshot', 'doubts', 'fresh', 'link', 'draft', 'jotted', 'batch'])
    await this.disk.set({ ended })
  }
}
