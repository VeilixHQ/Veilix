import { Api, type Fetcher, type NewAlias } from '../lib/api.ts'
import { forSite, matchesQuery, needsCheck, sortAliases } from '../lib/aliases.ts'
import { MAX_RECENTS, MAX_SITES, SEARCH_RESULTS, PENDING_LIFETIME_MS, REGENERATE_WINDOW_MS, STALE_AFTER_MS } from '../lib/config.ts'
import { UNCERTAIN, VeilixError, codeOf } from '../lib/errors.ts'
import { DEFAULTS, readSettings } from '../lib/settings.ts'
import { belongsTo, displaySite, hostFromInput } from '../lib/sites.ts'
import { createToken, fingerprint } from '../lib/token.ts'
import type { Alias, Batch, Choice, Created, Draft, ErrorCode, Gesture, Overview, Recent, SessionState, Settings, Snapshot } from '../lib/types.ts'
import type { Fresh, Pending, Store } from './store.ts'

export type Events = {
  ended(): void
  leaked(): void
  changed(): void
}

const REFUSED_MS = 30 * 86_400_000
const DOUBT_MS = 30 * 60_000
const LATE_MS = 2 * 60_000
const DOUBT_TOLERANCE_MS = 5 * 60_000

function createdNear(alias: Alias, moment: number): boolean {
  if (!alias.createdAt) return true
  const zoned = /(Z|[+-]\d\d:\d\d)$/.test(alias.createdAt) ? alias.createdAt : `${alias.createdAt}Z`
  return Math.abs(Date.parse(zoned) - moment) < DOUBT_TOLERANCE_MS
}

const wishOf = (choice?: Choice): string => (choice ? JSON.stringify([choice.label.trim(), choice.short, choice.domainId]) : '')

const counted = (aliases: Alias[]): number => aliases.filter(alias => alias.status !== 'disabled').length

function withAliases(snapshot: Snapshot, aliases: Alias[]): Snapshot {
  const { account } = snapshot
  return { ...snapshot, aliases, account: account && { ...account, used: Math.max(0, account.used + counted(aliases) - counted(snapshot.aliases)) } }
}

function line(): <T>(task: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve()
  return task => {
    const result = last.then(task)
    last = result.catch(() => undefined)
    return result
  }
}

export class Service {
  private readonly store: Store
  private readonly send: Fetcher | undefined
  private readonly events: Events
  private readonly now: () => number
  private readonly secret: boolean
  private offering: Promise<string> | null = null
  private syncing: Promise<Snapshot> | null = null
  private readonly linking = line()
  private readonly joining = line()
  private readonly closing = line()
  private readonly settling = line()
  private readonly freshening = line()
  private problem: ErrorCode | null = null
  private working = false
  private skew = 0
  private halted = false
  private readonly creating = new Map<string, Promise<Created>>()

  constructor(store: Store, events: Events, send?: Fetcher, now: () => number = Date.now, secret = false) {
    this.secret = secret
    this.store = store
    this.events = events
    this.send = send
    this.now = now
  }

