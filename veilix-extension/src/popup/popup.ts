import { forSite, sortAliases, waits } from '../lib/aliases.ts'
import { copy } from '../lib/clipboard.ts'
import { CLOSED_HOSTS, API_URL, MAX_BATCH, MAX_JOTTED, RESUME_MS, SITE_URL } from '../lib/config.ts'
import { button, h, icon, mark, spinner } from '../lib/dom.ts'
import { ask, keepSecret, askTab, type Placed, type Replies, type Request } from '../lib/messages.ts'
import { released } from '../lib/press.ts'
import { LASTING, remedyFor } from '../lib/remedies.ts'
import { DEFAULTS } from '../lib/settings.ts'
import { hostOf } from '../lib/sites.ts'
import { TEXTS, type Texts } from '../lib/texts.ts'
import type { Alias, Batch, ErrorCode, Gesture, Overview, Topic } from '../lib/types.ts'
import { alarm, announce, dressWindow, externalLink, formatMoment, reversible, revert, tell, turn } from '../lib/window.ts'
import { PAGE, aliases, optionsButton, searchBox, tally } from './aliases.ts'
import { detail } from './detail.ts'
import { generate } from './generate.ts'
import { help } from './help.ts'
import { home } from './home.ts'
import { afterMenu, describe, doubtful, warning } from './parts.ts'
import { protection } from './protection.ts'
import { settings } from './settings.ts'
import { TABS, type App, type Complaint, type Failure, type Form, type Listing, type Made, type Making, type Move, type Origin, type Page, type Tab, type View } from './state.ts'

const VIEWS: Record<Tab, View> = { home, aliases, generate, protection, settings, help }
const SYMBOLS = { home: 'home', aliases: 'at', generate: 'plus', protection: 'shield', settings: 'settings', help: 'help' } as const
const OPEN: Tab[] = ['home', 'settings', 'help']
const FREE: Tab[] = ['settings', 'help']
const SPLIT = '(min-width: 1080px)'
const SEARCHED: Tab[] = ['home', 'aliases']
type Place = { tab: Tab; alias: number | null; source: Tab | null; topic: Topic | null; query: string; filter: Listing['filter']; detour: boolean }

const PACE_MS = 500
const SHORT = 8
const PASSING = ['offline', 'unreachable', 'timeout', 'server', 'rate', 'busy', 'invalid', 'unknown']
const STEPS = '.alias__ouvrir[data-alias], .compte, .coche'
const ARROWS = 'body, h1, main, .onglet, .tete .btn'
const TYPED = 'input:not([type="checkbox"]):not([type="radio"]), select'

function named(element: Element | null): string | null {
  return element?.getAttribute('aria-label') ?? (element?.textContent || null)
}

class Window implements App {
  readonly large = document.documentElement.hasAttribute('data-grand')
  data!: Overview
  t: Texts = TEXTS.fr
  host: string | null = null
  page: Page = null
  commands: chrome.commands.Command[] = []
  notified = false
  listing: Listing = { query: '', filter: 'all', sort: 'recent', open: false, shown: PAGE, picked: null }
  busy: Origin | null = null
  made: Made | null = null
  failure: Failure | null = null
  syncing = false
  former: number | null = null
  topic: Topic | null = null
  source: Tab | null = null
  own = false
  private detour = false
  private aside: { form: Form; former: number | null } | null = null
  private strip: HTMLElement | null = null
  private pace: ReturnType<typeof setTimeout> | undefined
  private ending = false
  private jotted: Map<string, string> | null = null
  private draftHost: string | null = null
  private origin: Tab = 'home'
  private originAlias: number | null = null
  private spare: Made | null = null
  private draft: Form | null = null
  tab: Tab = 'home'
  private shown: number | null = null
  private askRemoval = false
  private scroll = 0
  private typing = false
  private tabId: number | null = null
  private readonly top = h('header', { class: 'tete' })
  private readonly body = h('main', { class: 'corps' })
  private readonly nav = h('nav', { class: 'onglets' })
  private readonly wide = matchMedia(SPLIT)
  private readonly gutters = new ResizeObserver(() => this.fit())
  private readonly search = h('input', { id: 'recherche', class: 'saisie', type: 'search', maxlength: 100, autocomplete: 'off', spellcheck: 'false', on: { input: () => this.type() } })

  get fillable(): boolean {
    return this.page === 'field'
  }

  get offline(): boolean {
    return this.data.problem === 'offline' || this.data.problem === 'unreachable'
  }

  get working(): boolean {
    return this.data.batch?.running === true
  }

  recognised(alias: Alias): boolean {
    return this.data.recognised.includes(alias.id)
  }

  get removing(): boolean {
    return this.askRemoval
  }

  private fit(): void {
    for (const area of [this.body, ...this.body.querySelectorAll<HTMLElement>('.volet')]) area.style.setProperty('--barre', `${area.offsetWidth - area.clientWidth}px`)
  }

