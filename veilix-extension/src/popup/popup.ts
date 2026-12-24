import { copy } from '../lib/clipboard.ts'
import { API_URL, SITE_URL } from '../lib/config.ts'
import { button, h, icon, mark } from '../lib/dom.ts'
import { ask, askTab, type Replies, type Request } from '../lib/messages.ts'
import { hostOf } from '../lib/sites.ts'
import { TEXTS, type Texts } from '../lib/texts.ts'
import type { Alias, Choice, Created, ErrorCode, Overview } from '../lib/types.ts'
import { announce, dressWindow } from '../lib/window.ts'
import { PAGE, aliases } from './aliases.ts'
import { detail } from './detail.ts'
import { generate } from './generate.ts'
import { home } from './home.ts'
import { afterMenu, describe, section, warning } from './parts.ts'
import { protection } from './protection.ts'
import { settings } from './settings.ts'
import { TABS, type App, type Form, type Listing, type Made, type Move, type Origin, type Tab, type View } from './state.ts'

const VIEWS: Record<Tab, View> = { home, aliases, generate, protection, settings }
const SYMBOLS = { home: 'home', aliases: 'mail', generate: 'plus', protection: 'shield', settings: 'settings' } as const
const OPEN: Tab[] = ['home', 'settings']
const TYPED = 'input:not([type="checkbox"]):not([type="radio"]), select'

class Window implements App {
  readonly large = document.documentElement.hasAttribute('data-grand')
  data!: Overview
  t: Texts = TEXTS.fr
  host: string | null = null
  fillable = false
  commands: chrome.commands.Command[] = []
  notified = false
  listing: Listing = { query: '', filter: 'all', sort: 'recent', open: false, shown: PAGE }
  busy: Origin | null = null
  made: Made | null = null
  failure: { from: Origin; code: ErrorCode } | null = null
  private draft: Form | null = null
  private tab: Tab = 'home'
  private shown: number | null = null
  private scroll = 0
  private syncing = false
  private tabId: number | null = null
  private readonly top = h('header', { class: 'tete' })
  private readonly body = h('main', { class: 'corps' })
  private readonly nav = h('nav', { class: 'onglets' })

  get form(): Form {
    this.draft ??= { site: this.data.site ?? '', label: '', short: this.data.settings.short, domainId: this.data.settings.domainId }
    return this.draft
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
    this.commands = commands
    this.notified = notified && reply.value.settings.notifications
    this.t = dressWindow(reply.value.settings)
    if (this.draft && (previous?.short !== this.data.settings.short || previous.domainId !== this.data.settings.domainId)) Object.assign(this.draft, { short: this.data.settings.short, domainId: this.data.settings.domainId })
    return true
  }

  async act<T extends Request>(message: T): Promise<Replies[T['type']] | null> {
    const reply = await ask(message)
    if (reply.ok) return reply.value
    announce(this.t.errors[reply.error])
    if (reply.error === 'expired' || reply.error === 'gone') {
      await this.load()
      this.leave()
    }
    return null
  }

  async copy(address: string): Promise<boolean> {
    const done = await copy(address)
    announce(done ? this.t.panel.copied : this.t.panel.copyFailed)
    return done
  }

  async insert(alias: Alias): Promise<void> {
    if (this.tabId === null || !await askTab<boolean>(this.tabId, { type: 'tab:insert', address: alias.address })) return announce(this.t.panel.insertFailed)
    announce(this.t.popup.inserted)
    await ask({ type: 'used', id: alias.id, host: this.host })
  }

  async make(from: Origin, host: string | null, choice: Choice | null, work: () => Promise<{ ok: true; value: Created } | { ok: false; error: ErrorCode }>): Promise<void> {
    if (this.busy) return
    this.busy = from
    this.failure = null
    if (this.made?.from === from) this.made = null
    this.draw()
    const reply = await work()
    this.busy = null
    if (reply.ok) {
      this.made = { value: reply.value, from, host, choice }
      if (from === 'generate') this.form.label = ''
    } else this.failure = { from, code: reply.error }
    await this.load()
    if (this.shown === null && this.tab === from) this.draw(reply.ok ? '.heros .btn' : '.heros .btn, .formulaire .saisie', reply.ok ? 'back' : 'none')
  }