  private async call<T>(action: (api: Api) => Promise<T>): Promise<T> {
    const session = await this.store.session()
    if (!session) throw new VeilixError(await this.store.ended() ? 'expired' : 'signed-out')
    try {
      const api = new Api(session.token, this.send)
      const value = await action(api)
      if (api.clock !== null) this.skew = api.clock - this.now()
      return value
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
    if (await this.awaited()) return 'pending'
    return await this.store.ended() ? 'expired' : 'signed-out'
  }

  private async awaited(): Promise<Pending | null> {
    const pending = await this.store.pending()
    return pending && !pending.withdrawn && this.now() - pending.createdAt < PENDING_LIFETIME_MS ? pending : null
  }

  offer(): Promise<string> {
    this.offering ??= this.propose().finally(() => { this.offering = null })
    return this.offering
  }

  private async propose(): Promise<string> {
    const current = await this.awaited()
    if (current) return current.hash
    const token = createToken()
    const hash = await fingerprint(token)
    await this.store.setPending({ token, hash, createdAt: this.now() })
    return hash
  }

  private release(token: string): Promise<boolean> {
    return new Api(token, this.send).close().then(() => true, error => codeOf(error) === 'expired')
  }

  private async refuse(token: string): Promise<void> {
    await this.closing(async () => this.store.setClosing([...(await this.store.closing()).filter(item => item.token !== token), { token, since: this.now() }]))
    this.events.changed()
    void this.settle()
  }

  async owing(): Promise<boolean> {
    return (await this.store.closing()).length > 0
  }

  settle(): Promise<void> {
    return this.settling(async () => {
      const refused = await this.store.closing()
      if (!refused.length) return
      for (const { token, since } of refused) {
        const settled = token === (await this.store.session())?.token || await this.release(token) || this.now() - since > REFUSED_MS
        if (settled) await this.closing(async () => this.store.setClosing((await this.store.closing()).filter(item => item.token !== token)))
      }
      this.events.changed()
    })
  }

  async withdraw(): Promise<void> {
    const pending = await this.joining(async () => {
      const waiting = await this.store.pending()
      if (waiting) await this.store.setPending({ ...waiting, withdrawn: true })
      return waiting
    })
    if (pending) await this.refuse(pending.token)
  }

  private async join(pending: Pending): Promise<'opened' | 'known' | 'refused'> {
    if ((await this.store.session())?.token === pending.token) return 'known'
    const current = await this.store.pending()
    if ((await this.awaited())?.hash === pending.hash) {
      await this.store.setSession({ token: pending.token, connectedAt: this.now() })
      await this.store.dropPending()
      return 'opened'
    }
    if (current?.hash === pending.hash) await this.store.dropPending()
    return 'refused'
  }

  async confirmConnection(): Promise<void> {
    const pending = await this.store.pending()
    if (!pending) {
      if (await this.store.session()) return
      throw new VeilixError('signed-out')
    }
    if (await this.awaited()) await new Api(pending.token, this.send).account()
    const outcome = await this.joining(() => this.join(pending))
    if (outcome === 'known') return
    if (outcome === 'refused') {
      await this.refuse(pending.token)
      throw new VeilixError('signed-out')
    }
    this.events.changed()
    await this.sync().catch(() => undefined)
  }

  async disconnect(): Promise<boolean> {
    const session = await this.store.session()
    await this.store.forget(false)
    this.problem = null
    this.events.changed()
    void this.settle()
    if (!session) return true
    return this.release(session.token)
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
        api.domains().catch(() => null),
      ]))
      if ((await this.store.session())?.token !== token) throw new VeilixError('signed-out')
      const snapshot = { aliases, account, domains: domains ?? previous?.domains ?? [], syncedAt: this.now() }
      await this.store.setSnapshot(snapshot)
      const { domainId } = await this.store.settings()
      if (domains && domainId !== null && !domains.some(domain => domain.id === domainId)) await this.dropDomain(domainId)
      this.problem = null
      await this.alert(aliases)
      return snapshot
    } catch (error) {
      this.problem = codeOf(error)
      throw error
    }
  }

  private async alert(aliases: Alias[]): Promise<void> {
    const seen = await this.store.alerted()
    const current = Object.fromEntries(aliases.filter(needsCheck).map(alias => [alias.id, alias.leakAt!]))
    if (JSON.stringify(seen) === JSON.stringify(current)) return
    await this.store.setAlerted(current)
    if (seen && Object.entries(current).some(([id, at]) => seen[id] !== at)) this.events.leaked()
  }

  private async dropDomain(id: number): Promise<void> {
    const [snapshot, settings] = await Promise.all([this.store.snapshot(), this.store.settings()])
    if (snapshot) await this.store.setSnapshot({ ...snapshot, domains: snapshot.domains.filter(domain => domain.id !== id) })
    if (settings.domainId !== id) return
    await this.store.setSettings({ ...settings, domainId: null })
    await this.store.setDomainLost(true)
    this.events.changed()
  }

  private async recentEnough(age = STALE_AFTER_MS): Promise<Snapshot> {
    const snapshot = await this.store.snapshot()
    return snapshot && this.now() - snapshot.syncedAt < age ? snapshot : this.sync()
  }

  known(): Promise<Snapshot | null> {
    return this.store.snapshot()
  }

  async refresh(age = STALE_AFTER_MS): Promise<Snapshot | null> {
    try {
      return await this.recentEnough(age)
    } catch {
      return this.store.snapshot()
    }
  }

  async overview(host: string | null, sync: boolean, permitted: boolean, secret = this.secret): Promise<Overview> {
    let snapshot = await this.store.snapshot()
    if (sync && await this.store.session()) {
      try {
        snapshot = await this.sync()
      } catch {
        snapshot = await this.store.snapshot()
      }
    }
    const session = await this.sessionState()
    const swaps = (await this.store.swaps()).filter(({ former, fresh }) => snapshot?.aliases.some(alias => alias.id === former && alias.status !== 'disabled') && snapshot.aliases.some(alias => alias.id === fresh))
    const recognised = await this.store.recognised()
    return {
      session,
      permitted,
      site: host ? displaySite(host, snapshot?.aliases.flatMap(alias => alias.sites)) : null,
      snapshot,
      recents: await this.store.recents(),
      settings: await this.store.settings(),
      problem: session === 'connected' ? this.problem : null,
      draft: secret ? null : await this.store.draft(),
      jotted: secret ? {} : await this.store.jotted(),
      hint: null,
      swaps,
      domainLost: await this.store.domainLost(),
      device: null,
      since: (await this.store.session())?.connectedAt ?? null,
      batch: await this.progress(),
      recognised: snapshot?.aliases.filter(alias => alias.leakAt !== null && recognised[alias.id] === alias.leakAt).map(alias => alias.id) ?? [],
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

  async search(query: string, all = false): Promise<Alias[]> {
    const snapshot = await this.recentEnough().catch(async error => await this.store.snapshot() ?? Promise.reject(error))
    const { aliases } = (await this.calm(snapshot))!
    const usable = aliases.filter(alias => (alias.status === 'active' || (all && alias.status === 'disabled')) && matchesQuery(alias, query))
    return sortAliases(usable, 'used', await this.store.recents()).slice(0, SEARCH_RESULTS)
  }

  async generate(site: string, choice: Choice, former: number | null = null, secret = this.secret): Promise<Created> {
    const host = hostFromInput(site)
    if (site.trim() && !host) throw new VeilixError('site')
    const created = await this.create(host, true, choice, secret)
    if (former !== null && former !== created.alias.id) await this.startSwap(former, created.alias.id)
    return created
  }

  async calm(snapshot: Snapshot | null): Promise<Snapshot | null> {
    const recognised = await this.store.recognised()
    return snapshot && { ...snapshot, aliases: snapshot.aliases.map(alias => (alias.leakAt !== null && recognised[alias.id] === alias.leakAt ? { ...alias, leakAt: null } : alias)) }
  }

  async judge(id: number, known: boolean): Promise<void> {
    const aliases = (await this.store.snapshot())?.aliases ?? []
    const kept = Object.entries(await this.store.recognised()).filter(([key, at]) => key !== String(id) && aliases.some(alias => String(alias.id) === key && alias.leakAt === at))
    const leakAt = aliases.find(alias => alias.id === id)?.leakAt
    await this.store.setRecognised(Object.fromEntries(known && leakAt ? [...kept, [id, leakAt]] : kept))
  }

  async startSwap(former: number, fresh: number): Promise<void> {
    await this.endSwap(former)
    await this.store.setSwaps([...await this.store.swaps(), { former, fresh }])
  }

  async endSwap(former: number): Promise<void> {
    await this.store.setSwaps((await this.store.swaps()).filter(swap => swap.former !== former))
  }

  create(host: string | null, another: boolean, choice?: Choice, secret = this.secret): Promise<Created> {
    const key = host ?? ''
    const running = this.creating.get(key)
    if (running) return running
    const task = this.createOnce(host, another, secret, choice).finally(() => { this.creating.delete(key) })
    this.creating.set(key, task)
    return task
  }

  private async createOnce(host: string | null, another: boolean, secret: boolean, choice?: Choice): Promise<Created> {
    const wish = wishOf(choice)
    const recovered = await this.settleDoubt(host, wish, secret)
    if (recovered) return recovered
    const before = another ? await this.recentEnough() : await this.sync()
    const existing = another ? undefined : forSite(before.aliases, host).find(alias => alias.status !== 'disabled')
    if (existing) return { alias: existing, reused: true, regenerable: false }
    const known = before.aliases.map(alias => alias.id)
    try {
      return await this.created(await this.call(async api => api.create(await this.draft(host, choice))), secret)
    } catch (error) {
      const used = choice ? choice.domainId : (await this.store.settings()).domainId
      if (codeOf(error) === 'domain' && used !== null) await this.dropDomain(used)
      if (!UNCERTAIN.has(codeOf(error))) throw error
      await this.store.setDoubts([...(await this.store.doubts()).filter(doubt => doubt.host !== host || doubt.wish !== wish), { host, known, wish, at: this.now() }])
      const found = await this.settleDoubt(host, wish, secret)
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

  private async created(alias: Alias, secret: boolean): Promise<Created> {
    await this.keep(alias)
    await this.remember(alias.id, 'created', secret)
    await this.freshen(fresh => [...fresh.filter(item => this.now() - item.at < REGENERATE_WINDOW_MS), { id: alias.id, at: this.now() }])
    await this.store.setDoubts((await this.store.doubts()).map(doubt => ({ ...doubt, known: [...doubt.known, alias.id] })))
    return { alias, reused: false, regenerable: true }
  }

  private async settleDoubt(host: string | null, wish: string, secret: boolean): Promise<Created | null> {
    const doubts = (await this.store.doubts()).filter(item => this.now() - item.at < DOUBT_MS)
    const doubt = doubts.find(item => item.host === host && item.wish === wish)
    if (!doubt) return null
    let snapshot: Snapshot
    try {
      await this.syncing?.catch(() => undefined)
      snapshot = await this.sync()
    } catch {
      throw new VeilixError('uncertain')
    }
    const found = snapshot.aliases.find(alias => !doubt.known.includes(alias.id) && createdNear(alias, doubt.at + this.skew) && (host ? forSite([alias], host).length > 0 : alias.sites.length === 0))
    if (found || this.now() - doubt.at > LATE_MS) await this.store.setDoubts(doubts.filter(item => item !== doubt))
    if (!found) return null
    await this.remember(found.id, 'created', secret)
    return { alias: found, reused: false, regenerable: false }
  }

  private freshen(change: (fresh: Fresh[]) => Fresh[]): Promise<void> {
    return this.freshening(async () => this.store.setFresh(change(await this.store.fresh())))
  }

  private async recentlyCreated() {
    return (await this.store.fresh()).filter(item => this.now() - item.at < REGENERATE_WINDOW_MS)
  }

  async regenerate(id: number, host: string | null, choice?: Choice, secret = this.secret): Promise<Created> {
    const replacement = await this.renew(id, host, choice, secret)
    if (replacement.alias.id === id) return replacement
    const kept = !await this.removeUnused(id, host).catch(() => false)
    await this.freshen(fresh => fresh.filter(item => item.id !== id))
    return { ...replacement, kept }
  }

  async take(ids: number[]): Promise<void> {
    await this.freshen(fresh => fresh.map(item => (ids.includes(item.id) ? { ...item, taken: true } : item)))
  }

  async renew(id: number, host: string | null, choice?: Choice, secret = this.secret): Promise<Created> {
    if (!(await this.recentlyCreated()).some(item => item.id === id)) throw new VeilixError('late')
    return this.create(host, true, choice, secret)
  }

  async discard(id: number, host: string | null): Promise<boolean> {
    if (!(await this.recentlyCreated()).some(item => item.id === id)) return false
    const removed = await this.removeUnused(id, host)
    await this.freshen(fresh => fresh.filter(item => item.id !== id))
    return removed
  }

  private async removeUnused(id: number, host: string | null): Promise<boolean> {
    await this.linking(async () => undefined)
    await this.syncing?.catch(() => undefined)
    const alias = (await this.sync()).aliases.find(item => item.id === id)
    if (!alias) return true
    await this.freshening(async () => undefined)
    if ((await this.store.fresh()).some(item => item.id === id && item.taken)) return false
    if (alias.forwarded > 0 || alias.blocked > 0 || !alias.sites.every(site => host !== null && belongsTo(host, site))) return false
    await this.remove(id)
    return true
  }

  used(id: number, host: string | null, secret = this.secret): Promise<Alias> {
    return this.linking(() => this.linkSite(id, host, secret))
  }

  undone(id: number): Promise<void> {
    return this.linking(() => this.unlinkSite(id))
  }

  private async linkSite(id: number, host: string | null, secret: boolean): Promise<Alias> {
    const seen = await this.find(id)
    await this.remember(id, 'used', secret)
    if (!host) return seen
    await this.store.setLinks((await this.store.links()).filter(link => link.id !== id))
    const settled = (alias: Alias): boolean => alias.sites.length >= MAX_SITES || alias.sites.some(site => belongsTo(host, site))
    if (settled(seen)) return seen
    await this.sync()
    const alias = await this.find(id)
    if (settled(alias)) return alias
    const linked = await this.setSites(id, [...alias.sites, host])
    await this.store.setLinks([...await this.store.links(), { id, host }])
    return linked
  }

  private async unlinkSite(id: number): Promise<void> {
    await this.store.setRecents((await this.store.recents()).filter(recent => recent.id !== id || recent.kind !== 'used'))
    const links = await this.store.links()
    const link = links.find(item => item.id === id)
    if (!link) return
    await this.store.setLinks(links.filter(item => item !== link))
    const alias = await this.find(id)
    await this.setSites(id, alias.sites.filter(site => !belongsTo(link.host, site)))
  }

  private async change(id: number, action: (api: Api) => Promise<Alias>): Promise<Alias> {
    try {
      return await this.keep(await this.call(action))
    } catch (error) {
      if (codeOf(error) === 'gone') await this.lose(id)
      throw error
    }
  }

  setActive(id: number, active: boolean): Promise<Alias> {
    return this.change(id, api => api.setActive(id, active))
  }

  setLabel(id: number, label: string): Promise<Alias> {
    return this.change(id, api => api.setLabel(id, label.trim()))
  }

  async setSites(id: number, sites: string[]): Promise<Alias> {
    const hosts = sites.map(hostFromInput)
    if (hosts.includes(null)) throw new VeilixError('site')
    return this.change(id, api => api.setSites(id, hosts as string[]))
  }

  async remove(id: number): Promise<void> {
    try {
      await this.call(api => api.remove(id))
    } catch (error) {
      if (codeOf(error) !== 'gone') throw error
    }
    await this.lose(id)
  }

  private async lose(id: number): Promise<void> {
    await this.syncing?.catch(() => undefined)
    const snapshot = await this.store.snapshot()
    if (snapshot) await this.store.setSnapshot(withAliases(snapshot, snapshot.aliases.filter(alias => alias.id !== id)))
    await this.store.setRecents((await this.store.recents()).filter(recent => recent.id !== id))
  }

  private async progress(): Promise<Batch | null> {
    const batch = await this.store.batch()
    return batch?.running && !this.working ? { ...batch, running: false, error: 'unknown' } : batch
  }

  async batch(gesture: Gesture, ids: number[]): Promise<void> {
    if (this.working || !await this.store.session()) return
    this.working = true
    this.halted = false
    const done: number[] = []
    let error: ErrorCode | null = null
    try {
      await this.store.setBatch({ gesture, ids, done, running: true, error })
      for (const id of ids) {
        if (gesture === 'remove') await this.remove(id)
        else await this.setActive(id, gesture === 'on').catch(failure => { if (codeOf(failure) !== 'gone') throw failure })
        done.push(id)
        if (this.halted || !await this.store.session()) break
        await this.store.setBatch({ gesture, ids, done, running: true, error })
      }
    } catch (failure) {
      error = codeOf(failure)
    }
    this.working = false
    if (await this.store.session()) await this.store.setBatch({ gesture, ids, done, running: false, error })
  }

  halt(): void {
    this.halted = true
  }

  async seen(): Promise<void> {
    if (!this.working) await this.store.setBatch(null)
  }

  private async remember(id: number, kind: Recent['kind'], secret: boolean): Promise<void> {
    if (secret || !(await this.store.settings()).history || !await this.store.session()) return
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
    if ('domainId' in changes) await this.store.setDomainLost(false)
    this.events.changed()
    return settings
  }

  async resetSettings(): Promise<Settings> {
    await this.store.setSettings(DEFAULTS)
    await this.store.setDomainLost(false)
    this.events.changed()
    return DEFAULTS
  }

  async muted(host: string, secret = this.secret): Promise<boolean> {
    const { mutedSites } = await this.store.settings()
    return [...mutedSites, ...(secret ? await this.store.hushed() : [])].some(site => belongsTo(host, site))
  }

  async mute(host: string, secret = this.secret): Promise<void> {
    const site = displaySite(host, (await this.store.snapshot())?.aliases.flatMap(alias => alias.sites))
    if (secret) {
      await this.store.setHushed([...await this.store.hushed(), site])
      return this.events.changed()
    }
    const settings = await this.store.settings()
    await this.saveSettings({ mutedSites: [...settings.mutedSites, site] })
  }

  async unmute(host: string, secret = this.secret): Promise<void> {
    if (secret) await this.store.setHushed((await this.store.hushed()).filter(site => !belongsTo(host, site)))
    const settings = await this.store.settings()
    await this.saveSettings({ mutedSites: settings.mutedSites.filter(site => !belongsTo(host, site)) })
  }

  async saveDraft(draft: Draft | null, secret = this.secret): Promise<void> {
    if (!secret && await this.store.session()) await this.store.setDraft(draft)
  }

  async saveJotted(jotted: Record<string, string>, secret = this.secret): Promise<void> {
    if (!secret && await this.store.session()) await this.store.setJotted(jotted)
  }

  clearHistory(): Promise<void> {
    return this.store.setRecents([])
  }

  async restoreHistory(recents: Recent[]): Promise<void> {
    if (this.secret || !(await this.store.settings()).history || !await this.store.session()) return
    const newer = await this.store.recents()
    await this.store.setRecents([...newer, ...recents.filter(old => !newer.some(item => item.id === old.id && item.kind === old.kind))].slice(0, MAX_RECENTS))
  }
}