  private get split(): boolean {
    return this.large && this.wide.matches && this.tab === 'aliases' && this.usable && this.aliases().length > 0
  }

  private current(): Alias | undefined {
    const all = this.aliases()
    return all.find(item => item.id === this.shown) ?? (this.split ? sortAliases(all, this.listing.sort, this.data.recents)[0] : undefined)
  }

  beside(id: number): boolean {
    return this.split && this.current()?.id === id
  }

  get form(): Form {
    const { draft, settings, site } = this.data
    if (!this.draft && draft && (this.large || draft.host === this.host)) {
      const { host, at: _, former, ...form } = draft
      this.draftHost = host
      this.former = former
      this.draft = form
    }
    this.draft ??= { site: site ?? '', label: '', short: settings.short, domainId: settings.domainId }
    return this.draft
  }

  jot(): void {
    void ask({ type: 'draft:save', draft: { ...this.form, former: this.former, host: this.large ? this.draftHost : this.host, at: Date.now() } })
  }

  jotting(key: string): string | undefined {
    return this.jotted?.get(key)
  }

  scribble(key: string, text: string | null): void {
    this.jotted ??= new Map()
    if (text === null) this.jotted.delete(key)
    else this.jotted.set(key, text)
    void ask({ type: 'jotted:save', jotted: Object.fromEntries([...this.jotted].slice(-MAX_JOTTED)) })
  }

  compose(former?: Alias): void {
    if (former) {
      if (this.former === null) this.aside = { form: this.form, former: null }
      this.draft = { ...this.form, site: former.sites[0] ?? '', label: former.label ?? '' }
      this.former = former.id
      this.jot()
    }
    this.go('generate', '#nouveau-site')
  }

  get relay(): Alias | undefined {
    return this.tab === 'generate' && !this.made ? this.aliases().find(alias => alias.id === this.former && alias.status !== 'disabled') : undefined
  }

  resign(): void {
    const { former, form, aside } = this
    const alias = this.aliases().find(item => item.id === former)
    const touched = alias && (form.site !== (alias.sites[0] ?? '') || form.label !== (alias.label ?? ''))
    this.former = null
    this.draft = aside?.form ?? null
    this.aside = null
    this.data.draft = null
    if (this.draft) this.jot()
    else void ask({ type: 'draft:save', draft: null })
    if (former === null) return
    this.go('aliases')
    this.open(former)
    if (touched) announce(this.t.popup.resigned, { undo: () => {
      this.aside = { form: this.form, former: null }
      Object.assign(this, { draft: form, former })
      this.jot()
      this.go('generate', '#nouveau-site')
    } })
  }

  help(topic: Topic): void {
    this.go('help', `#aide-${topic} summary`, topic, true)
  }

  private stamp(added: boolean): void {
    if (!this.large) return
    const { tab, shown, source, topic, detour, listing: { query, filter } } = this
    const place: Place = { tab, alias: shown, source, topic, query, filter, detour }
    history[added ? 'pushState' : 'replaceState'](place, '', `#${tab}`)
  }

  private restore({ tab, alias, source, topic, query, filter, detour }: Place): void {
    turn()
    if (tab !== this.tab) this.made = this.spared(tab)
    Object.assign(this.listing, { query, filter, picked: null, shown: PAGE })
    Object.assign(this, { tab, shown: alias, source, topic, detour, failure: null, askRemoval: false })
    this.draw(alias !== null && this.split ? `[data-alias="${alias}"]` : '.tete h1', 'tab')
  }

  private type(): void {
    Object.assign(this.listing, { query: this.search.value, shown: PAGE })
    this.typing = true
    this.draw()
    this.typing = false
    this.body.scrollTop = 0
    this.count()
  }

  private count(): void {
    tell(this.listing.query.trim() || this.listing.filter !== 'all' ? this.t.popup.found(tally(this)) : '')
  }

  reset(): void {
    Object.assign(this.listing, { query: '', filter: 'all', shown: PAGE })
    this.draw('#recherche')
  }

  aliases(): Alias[] {
    return this.data.snapshot?.aliases ?? []
  }

  private get usable(): boolean {
    return this.data.permitted && this.data.session === 'connected'
  }

  async load(sync = false): Promise<boolean> {
    const [reply, commands, notified] = await Promise.all([ask({ type: 'overview', host: this.host, sync }), chrome.commands.getAll(), chrome.permissions.contains({ permissions: ['notifications'] })])
    if (!reply.ok) return false
    const previous = this.data?.settings
    this.data = reply.value
    this.jotted ??= new Map(Object.entries(reply.value.jotted))
    if (!previous) this.listing.sort = reply.value.settings.sort
    this.commands = commands
    this.notified = notified && reply.value.settings.notifications
    this.t = dressWindow(reply.value.settings)
    if (this.draft && (previous?.short !== this.data.settings.short || previous.domainId !== this.data.settings.domainId)) Object.assign(this.draft, { short: this.data.settings.short, domainId: this.data.settings.domainId })
    return true
  }

