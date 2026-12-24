import { Api, type Fetcher, type NewAlias } from '../lib/api.ts'
import { forSite, matchesQuery, sortAliases } from '../lib/aliases.ts'
import { MAX_RECENTS, MAX_SITES, PENDING_LIFETIME_MS, REGENERATE_WINDOW_MS, STALE_AFTER_MS } from '../lib/config.ts'
import { UNCERTAIN, VeilixError, codeOf } from '../lib/errors.ts'
import { DEFAULTS, readSettings } from '../lib/settings.ts'
import { belongsTo, displaySite, hostFromInput } from '../lib/sites.ts'
import { createToken, fingerprint } from '../lib/token.ts'
import type { Alias, Choice, Created, ErrorCode, Overview, Recent, SessionState, Settings, Snapshot } from '../lib/types.ts'
import type { Store } from './store.ts'

export type Events = {
  ended(): void
  leaked(): void
  changed(): void
}

const SEARCH_RESULTS = 8
const DOUBT_TOLERANCE_MS = 5 * 60_000

function createdNear(alias: Alias, moment: number): boolean {
  if (!alias.createdAt) return true
  const zoned = /(Z|[+-]\d\d:\d\d)$/.test(alias.createdAt) ? alias.createdAt : `${alias.createdAt}Z`
  return Math.abs(Date.parse(zoned) - moment) < DOUBT_TOLERANCE_MS
}

const counted = (aliases: Alias[]): number => aliases.filter(alias => alias.status !== 'disabled').length

function withAliases(snapshot: Snapshot, aliases: Alias[]): Snapshot {
  const { account } = snapshot
  return { ...snapshot, aliases, account: account && { ...account, used: Math.max(0, account.used + counted(aliases) - counted(snapshot.aliases)) } }
}

export class Service {
  private readonly store: Store
  private readonly send: Fetcher | undefined
  private readonly events: Events
  private readonly now: () => number
  private syncing: Promise<Snapshot> | null = null
  private linking: Promise<unknown> = Promise.resolve()
  private problem: ErrorCode | null = null
  private readonly creating = new Map<string, Promise<Created>>()

  constructor(store: Store, events: Events, send?: Fetcher, now: () => number = Date.now) {
    this.store = store
    this.events = events
    this.send = send
    this.now = now
  }

  private async call<T>(action: (api: Api) => Promise<T>): Promise<T> {
    const session = await this.store.session()
    if (!session) throw new VeilixError(await this.store.ended() ? 'expired' : 'signed-out')
    try {
      return await action(new Api(session.token, this.send))
    } catch (error) {
      if (codeOf(error) === 'expired' && (await this.store.session())?.token === session.token) {
        await this.store.forget(true)
        this.events.ended()
        this.events.changed()
      }
      throw error
    }
  }

  async sessionState(): Promise<SessionState> {
    if (await this.store.session()) return 'connected'
    const pending = await this.store.pending()
    if (pending && this.now() - pending.createdAt < PENDING_LIFETIME_MS) return 'pending'
    return await this.store.ended() ? 'expired' : 'signed-out'
  }

  async offer(): Promise<string> {
    const current = await this.store.pending()
    if (current && this.now() - current.createdAt < PENDING_LIFETIME_MS) return current.hash
    const token = createToken()
    const hash = await fingerprint(token)
    await this.store.setPending({ token, hash, createdAt: this.now() })
    return hash
  }

  async confirmConnection(): Promise<void> {
    const pending = await this.store.pending()
    if (!pending) throw new VeilixError('signed-out')
    await new Api(pending.token, this.send).account()
    await this.store.setSession({ token: pending.token, connectedAt: this.now() })
    await this.store.dropPending()
    this.events.changed()
    await this.sync().catch(() => undefined)
  }

  async disconnect(): Promise<boolean> {
    const session = await this.store.session()
    await this.store.forget(false)
    this.problem = null
    this.events.changed()
    if (!session) return true
    return new Api(session.token, this.send).close().then(() => true, () => false)
  }

  sync(): Promise<Snapshot> {
    this.syncing ??= this.fetchAll().finally(() => { this.syncing = null })
    return this.syncing
  }

  private async fetchAll(): Promise<Snapshot> {
    try {
      const token = (await this.store.session())?.token
      const previous = await this.store.snapshot()
      const [aliases, account, domains] = await this.call(api => Promise.all([
        api.aliases(),
        api.account(),
        api.domains().catch(() => previous?.domains ?? []),
      ]))
      if ((await this.store.session())?.token !== token) throw new VeilixError('signed-out')
      const snapshot = { aliases, account, domains, syncedAt: this.now() }
      await this.store.setSnapshot(snapshot)
      this.problem = null
      if (previous && aliases.some(alias => alias.leakAt && previous.aliases.find(old => old.id === alias.id)?.leakAt === null)) this.events.leaked()
      return snapshot
    } catch (error) {
      this.problem = codeOf(error)
      throw error
    }
  }