  go(tab: Tab, focus?: string): void {
    if (tab !== this.tab && this.tab !== 'settings') this.failure = null
    this.tab = tab
    this.shown = null
    if (this.large) history.replaceState(null, '', `#${tab}`)
    this.draw(focus, 'tab')
  }

  open(id: number): void {
    this.scroll = this.body.scrollTop
    this.shown = id
    this.draw('.tete .btn', 'forward')
  }

  leave(focus?: string): void {
    const back = this.shown === null ? undefined : `[data-alias="${this.shown}"]`
    this.shown = null
    this.draw(focus ?? back, 'back')
    this.body.scrollTop = this.scroll
  }

  private head(alias: Alias | undefined): Node[] {
    const { popup, status, back } = this.t
    if (alias) return [
      button({ label: back, kind: 'ghost', symbol: 'back', iconOnly: true, act: () => this.leave() }),
      h('h1', { text: describe(alias), tabindex: '-1' }),
      h('span', { class: `etat etat--${alias.status}`, text: status[alias.status] }),
    ]
    const { session, snapshot, problem } = this.data
    const [kind, label] = this.syncing && !snapshot ? ['pending', popup.syncing] : session !== 'connected' ? ['disabled', popup.signedOut] : problem ? ['offline', popup.offline] : ['connected', popup.connected]
    return [
      ...(this.large ? [] : [mark()]),
      h('h1', { text: popup.tabs[this.tab], tabindex: '-1' }),
      h('span', { class: `etat etat--${kind}`, role: 'status', text: label }),
      ...(this.large ? [] : [button({ label: popup.expand, kind: 'ghost', symbol: 'expand', iconOnly: true, act: () => this.expand() })]),
    ]
  }

  private async expand(): Promise<void> {
    await chrome.tabs.create({ url: chrome.runtime.getURL(`options.html#${this.tab}`) })
    window.close()
  }

  private dressNav(): void {
    const { popup } = this.t
    const tabs = this.usable ? TABS : OPEN
    const alerts = this.aliases().filter(alias => alias.leakAt).length
    if ([...this.nav.querySelectorAll('button')].map(item => item.dataset.vue).join() !== tabs.join()) {
      this.nav.replaceChildren(
        ...(this.large ? [h('div', { class: 'onglets__marque' }, mark(), h('span', { text: 'Veilix' }))] : []),
        ...tabs.map(tab => h('button', { 'type': 'button', 'class': 'onglet', 'data-vue': tab, 'on': { click: () => this.go(tab) } }, h('span', { class: 'onglet__icone' }, icon(SYMBOLS[tab])), h('span', { class: 'onglet__nom' }))))
    }
    this.nav.setAttribute('aria-label', popup.sections)
    for (const item of this.nav.querySelectorAll('button')) {
      const tab = item.dataset.vue as Tab
      const alert = tab === 'protection' && alerts > 0
      item.querySelector('.onglet__nom')!.textContent = popup.tabs[tab]
      item.classList.toggle('onglet--alerte', alert)
      if (alert) item.setAttribute('aria-label', `${popup.tabs[tab]}, ${popup.toCheckCount(alerts)}`)
      else item.removeAttribute('aria-label')
      if (tab === this.tab) item.setAttribute('aria-current', 'page')
      else item.removeAttribute('aria-current')
    }
  }

  private gate(): Node[] | null {
    const { popup, panel } = this.t
    const welcome = (title: string, help: string, action: HTMLElement, note?: string) => [h('section', { class: 'heros heros--accueil' }, mark(), h('h2', { text: title }), h('p', { text: help }), action, note ? h('p', { class: 'heros__note', text: note }) : null)]
    const connect = async () => {
      await this.act({ type: 'connect' })
      if (!this.large) window.close()
    }
    const allow = async () => {
      if (!await chrome.permissions.request({ origins: [`${API_URL.replace(/:\d+$/, '')}/*`] })) return
      await this.load(true)
      this.draw()
    }
    if (!this.data.permitted) return welcome(popup.permission, popup.permissionHelp, button({ label: popup.allow, kind: 'primary', block: true, act: allow }))
    if (this.data.session === 'signed-out') return welcome(popup.welcome, popup.welcomeHelp, button({ label: panel.connect, kind: 'primary', block: true, act: connect }), panel.connectHelp)
    if (this.data.session === 'pending') return welcome(popup.pendingTitle, popup.pendingHelp, button({ label: popup.reopen, kind: 'primary', block: true, act: connect }))
    if (this.data.session === 'expired') return welcome(panel.expiredTitle, panel.expiredHelp, button({ label: panel.connect, kind: 'primary', block: true, act: connect }))
    return null
  }