  async act<T extends Request>(message: T, again?: () => unknown): Promise<Replies[T['type']] | null> {
    const reply = await ask(message)
    if (reply.ok) return reply.value
    await this.complain(reply.error, { again })
    return null
  }

  async complain(code: ErrorCode, { lead, undo, again }: Complaint = {}): Promise<void> {
    const action = again && !LASTING.has(code) && code !== 'expired' && code !== 'signed-out' ? { label: this.t.retry, act: () => { turn(); return again() } } : null
    const show = () => alarm([lead, this.t.errors[code]].filter(Boolean).join(' '), { way: remedyFor(code, this.t), undo, action })
    if (code === 'expired' || code === 'gone') {
      await this.load()
      this.leave()
    }
    show()
  }

  async copy(address: string): Promise<boolean> {
    const done = await copy(address)
    const status = this.aliases().find(alias => alias.address === address)?.status
    const used = done && this.aliases().find(alias => alias.address === address)
    if (used) {
      this.take([used])
      void ask({ type: 'used', id: used.id, host: null })
    }
    if (done) announce(status === 'disabled' ? this.t.popup.copiedDisabled : status === 'pending' ? this.t.popup.copiedPending : this.t.panel.copied, { aside: true })
    else alarm(this.t.panel.copyFailed)
    return done
  }

  async copyAll(aliases: Alias[]): Promise<void> {
    if (!await copy(aliases.map(alias => alias.address).join('\n'))) return alarm(this.t.panel.copyFailed)
    this.take(aliases)
    announce(this.t.popup.copiedMany(aliases.length), { aside: true })
  }

  private take(aliases: Alias[]): void {
    for (let at = 0; at < aliases.length; at += MAX_BATCH) void ask({ type: 'taken', ids: aliases.slice(at, at + MAX_BATCH).map(alias => alias.id) })
    if (!this.made || !aliases.some(alias => alias.id === this.made?.value.alias.id)) return
    this.made.taken = true
    this.body.querySelector('.remplacer')?.remove()
  }

  private picked(): void {
    const text = getSelection()?.toString() ?? ''
    const known = this.made ? [...this.aliases(), this.made.value.alias] : this.aliases()
    const aliases = known.filter(alias => text.includes(alias.address))
    if (aliases.length) this.take(aliases)
  }

  batch(gesture: Gesture, ids: number[]): void {
    if (this.working || !ids.length) return
    turn()
    this.listing.picked = null
    this.ending = false
    this.data.batch = { gesture, ids, done: [], running: true, error: null }
    void ask({ type: 'batch:start', gesture, ids })
    this.draw('.avancement .btn')
  }

  private follow(batch: Batch | null): void {
    const { working } = this
    this.data.batch = batch
    if (!batch) {
      if (working) void this.load().then(() => this.draw())
      return
    }
    if (!batch.running) return void this.conclude(batch)
    if (this.strip) this.progress(batch)
    else this.draw()
    this.pace ??= setTimeout(() => { void this.catchUp() }, PACE_MS)
  }

  private async catchUp(): Promise<void> {
    this.pace = undefined
    await this.load()
    const { batch } = this.data
    if (this.ending || !batch) return
    if (batch.running) void this.settle()
    else await this.conclude(batch)
  }

  private progress({ gesture, ids, done }: Batch): HTMLElement {
    const former = this.strip
    const { popup } = this.t
    const text = popup.progress(popup.working[gesture], Math.min(done.length + 1, ids.length), ids.length)
    const gauge = former?.querySelector<HTMLElement>('.avancement__jauge') ?? h('span', { 'class': 'avancement__jauge', 'aria-hidden': 'true' })
    gauge.style.scale = `${done.length / ids.length} 1`
    if (former) {
      former.querySelector('.avancement__texte')!.textContent = text
      return former
    }
    const halt = button({ label: popup.halt, act: () => {
      halt.disabled = true
      void ask({ type: 'batch:halt' })
    } })
    return this.strip = h('div', { class: 'perime avancement', role: 'status' }, h('p', {}, h('span', { class: 'avancement__texte', text }), h('span', { class: 'perime__date', text: popup.keepsGoing })), ids.length > 1 ? halt : null, gauge)
  }