  private async recentEnough(): Promise<Snapshot> {
    const snapshot = await this.store.snapshot()
    return snapshot && this.now() - snapshot.syncedAt < STALE_AFTER_MS ? snapshot : this.sync()
  }

  known(): Promise<Snapshot | null> {
    return this.store.snapshot()
  }

  async refresh(): Promise<Snapshot | null> {
    try {
      return await this.recentEnough()
    } catch {
      return this.store.snapshot()
    }
  }

  async overview(host: string | null, sync: boolean, permitted: boolean): Promise<Overview> {
    let snapshot = await this.store.snapshot()
    if (sync && await this.store.session()) {
      try {
        snapshot = await this.sync()
      } catch {
        snapshot = await this.store.snapshot()
      }
    }
    const session = await this.sessionState()
    return {
      session,
      permitted,
      site: host ? displaySite(host, snapshot?.aliases.flatMap(alias => alias.sites)) : null,
      snapshot,
      recents: await this.store.recents(),
      settings: await this.store.settings(),
      problem: session === 'connected' ? this.problem : null,
    }
  }

  private async keep(alias: Alias): Promise<Alias> {
    await this.syncing?.catch(() => undefined)
    const snapshot = await this.store.snapshot()
    if (snapshot) {
      const known = snapshot.aliases.some(item => item.id === alias.id)
      const aliases = known ? snapshot.aliases.map(item => (item.id === alias.id ? alias : item)) : [...snapshot.aliases, alias]
      await this.store.setSnapshot(withAliases(snapshot, aliases))
    }
    return alias
  }

  private async find(id: number): Promise<Alias> {
    const alias = (await this.recentEnough()).aliases.find(item => item.id === id)
    if (!alias) throw new VeilixError('gone')
    return alias
  }

  async search(query: string): Promise<Alias[]> {
    const { aliases } = await this.recentEnough()
    const usable = aliases.filter(alias => alias.status === 'active' && matchesQuery(alias, query))
    return sortAliases(usable, 'used', await this.store.recents()).slice(0, SEARCH_RESULTS)
  }

  async generate(site: string, choice: Choice): Promise<Created> {
    const host = hostFromInput(site)
    if (site.trim() && !host) throw new VeilixError('site')
    return this.create(host, true, choice)
  }

  create(host: string | null, another: boolean, choice?: Choice): Promise<Created> {
    const key = host ?? ''
    const running = this.creating.get(key)
    if (running) return running
    const task = this.createOnce(host, another, choice).finally(() => { this.creating.delete(key) })
    this.creating.set(key, task)
    return task
  }

  private async createOnce(host: string | null, another: boolean, choice?: Choice): Promise<Created> {
    const recovered = await this.settleDoubt(host)
    if (recovered) return recovered
    const before = another ? await this.recentEnough() : await this.sync()
    const existing = another ? undefined : forSite(before.aliases, host).find(alias => alias.status === 'active')
    if (existing) return { alias: existing, reused: true, regenerable: false }
    const known = before.aliases.map(alias => alias.id)
    try {
      return await this.created(await this.call(async api => api.create(await this.draft(host, choice))))
    } catch (error) {
      if (!UNCERTAIN.has(codeOf(error))) throw error
      await this.store.setDoubts([...(await this.store.doubts()).filter(doubt => doubt.host !== host), { host, known, at: this.now() }])
      const found = await this.settleDoubt(host)
      if (found) return found
      throw error
    }
  }

  private async draft(host: string | null, choice?: Choice): Promise<NewAlias> {
    const { short, domainId } = choice ?? await this.store.settings()
    const label = choice?.label.trim()
    return {
      ...(host ? { site: host } : {}),
      ...(label ? { label } : {}),
      ...(short ? { short: true } : {}),
      ...(domainId === null ? {} : { domain_id: domainId }),
    }
  }

  private async created(alias: Alias): Promise<Created> {
    await this.keep(alias)
    await this.remember(alias.id, 'created')
    await this.store.setFresh([...(await this.recentlyCreated()), { id: alias.id, at: this.now() }])
    return { alias, reused: false, regenerable: true }
  }

  private async settleDoubt(host: string | null): Promise<Created | null> {
    const doubts = await this.store.doubts()
    const doubt = doubts.find(item => item.host === host)
    if (!doubt) return null
    let snapshot: Snapshot
    try {
      snapshot = await this.sync()
    } catch {
      throw new VeilixError('uncertain')
    }
    await this.store.setDoubts(doubts.filter(item => item !== doubt))
    const found = snapshot.aliases.find(alias => !doubt.known.includes(alias.id) && createdNear(alias, doubt.at) && (host ? forSite([alias], host).length > 0 : alias.sites.length === 0))
    if (!found) return null
    await this.remember(found.id, 'created')
    return { alias: found, reused: false, regenerable: false }
  }