  draw(focus?: string, move: Move = 'none'): void {
    if (!this.usable && !OPEN.includes(this.tab)) this.tab = 'home'
    const alias = this.shown === null ? undefined : this.aliases().find(item => item.id === this.shown)
    if (!alias) this.shown = null
    const active = document.activeElement as HTMLInputElement | null
    const kept = active && active !== document.body && active.id && this.body.contains(active) ? { id: active.id, at: active.matches('input[type="text"], input[type="search"]') ? active.selectionStart : null } : null
    const actions = active && this.body.contains(active) ? active.dataset.actions : undefined
    const { scrollTop } = this.body
    const blocked = this.tab === 'settings' ? null : this.gate()
    const problem = !blocked && !alias && this.tab !== 'settings' && this.data.problem
    this.top.replaceChildren(...this.head(alias))
    this.top.classList.toggle('tete--detail', alias !== undefined)
    this.dressNav()
    const content = h('div', { class: `corps__suite corps__suite--${move}`, 'data-vue': alias ? 'detail' : this.tab },
      problem ? section(null, warning(this.t.errors[problem]), button({ label: this.t.retry, act: () => this.refresh() })) : null,
      ...(blocked ?? (alias ? detail(this, alias) : VIEWS[this.tab](this))))
    this.body.replaceChildren(content)
    this.body.scrollTop = move === 'none' ? scrollTop : 0
    if (this.large) document.title = `${alias ? describe(alias) : this.t.popup.tabs[this.tab]} | Veilix`
    if (focus) document.querySelector<HTMLElement>(focus)?.focus({ preventScroll: move === 'forward' })
    else if (kept) {
      const field = document.getElementById(kept.id) as HTMLInputElement | null
      field?.focus({ preventScroll: true })
      if (field && kept.at !== null) field.setSelectionRange(kept.at, kept.at)
    } else if (actions) this.body.querySelector<HTMLElement>(`[data-actions="${actions}"]`)?.focus({ preventScroll: true })
  }

  async refresh(): Promise<void> {
    this.syncing = true
    this.draw()
    await this.load(true)
    this.syncing = false
    this.settle()
  }

  private settle(): void {
    afterMenu(() => { if (this.shown === null) this.draw() })
  }

  private async returned(): Promise<void> {
    if (document.hidden || this.busy || document.activeElement?.matches(TYPED)) return
    if (await this.load(this.usable)) this.settle()
  }

  private fromHash(): Tab {
    const wanted = location.hash.slice(1)
    return TABS.find(tab => tab === wanted) ?? 'settings'
  }

  async start(): Promise<void> {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    this.tabId = this.large ? null : tab?.id ?? null
    this.host = this.large ? null : hostOf(tab?.url)
    if (this.host === hostOf(SITE_URL)) this.host = null
    if (!await this.load()) return
    if (this.large) this.tab = this.fromHash()
    document.getElementById('application')?.replaceChildren(this.top, this.body, this.nav)
    if (this.tabId !== null && this.host) this.fillable = await askTab<boolean>(this.tabId, { type: 'tab:probe' }) === true
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && ('session' in changes || 'ended' in changes)) void this.load().then(() => this.draw())
    })
    if (this.large) {
      addEventListener('hashchange', () => { if (this.fromHash() !== this.tab) this.go(this.fromHash()) })
      document.addEventListener('visibilitychange', () => { void this.returned() })
    }
    if (this.usable) await this.refresh()
    else this.draw()
  }
}

void new Window().start()