  private async conclude({ gesture, ids, done, error }: Batch): Promise<void> {
    if (this.ending) return
    this.ending = true
    clearTimeout(this.pace)
    this.pace = undefined
    const held = document.activeElement === document.body || document.activeElement?.closest('.avancement')
    await ask({ type: 'batch:seen' })
    if (gesture === 'remove' && this.made && done.includes(this.made.value.alias.id)) this.made = null
    await this.load()
    this.data.batch = null
    this.strip = null
    this.draw(held ? '.tete h1' : undefined)
    const { popup } = this.t
    const left = ids.filter(id => !done.includes(id))
    const undo = gesture === 'remove' || !done.length ? undefined : () => this.batch(gesture === 'on' ? 'off' : 'on', done)
    const lead = !done.length ? undefined : gesture === 'remove' ? popup.partlyRemoved(done.length, ids.length) : popup.partial(done.length, ids.length, gesture === 'on')
    if (error) return this.complain(error, { lead, undo, again: () => this.batch(gesture, left) })
    announce(gesture === 'remove' ? popup.removedMany(done.length) : popup.many(done.length, gesture === 'on'), { undo })
  }

  reload(): void {
    if (this.tabId !== null) void chrome.tabs.reload(this.tabId).then(() => window.close())
  }

  async insert(alias: Alias, regenerable = false): Promise<void> {
    const { panel, popup } = this.t
    const placed = this.tabId === null ? null : await askTab<Placed>(this.tabId, { type: 'tab:insert', host: this.host, created: { alias, reused: false, regenerable: regenerable && !this.made?.taken } })
    if (placed === 'done') return window.close()
    if (!placed && this.page === 'closed') return alarm(popup.closed)
    if (!placed) return alarm(popup.asleep, { action: { label: popup.reload, act: () => this.reload() } })
    const shorten = placed === 'long' && alias.address.split('@')[0]!.length > SHORT
    if (shorten) return alarm(panel.fieldShort, { action: { label: popup.shorter, act: () => {
      Object.assign(this.form, { short: true, site: this.form.site || (this.data.site ?? '') })
      this.jot()
      this.compose()
    } } })
    alarm({ gone: panel.fieldGone, long: panel.fieldShort, refused: panel.insertFailed }[placed], { action: { label: this.t.panel.copy, act: () => this.copy(alias.address) } })
  }

  async make(making: Making): Promise<void> {
    if (this.busy) return
    const { from, host, choice, work, direct = false, replaced = false } = making
    const previous = this.made
    const former = replaced ? previous?.former ?? null : from === 'generate' ? this.former : null
    this.busy = from
    this.failure = null
    if (!replaced && this.made?.from === from) this.made = null
    this.draw()
    const reply = await work()
    this.busy = null
    if (reply.ok) {
      this.made = { value: reply.value, from, host, choice, replaced, former: former ?? (replaced && reply.value.kept ? previous?.value.alias.id ?? null : null) }
      if (from === 'generate') {
        this.former = null
        this.draft = { site: '', label: '', short: this.form.short, domainId: this.form.domainId }
        await ask({ type: 'draft:save', draft: null })
      }
    } else if (reply.error === 'domain') {
      if (choice) choice.domainId = null
      this.form.domainId = null
    }
    if (!reply.ok && (!replaced || !previous)) this.failure = { from, code: reply.error, again: () => this.make(making) }
    await this.load()
    if (!reply.ok && replaced && previous) void this.complain(reply.error, { again: () => this.make(making) })
    if (this.shown === null && this.tab === from) this.draw(reply.ok ? '[data-resultat] .btn' : '.avis .btn, .bande .btn, .formulaire .btn, .section .btn', reply.ok ? 'back' : 'none')
    if (direct && reply.ok && reply.value.alias.status === 'active') await this.insert(reply.value.alias, reply.value.regenerable)
  }

  go(tab: Tab, focus = tab === 'aliases' ? '#recherche' : undefined, topic: Topic | null = null, detour = false, added = true): void {
    const moving = added && (tab !== this.tab || (this.shown !== null && !this.split))
    if (moving) this.stamp(false)
    if (tab !== this.tab) {
      if (tab === 'help') Object.assign(this, { origin: this.tab, originAlias: this.shown, spare: this.made })
      this.listing.picked = null
      if (!SEARCHED.includes(tab) || !SEARCHED.includes(this.tab)) this.listing.query = ''
      if (tab !== 'aliases') Object.assign(this.listing, { filter: 'all', open: false, shown: PAGE, sort: this.data.settings.sort })
    }
    if (tab !== this.tab && this.tab !== 'settings') this.failure = null
    if (tab !== this.tab) this.made = this.spared(tab)
    turn()
    this.topic = topic
    this.detour = detour
    this.source = null
    this.tab = tab
    this.shown = null
    this.askRemoval = false
    this.stamp(moving)
    this.draw(focus, 'tab')
  }

  private spared(tab: Tab): Made | null {
    return this.tab === 'help' && tab === this.origin ? this.spare : null
  }

  private regain(): void {
    if (this.large) return history.back()
    const alias = this.originAlias
    this.go(this.origin, alias === null ? '.tete h1' : undefined)
    if (alias !== null) this.open(alias)
  }