  private async recentlyCreated() {
    return (await this.store.fresh()).filter(item => this.now() - item.at < REGENERATE_WINDOW_MS)
  }

  async regenerate(id: number, host: string | null, choice?: Choice): Promise<Created> {
    if (!(await this.recentlyCreated()).some(item => item.id === id)) throw new VeilixError('refused')
    const replacement = await this.create(host, true, choice)
    if (replacement.alias.id === id) return replacement
    await this.store.setFresh((await this.store.fresh()).filter(item => item.id !== id))
    await this.removeUnused(id, host).catch(() => undefined)
    return replacement
  }

  private async removeUnused(id: number, host: string | null): Promise<void> {
    await this.linking
    await this.syncing?.catch(() => undefined)
    const alias = (await this.sync()).aliases.find(item => item.id === id)
    if (!alias || alias.forwarded > 0 || alias.blocked > 0) return
    if (alias.sites.every(site => host !== null && belongsTo(host, site))) await this.remove(id)
  }

  private inOrder<T>(task: () => Promise<T>): Promise<T> {
    const result = this.linking.then(task)
    this.linking = result.catch(() => undefined)
    return result
  }

  used(id: number, host: string | null): Promise<Alias> {
    return this.inOrder(() => this.linkSite(id, host))
  }

  undone(id: number): Promise<void> {
    return this.inOrder(() => this.unlinkSite(id))
  }

  private async linkSite(id: number, host: string | null): Promise<Alias> {
    const alias = await this.find(id)
    await this.remember(id, 'used')
    await this.store.setLink(null)
    if (!host || alias.sites.length >= MAX_SITES || alias.sites.some(site => belongsTo(host, site))) return alias
    const linked = await this.setSites(id, [...alias.sites, host])
    await this.store.setLink({ id, host })
    return linked
  }

  private async unlinkSite(id: number): Promise<void> {
    await this.store.setRecents((await this.store.recents()).filter(recent => recent.id !== id || recent.kind !== 'used'))
    const link = await this.store.link()
    if (link?.id !== id) return
    await this.store.setLink(null)
    const alias = await this.find(id)
    await this.setSites(id, alias.sites.filter(site => !belongsTo(link.host, site)))
  }

  async setActive(id: number, active: boolean): Promise<Alias> {
    return this.keep(await this.call(api => api.setActive(id, active)))
  }

  async setLabel(id: number, label: string): Promise<Alias> {
    return this.keep(await this.call(api => api.setLabel(id, label.trim())))
  }

  async setSites(id: number, sites: string[]): Promise<Alias> {
    const hosts = sites.map(hostFromInput)
    if (hosts.includes(null)) throw new VeilixError('site')
    return this.keep(await this.call(api => api.setSites(id, hosts as string[])))
  }

  async remove(id: number): Promise<void> {
    try {
      await this.call(api => api.remove(id))
    } catch (error) {
      if (codeOf(error) !== 'gone') throw error
    }
    await this.syncing?.catch(() => undefined)
    const snapshot = await this.store.snapshot()
    if (snapshot) await this.store.setSnapshot(withAliases(snapshot, snapshot.aliases.filter(alias => alias.id !== id)))
    await this.store.setRecents((await this.store.recents()).filter(recent => recent.id !== id))
  }

  private async remember(id: number, kind: Recent['kind']): Promise<void> {
    if (!(await this.store.settings()).history || !await this.store.session()) return
    const others = (await this.store.recents()).filter(recent => recent.id !== id || recent.kind !== kind)
    await this.store.setRecents([{ id, at: this.now(), kind }, ...others].slice(0, MAX_RECENTS))
  }

  async latest(): Promise<Alias | null> {
    const [snapshot, recents] = await Promise.all([this.refresh(), this.store.recents()])
    if (!snapshot) return null
    const active = snapshot.aliases.filter(alias => alias.status === 'active')
    return sortAliases(active, 'used', recents)[0] ?? null
  }

  settings(): Promise<Settings> {
    return this.store.settings()
  }

  async saveSettings(changes: Partial<Settings>): Promise<Settings> {
    const settings = readSettings({ ...await this.store.settings(), ...changes })
    await this.store.setSettings(settings)
    if (!settings.history) await this.store.setRecents([])
    this.events.changed()
    return settings
  }

  async resetSettings(): Promise<Settings> {
    await this.store.setSettings(DEFAULTS)
    this.events.changed()
    return DEFAULTS
  }

  async mute(host: string): Promise<void> {
    const settings = await this.store.settings()
    await this.saveSettings({ mutedSites: [...settings.mutedSites, displaySite(host)] })
  }

  clearHistory(): Promise<void> {
    return this.store.setRecents([])
  }
}