  open(id: number, removing = false): void {
    if (id !== this.shown) turn()
    const moving = !this.split || this.tab !== 'aliases'
    if (moving) this.stamp(false)
    this.scroll = this.body.scrollTop
    this.shown = id
    this.askRemoval = removing
    if (this.tab === 'aliases') this.source = null
    if (this.large && this.wide.matches && this.tab !== 'aliases') {
      this.source = this.tab
      this.tab = 'aliases'
    }
    this.stamp(moving)
    this.draw(removing ? '.confirmation h2' : this.split ? `[data-alias="${id}"]` : '.tete .btn', this.split ? 'none' : 'forward', !removing)
  }

  leave(focus?: string): void {
    const back = this.shown === null ? undefined : `[data-alias="${this.shown}"]`
    const moving = this.shown !== null && !this.split
    if (moving) this.stamp(false)
    this.shown = null
    this.askRemoval = false
    this.stamp(moving)
    this.draw(focus ?? back, this.split ? 'none' : 'back')
    if (!this.split) this.body.scrollTop = this.scroll
  }

  private head(alias: Alias | undefined): Node[] {
    const { popup, back } = this.t
    const assist = button({ label: popup.tabs.help, kind: 'ghost', symbol: 'help', iconOnly: true, act: () => this.go('help', '.tete h1') })
    const enlarge = button({ label: popup.expand, kind: 'ghost', symbol: 'expand', iconOnly: true, act: () => this.expand() })
    if (alias) return [
      button({ label: back, kind: 'ghost', symbol: 'back', iconOnly: true, act: () => this.leave() }),
      h('h1', { text: describe(alias), tabindex: '-1' }),
      ...(this.large ? [] : [assist, enlarge]),
    ]
    const { relay } = this
    if (relay) return [
      button({ label: back, kind: 'ghost', symbol: 'back', iconOnly: true, act: () => this.resign() }),
      h('h1', { text: popup.replacing(describe(relay)), tabindex: '-1' }),
      ...(this.large ? [] : [assist, enlarge]),
    ]
    if (this.leaving) return [
      button({ label: back, kind: 'ghost', symbol: 'back', iconOnly: true, act: () => this.regain() }),
      h('h1', { text: popup.tabs.help, tabindex: '-1' }),
    ]
    const listed = this.usable && this.aliases().length > 0
    const searched = listed && SEARCHED.includes(this.tab)
    this.search.placeholder = popup.search
    this.search.setAttribute('aria-label', popup.search)
    const title = this.usable || FREE.includes(this.tab) ? popup.tabs[this.tab] : 'Veilix'
    return [
      ...(this.large ? [] : [mark()]),
      h('h1', { class: searched && !this.large ? 'masque' : undefined, text: title, tabindex: '-1' }),
      ...(searched ? [searchBox(this, this.search)] : []),
      ...(searched && this.tab === 'aliases' && !this.large ? [optionsButton(this)] : []),
      ...(this.large ? [] : [assist, enlarge]),
    ]
  }

  private get leaving(): boolean {
    return this.tab === 'help' && (this.detour || !this.large)
  }

  private async expand(): Promise<void> {
    await chrome.tabs.create({ url: chrome.runtime.getURL(`options.html#${this.tab}?${new URLSearchParams({ ...(this.listing.query ? { q: this.listing.query } : {}), ...(this.shown === null ? {} : { alias: String(this.shown) }) })}`.replace(/\?$/, '')) })
    window.close()
  }

  private dressNav(): void {
    const { popup } = this.t
    const tabs: Tab[] = this.usable ? [...TABS] : OPEN.filter(tab => tab !== 'help')
    if (this.large) tabs.push('help')
    const leaks = this.aliases().filter(alias => doubtful(this, alias)).length
    const pending = this.aliases().filter(waits).length
    const alerts = leaks + pending
    if ([...this.nav.querySelectorAll('button')].map(item => item.dataset.vue).join() !== tabs.join()) {
      this.nav.replaceChildren(
        ...(this.large ? [h('div', { class: 'onglets__marque' }, mark(), h('span', { text: 'Veilix' }))] : []),
        ...tabs.map(tab => h('button', { 'type': 'button', 'class': 'onglet', 'data-vue': tab, 'on': { click: () => this.go(tab) } }, icon(SYMBOLS[tab]), h('span', { class: 'onglet__nom' }), h('span', { 'class': 'onglet__compte', 'aria-hidden': 'true' }))))
    }
    this.nav.setAttribute('aria-label', popup.sections)
    for (const item of this.nav.querySelectorAll('button')) {
      const tab = item.dataset.vue as Tab
      const alert = tab === 'protection' && alerts > 0
      item.querySelector('.onglet__nom')!.textContent = popup.tabs[tab]
      if (alert) item.querySelector('.onglet__nom')!.append(h('span', { class: 'masque', text: ` ${popup.alerts(leaks, pending)}` }))
      item.querySelector('.onglet__compte')!.textContent = alert ? String(alerts) : ''
      if (tab === this.tab) item.setAttribute('aria-current', 'page')
      else item.removeAttribute('aria-current')
    }
  }

  private gate(): Node[] | null {
    const { popup, panel } = this.t
    const welcome = (title: string, help: string, label: string, act: () => unknown, after?: HTMLElement) => [h('section', { class: 'bienvenue' }, h('h2', { text: title }), h('p', { class: 'second', text: help }), h('div', { class: 'boutons' }, button({ label, kind: 'primary', act }), after?.matches('.btn') ? after : null), after?.matches('.btn') ? null : after)]
    const connect = async () => {
      await this.act({ type: 'connect' })
      if (!this.large) window.close()
    }
    const allow = async () => {
      if (!await chrome.permissions.request({ origins: [`${API_URL.replace(/:\d+$/, '')}/*`] })) return alarm(popup.permissionDenied)
      await this.load(true)
      this.draw()
    }
    const withdraw = async () => {
      await this.act({ type: 'connect:cancel' })
      await this.load()
      this.draw('.tete h1')
    }
    if (!this.data.permitted) return welcome(popup.permission, popup.permissionHelp, popup.allow, allow)
    if (this.data.session === 'signed-out') return welcome(panel.connectTitle, panel.connectHelp, panel.connect, connect, h('p', { class: 'second' }, `${popup.noAccess} `, externalLink(popup.plans, `${SITE_URL}${this.t.pages.plans}`, popup.newTab, { marked: true })))
    if (this.data.session === 'pending') return welcome(popup.pendingTitle, this.large ? popup.pendingHelpLarge : popup.pendingHelp, popup.reopen, connect, button({ label: popup.withdraw, kind: 'ghost', act: withdraw }))
    if (this.data.session === 'expired') return welcome(panel.expiredTitle, panel.expiredHelp, panel.connect, connect)
    return null
  }

  private state(): Node | null {
    const { problem, snapshot } = this.data
    if (this.syncing && !snapshot) return h('p', { class: 'masque', role: 'status', text: this.t.popup.syncing })
    if (!problem || (this.syncing && !snapshot)) return null
    const again = () => this.refresh()
    if (!snapshot || !PASSING.includes(problem)) return h('div', { class: 'section' }, warning(this, problem, again))
    const { errors, popup, retry } = this.t
    const more = button({ label: retry, act: again })
    more.id = 'reessayer'
    if (this.syncing) more.setAttribute('aria-busy', 'true')
    return h('div', { class: 'perime', role: 'status' }, icon('warn'), h('p', {}, problem === 'offline' ? popup.stale : problem === 'unreachable' ? popup.unreachable : errors[problem], h('span', { class: 'perime__date', text: popup.syncedAt(formatMoment(snapshot.syncedAt)) })), LASTING.has(problem) ? null : more)
  }

  draw(focus?: string, move: Move = 'none', still = move === 'forward'): void {
    if (!this.usable && !OPEN.includes(this.tab)) this.tab = 'home'
    if (this.usable && this.tab === 'generate') void this.form
    const { split } = this
    const alias = this.current()
    if (alias?.id !== this.shown) this.shown = null
    const single = split ? undefined : alias
    const active = document.activeElement as HTMLInputElement | null
    const kept = active && active !== document.body && active.id && active !== this.search && (this.body.contains(active) || this.top.contains(active)) ? { id: active.id, at: active.matches('input[type="text"], input[type="search"]') ? active.selectionStart : null } : null
    const inside = active && (this.body.contains(active) || this.top.contains(active)) ? { alias: active.dataset.alias, actions: active.dataset.actions, tag: active.tagName, name: named(active) } : null
    const chosen = move === 'none' && this.body.contains(getSelection()?.anchorNode ?? null) ? getSelection()!.toString() : ''
    const { scrollTop } = this.body
    const paneTop = this.body.querySelector('.volet')?.scrollTop ?? 0
    const blocked = FREE.includes(this.tab) ? null : this.gate()
    const searching = active === this.search
    if (!this.typing) {
      this.top.replaceChildren(...this.head(single))
      if (this.search.value !== this.listing.query) this.search.value = this.listing.query
    }
    this.top.classList.toggle('tete--detail', single !== undefined || this.leaving || this.relay !== undefined)
    this.dressNav()
    const alert = !blocked && !FREE.includes(this.tab) ? this.state() : null
    const progress = this.usable && this.data.batch?.running ? this.progress(this.data.batch) : null
    const content = split && alias && !blocked
      ? h('div', { 'class': 'volets', 'data-vue': this.tab },
        h('div', { class: 'volet corps__suite' }, progress, alert, ...aliases(this)),
        h('section', { 'class': 'volet volet--fiche corps__suite', 'aria-label': this.t.popup.details(describe(alias)) }, ...detail(this, alias)))
      : h('div', { class: `corps__suite corps__suite--${move}`, 'data-vue': single ? 'detail' : this.tab }, progress, alert, ...(blocked ?? (single ? detail(this, single) : VIEWS[this.tab](this))))
    this.body.replaceChildren(content)
    this.gutters.disconnect()
    for (const part of [content, ...content.querySelectorAll('.volet > *')]) this.gutters.observe(part)
    this.fit()
    this.body.scrollTop = move === 'none' ? scrollTop : 0
    const pane = this.body.querySelector('.volet')
    if (pane && move === 'none') pane.scrollTop = paneTop
    if (this.large) document.title = `${single ? describe(single) : this.t.popup.tabs[this.tab]} | Veilix`
    if (searching && !this.typing && !focus) this.search.focus({ preventScroll: true })
    else if (focus) document.querySelector<HTMLElement>(focus)?.focus({ preventScroll: still })
    else if (kept) {
      const field = document.getElementById(kept.id) as HTMLInputElement | null
      field?.focus({ preventScroll: true })
      if (field && kept.at !== null) field.setSelectionRange(kept.at, kept.at)
    } else if (inside) this.find(inside)?.focus({ preventScroll: true })
    const same = chosen && [...this.body.querySelectorAll('span')].find(part => part.textContent === chosen)
    if (same) getSelection()?.selectAllChildren(same)
  }

  private find({ alias, actions, tag, name }: { alias?: string; actions?: string; tag: string; name: string | null }): HTMLElement | null {
    if (alias) return this.body.querySelector(`[data-alias="${alias}"]`)
    if (actions) return this.body.querySelector(`[data-actions="${actions}"]`)
    return name ? [...document.querySelectorAll<HTMLElement>(`.tete ${tag}, .corps ${tag}`)].find(item => named(item) === name) ?? null : null
  }

  private get signature(): string {
    const { snapshot, ...rest } = this.data
    return JSON.stringify([rest, snapshot && { ...snapshot, syncedAt: 0 }])
  }

  async refresh(): Promise<void> {
    this.syncing = true
    this.top.toggleAttribute('data-synchro', true)
    this.draw()
    const before = this.signature
    await this.load(true)
    this.syncing = false
    this.top.removeAttribute('data-synchro')
    if (this.data.problem || !this.data.snapshot || this.signature !== before) await this.settle()
  }

  private async settle(): Promise<void> {
    await released()
    const card = this.body.querySelector('.volet--fiche')
    const alone = this.shown !== null && !this.split
    const asking = this.body.querySelector('.confirmation') !== null
    const writing = asking || (alone ? document.activeElement?.matches(TYPED) ?? false : card !== null && (card.contains(document.activeElement) || [...card.querySelectorAll<HTMLInputElement>('input[type="text"]')].some(field => field.value !== field.defaultValue)))
    afterMenu(() => { if (!writing) this.draw() })
  }

  private async returned(): Promise<void> {
    if (document.hidden || this.busy || this.working || document.activeElement?.matches(TYPED)) return
    const before = this.signature
    if (await this.load(this.usable) && this.signature !== before) await this.settle()
  }

  private fromHash(): Tab {
    const [wanted] = location.hash.slice(1).split('?')
    return [...TABS, 'help' as const].find(tab => tab === wanted) ?? 'settings'
  }

  private carried(): void {
    const given = new URLSearchParams(location.hash.split('?')[1])
    this.listing.query = (given.get('q') ?? '').slice(0, 100)
    const id = Number(given.get('alias'))
    if (id) this.shown = id
    if (id && this.wide.matches) this.tab = 'aliases'
    this.stamp(false)
  }

  private command(event: KeyboardEvent): void {
    const target = event.target as HTMLElement
    const typed = target.matches('input:not([type="checkbox"]):not([type="radio"]), select')
    const control = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
    const key = event.key.toLowerCase()
    const handled = (): void => event.preventDefault()
    if (event.defaultPrevented || !this.data) return
    if (event.key === 'Escape') {
      const open = target.closest('[data-annulable]') ?? this.body.querySelector('[data-annulable]:not([hidden])')
      if (open) open.dispatchEvent(new Event('cancel'))
      else if (this.shown !== null && !this.split) this.leave()
      else if (this.leaving) this.regain()
      else if (this.relay) this.resign()
      else if (this.source && this.split) this.go(this.source, `[data-alias="${this.shown}"]`)
      else if (this.listing.picked) { this.listing.picked = null; this.draw('#selectionner') }
      else if (this.listing.query) this.reset()
      else if (this.listing.open && this.tab === 'aliases') { this.listing.open = false; this.draw('#options') }
      else if (this.listing.filter !== 'all' && this.tab === 'aliases') this.reset()
      else return
      return handled()
    }
    if (!this.usable) return
    if (control && event.key === 'Enter' && this.fillable) {
      const row = target === this.search ? this.listing.query.trim() ? this.body.querySelector<HTMLElement>('.alias__ouvrir[data-alias]') : null : target
      const alias = target === this.search && !row ? forSite(this.aliases(), this.host).find(item => item.status === 'active' && !this.listing.query.trim()) : this.aliases().find(item => item.address === row?.dataset.adresse && item.status === 'active')
      if (!alias) return
      handled()
      return void this.insert(alias)
    }
    if (event.key === 'Enter' && target === this.search && this.listing.query.trim() && !this.listing.picked) {
      const first = this.body.querySelector<HTMLElement>('.alias__ouvrir[data-alias]')
      if (!first) return
      handled()
      return first.click()
    }
    if ((control && key === 'f' && target !== this.search) || (event.key === '/' && !typed)) {
      if (!this.aliases().length) return
      handled()
      if (this.shown !== null && !this.split) this.leave('#recherche')
      if (SEARCHED.includes(this.tab)) this.search.focus()
      else this.go('aliases')
      return
    }
    if (control && key === 'z' && !typed && reversible()) {
      handled()
      return void revert()
    }
    const { adresse } = target.dataset
    if (control && key === 'c' && adresse && !getSelection()?.toString()) {
      handled()
      return void this.copy(adresse)
    }
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || control) return
    const steps = [...this.body.querySelectorAll<HTMLElement>(STEPS)]
    const at = steps.indexOf(target)
    if (!steps.length || (at < 0 && target !== this.search && !target.matches(ARROWS))) return
    const next = at + (event.key === 'ArrowDown' ? 1 : -1)
    handled()
    if (next < 0) this.search.isConnected && this.search.focus()
    else steps[next]?.focus()
  }

  private stuck(): void {
    this.t = dressWindow(DEFAULTS)
    this.top.replaceChildren(mark(), h('h1', { text: 'Veilix' }))
    this.body.replaceChildren(h('div', { class: 'corps__suite' }, warning(this, 'unknown', () => {
      this.body.replaceChildren(h('div', { class: 'corps__suite' }, spinner(this.t.loading)))
      return this.begin()
    })))
  }

  async start(): Promise<void> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (tab?.incognito) keepSecret()
    this.tabId = this.large ? null : tab?.id ?? null
    this.host = this.large ? null : hostOf(tab?.url)
    this.own = this.host !== null && this.host === hostOf(SITE_URL)
    if (this.own) this.host = null
    document.getElementById('application')?.replaceChildren(this.top, this.body, this.nav)
    document.addEventListener('keydown', event => this.command(event))
    for (const type of ['copy', 'dragstart']) document.addEventListener(type, () => this.picked())
    if (this.large) {
      this.tab = this.fromHash()
      this.carried()
    }
    if (this.tabId !== null && this.host) this.page = ({ true: 'field', false: 'fieldless' } as const)[String(await askTab<boolean>(this.tabId, { type: 'tab:probe' }))] ?? (CLOSED_HOSTS.has(this.host) ? 'closed' : 'asleep')
    await this.begin()
  }

  private resume(): void {
    for (const alias of this.aliases()) {
      const key = `recherche:${alias.id}`
      const since = this.jotting(key)
      if (since === undefined) continue
      this.scribble(key, null)
      if (Date.now() - Number(since) < RESUME_MS && doubtful(this, alias)) Object.assign(this, { tab: 'aliases', shown: alias.id })
    }
  }

  private async begin(): Promise<void> {
    if (!await this.load()) return this.stuck()
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && ['session', 'linkedAt', 'ended'].some(key => key in changes)) void this.load().then(() => this.draw())
      if (area === 'session' && 'batch' in changes) this.follow((changes.batch!.newValue as Batch | undefined) ?? null)
    })
    addEventListener('online', () => { if (this.usable && !this.busy && !this.working) void this.refresh() })
    if (this.large) {
      addEventListener('popstate', event => { event.state ? this.restore(event.state as Place) : this.go(this.fromHash(), undefined, null, false, false) })
      this.wide.addEventListener('change', () => this.draw())
      document.addEventListener('visibilitychange', () => { void this.returned() })
    }
    const { hint, draft } = this.data
    if (this.usable && !this.large && !hint && draft && draft.host === this.host && Date.now() - draft.at < RESUME_MS && (draft.label.trim() || draft.site.trim() !== (this.data.site ?? ''))) this.tab = 'generate'
    if (this.usable && !this.large && !hint) this.resume()
    const { batch } = this.data
    if (batch && !batch.running) void this.conclude(batch)
    if (this.usable) await this.refresh()
    else this.draw()
    if (hint && !this.large) alarm(this.t.popup[hint])
  }
}

void new Window().start()
