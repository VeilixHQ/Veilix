import { needsCheck } from '../lib/aliases.ts'
import { copy } from '../lib/clipboard.ts'
import { ALIAS_DOMAIN, MAX_SITES, SEARCH_RESULTS, SITE_URL } from '../lib/config.ts'
import { address, addressBox, button, copyButton, h, icon, mark, spinner, success } from '../lib/dom.ts'
import type { Delivery, Inserted, Opening, Stake, ToFrame } from '../lib/frame.ts'
import { LASTING, remedyFor } from '../lib/remedies.ts'
import { TEXTS, notMade, type Texts } from '../lib/texts.ts'
import { released } from '../lib/press.ts'
import { resolveTheme } from '../lib/theme.ts'
import type { Alias, Created, ErrorCode, Result, SiteState } from '../lib/types.ts'
import type { Page } from './page.ts'

const SUGGESTED = 3
const SPEAK_MS = 150
const DONE_MS = 8000
const KEYBOARD_MS = 20_000
const CHECK_MS = 2500
const ARM_MS = 1000
export const REMEASURE_MS = 16
const LIMITS: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['quota', 'quota-pro', 'credits', 'rate'])
const FULL: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['quota', 'quota-pro'])
const RECONNECT: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['signed-out', 'expired'])

const pause = (delay: number): Promise<null> => new Promise(resolve => { setTimeout(() => resolve(null), delay) })

function signature(state: SiteState): string {
  return JSON.stringify([state.matches, state.others, state.site])
}

export class Panel {
  private field: number | null = null
  private signing = false
  private host = ''
  private checked = false
  private state: SiteState | null = null
  private turn = 0
  private step = 0
  private light = false
  private shown: Alias | null = null
  private readonly taken = new Set<number>()
  private asked = false
  private hoveredAt = -Infinity
  private hovered = false
  private claiming = false
  private done = false
  private over = false
  private choosing = false
  private preferNew = false
  private byKeyboard = false
  private insertion: number | null = null
  private past: { created: Created; insertion: number } | null = null
  private fading: ReturnType<typeof setTimeout> | undefined
  private measuring: ReturnType<typeof setTimeout> | undefined
  private arming: ReturnType<typeof setTimeout> | undefined
  private readonly page: Page
  private readonly body = h('div', { class: 'panneau__corps' })
  private readonly title = h('p', { class: 'panneau__titre', role: 'status' })
  private readonly dismiss = button({ label: '', kind: 'ghost', symbol: 'close', iconOnly: true, act: () => this.close(true) })
  private readonly tune = button({ label: '', kind: 'ghost', symbol: 'settings', iconOnly: true, act: () => this.page.ask({ type: 'open:settings' }) })
  private readonly previous = button({ label: '', kind: 'ghost', symbol: 'back', iconOnly: true, act: () => this.choosing && !this.body.querySelector('.recherche') ? this.showChoice() : this.showList() })
  private readonly spoken = h('p', { class: 'panneau__annonce', role: 'status' })
  private readonly box = h('div', { class: 'panneau', role: 'dialog', tabindex: '-1' }, this.spoken,
    h('div', { class: 'panneau__tete' }, this.previous, this.title, this.tune, this.dismiss), this.body)

  constructor(page: Page) {
    this.page = page
    for (const type of ['pointerenter', 'pointermove']) this.box.addEventListener(type, () => {
      this.hovered = true
      this.hoveredAt = performance.timeOrigin + performance.now()
    })
    this.box.addEventListener('pointerdown', () => { this.box.dataset.souris = '' })
    this.box.addEventListener('mousedown', event => { if (this.light) event.preventDefault() })
    this.box.addEventListener('keydown', event => {
      if (event.key === 'Tab' || event.key.startsWith('Arrow')) delete this.box.dataset.souris
      if (event.key === 'Escape') {
        event.preventDefault()
        this.close(true)
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') this.walk(event)
    })
    for (const type of ['copy', 'dragstart']) document.addEventListener(type, () => { if (this.shown && getSelection()?.toString().includes(this.shown.address)) this.spare(this.shown) })
    new ResizeObserver(() => this.place()).observe(this.box)
  }

  private spare(alias: Alias): void {
    this.taken.add(alias.id)
    this.body.querySelectorAll('.remplacement').forEach(part => part.remove())
    void this.page.ask({ type: 'site:taken', id: alias.id })
  }

  private renewable({ alias, regenerable }: Created): boolean {
    return regenerable && !this.taken.has(alias.id)
  }

  receive(message: Exclude<ToFrame, { type: 'tell' | 'answer' }>): void {
    switch (message.type) {
      case 'open': return void this.open(message.opening)
      case 'deliver': return this.deliver(message.delivery)
      case 'update': return this.update(message.state)
      case 'enter': return this.enter()
      case 'away': if (message.at > this.hoveredAt) this.hovered = false; return
      case 'close': return this.shut(message.over)
      case 'room': {
        this.box.style.setProperty('--haut', `${message.height}px`)
        this.box.style.setProperty('--place', `${message.below}px`)
      }
    }
  }

  private get opened(): boolean {
    return this.field !== null
  }

  private get inside(): boolean {
    return document.hasFocus() && this.box.contains(document.activeElement)
  }

  private enter(): void {
    delete this.box.dataset.souris
    ;(this.body.querySelector<HTMLElement>('[data-focus]') ?? this.box).focus({ preventScroll: true })
  }

  private walk(event: KeyboardEvent): void {
    const steps = [...this.body.querySelectorAll<HTMLElement>('input[type="search"], button.ligne')]
    const active = document.activeElement as HTMLElement | null
    const at = active ? steps.indexOf(active) : -1
    if (!steps.length || (at < 0 && active !== this.box)) return
    event.preventDefault()
    if (event.key === 'ArrowUp' && at <= 0 && this.light) return this.refocus()
    steps[Math.min(steps.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }

  private speak(text: string): void {
    const { turn, step } = this
    this.spoken.textContent = ''
    setTimeout(() => { if (turn === this.turn && step === this.step) this.spoken.textContent = text }, SPEAK_MS)
  }

  private get texts(): Texts {
    return TEXTS[this.state?.lang ?? 'fr']
  }

  private take({ state, field, returning, host }: Pick<Opening, 'state' | 'field' | 'returning' | 'host'>): void {
    Object.assign(this, { field, host, signing: returning, done: false, checked: false })
    this.update(state)
    if (!this.box.isConnected) document.body.replaceChildren(this.box)
  }

  private async open(opening: Opening): Promise<void> {
    const { state, view, pointer, kept } = opening
    if (pointer) this.box.dataset.souris = ''
    else delete this.box.dataset.souris
    this.insertion = null
    this.take(opening)
    const turn = ++this.turn
    this.asked = view !== 'suggest'
    this.claiming = this.asked
    this.byKeyboard = !pointer
    const { past } = this
    if (view === 'start' && state.session === 'connected' && past !== null && past.insertion === kept) {
      this.insertion = kept
      return this.showInserted(past.created, this.texts.panel.inserted)
    }
    this.preferNew = view === 'new' || state.prefer === 'new'
    if (!this.asked) {
      this.showList()
      return this.speak(this.texts.panel.offered)
    }
    this.spoken.textContent = ''
    this.light = true
    this.wait(this.texts.loading)
    this.box.focus({ preventScroll: true })
    const direct = view === 'start' && state.iconClick === 'direct'
    const instant = state.session === 'connected' && state.known && view !== 'existing' && !direct
    if (instant) this.showList()
    if (state.session === 'connected') {
      const step = this.step
      const fresh = await this.page.ask({ type: 'site:refresh' })
      await released()
      if (turn !== this.turn || (instant && step !== this.step)) return
      if (fresh.ok) this.update(fresh.value)
      if (instant && fresh.ok && fresh.value.session === 'connected' && signature(fresh.value) === signature(state)) return
    }
    if (this.state?.session !== 'connected') return this.showConnect()
    if (view === 'existing') return this.showChoice()
    if (direct) return this.actDirectly()
    this.showList()
  }

  private deliver(delivery: Delivery): void {
    const { created, insertion } = delivery
    this.box.dataset.souris = ''
    this.byKeyboard = false
    this.asked = true
    this.claiming = false
    this.take(delivery)
    this.turn++
    this.insertion = insertion
    void this.associate(created, created.regenerable ? this.texts.panel.created : this.placed(created.alias))
  }

  private async verify(stake: Stake, again: () => void): Promise<boolean> {
    if (this.checked) return true
    const { turn } = this
    const clear = await this.page.clear(stake)
    if (turn !== this.turn) return false
    if (!clear) {
      this.showError('covered', again)
      return false
    }
    this.wait(this.texts.panel.checking)
    const fresh = await Promise.race([this.page.ask({ type: 'site:verify' }), pause(CHECK_MS)])
    if (turn !== this.turn) return false
    this.checked = true
    if (fresh?.ok) this.update(fresh.value)
    if (this.state?.session === 'connected') return true
    this.showConnect()
    return false
  }

  private update(state: SiteState): void {
    this.state = state
    const root = document.documentElement
    root.dataset.theme = resolveTheme(state.theme)
    root.lang = state.lang
    this.box.setAttribute('aria-label', this.texts.panel.title)
    for (const [element, label] of [[this.dismiss, this.texts.close], [this.tune, this.texts.settings], [this.previous, this.texts.back]] as const) {
      element.setAttribute('aria-label', label)
      element.title = label
    }
  }

  private close(focus = false): void {
    if (!this.opened) return
    this.shut(focus)
    this.page.post({ type: 'close', focus })
  }

  private shut(over: boolean): void {
    if (!this.opened) return
    this.over = over
    this.turn++
    clearTimeout(this.fading)
    clearTimeout(this.arming)
    this.field = null
    this.box.remove()
    this.body.replaceChildren()
  }

  private refocus(): void {
    this.page.post({ type: 'refocus' })
  }

  private say(text: string): void {
    this.page.post({ type: 'say', text })
  }

  private place(): void {
    clearTimeout(this.measuring)
    if (!this.opened || !this.box.isConnected) return
    const height = this.box.offsetHeight
    if (!height) {
      this.measuring = setTimeout(() => this.place(), REMEASURE_MS)
      return
    }
    this.page.post({ type: 'shape', height, light: this.light, done: this.done })
    if (!this.claiming) return
    this.claiming = false
    if (!this.box.contains(document.activeElement)) (this.body.querySelector<HTMLElement>('[data-focus]') ?? this.box).focus({ preventScroll: true })
  }

  private show(title: string, ...content: (Node | null)[]): void {
    this.title.textContent = title
    this.previous.hidden = true
    this.done = false
    this.render(false, content)
  }

  private render(light: boolean, content: (Node | null)[]): void {
    this.step++
    this.shown = null
    clearTimeout(this.fading)
    clearTimeout(this.arming)
    this.light = light
    this.box.classList.toggle('panneau--leger', light)
    const { inside } = this
    this.body.style.minHeight = ''
    this.body.replaceChildren(...content.filter(node => node !== null))
    this.place()
    if (inside) (this.body.querySelector<HTMLElement>('[data-focus]') ?? this.box).focus({ preventScroll: true })
  }

  private wait(label: string): void {
    const height = this.body.offsetHeight
    this.over = false
    this.render(this.light, [this.light ? h('div', { class: 'panneau__attente' }, spinner(label), this.closer()) : spinner(label)])
    this.body.style.minHeight = `${height}px`
    this.place()
  }

  private row(alias: Alias, withSites = false): HTMLElement {
    const t = this.texts
    const name = withSites ? alias.label ?? alias.sites[0] ?? null : alias.label
    const state = alias.status === 'pending' ? t.status.pending : alias.status === 'disabled' ? t.panel.disabled : needsCheck(alias) ? t.panel.newSender : null
    const site = withSites && alias.label ? alias.sites[0] ?? null : null
    return this.line(name, alias.address, state, alias.status !== 'disabled' && state !== null, alias.status === 'disabled' && !this.signing ? null : () => this.useExisting(alias), withSites ? null : undefined, site)
  }

  private line(name: string | null, value: string, detail: string | null, alert: boolean, act: (() => unknown) | null, gesture: string | null = this.texts.panel.insertShort, site: string | null = null): HTMLElement {
    const content = h('span', { class: 'ligne__texte' },
      name ? h('span', { class: 'ligne__titre' }, h('span', { class: 'ligne__nom', text: name }), site ? h('span', { class: 'ligne__site', text: site }) : null) : null,
      address(value, 'ligne__adresse'),
      detail ? h('span', { class: alert ? 'ligne__detail ligne__detail--alerte' : 'ligne__detail', text: detail }) : null)
    if (!act) return h('div', { class: 'ligne ligne--inactive' }, content)
    return h('button', { 'type': 'button', 'class': 'ligne', 'aria-label': [name, site, value, detail, this.texts.panel.insertShort].filter(Boolean).join(', '), 'on': { click: event => { if (event.isTrusted && event.detail < 2) void act() } } }, content, gesture ? h('span', { class: 'ligne__geste', text: gesture }) : null)
  }

  private creation(name: string, detail: string, act: () => unknown): HTMLElement {
    return h('button', { 'type': 'button', 'class': 'ligne', 'aria-label': `${name}. ${detail}`, 'on': { click: event => { if (event.isTrusted && event.detail < 2) void act() } } },
      h('span', { class: 'ligne__texte' }, h('span', { class: 'ligne__nom', text: name }), h('span', { class: 'ligne__detail', text: detail })), icon('plus'))
  }

  private fresh(another: boolean): HTMLElement {
    const { state, texts: { panel: t } } = this
    const site = state?.site ?? null
    return this.creation(another ? t.another : t.create, state?.full ? t.limit : site && (another || state?.others) ? t.reserved(site) : t.firstHelp, () => state?.full ? this.confirmFull(another) : this.create(another))
  }

  private showList(notice: string | null = null): void {
    const { state, texts: t } = this
    if (!state) return
    const p = t.panel
    const site = state.site ?? this.host
    const another = state.matches.length > 0
    const usable = state.matches.filter(alias => alias.status !== 'disabled').sort((a, b) => Number(needsCheck(a)) - Number(needsCheck(b)))
    const shown = usable.slice(0, SUGGESTED)
    const known = shown.map(alias => this.line(alias.label, alias.address,
      alias.status === 'pending' ? t.status.pending : needsCheck(alias) ? p.newSender : alias.label ? null : p.usedOn(site),
      alias.status === 'pending' || needsCheck(alias), () => this.useExisting(alias), alias.status === 'pending' ? t.popup.see : undefined))
    const stopped = usable.length || (!this.asked && !this.signing) ? [] : state.matches.slice(0, 1).map(alias => this.row(alias))
    const create = this.fresh(another)
    const safe = shown.filter(alias => !needsCheck(alias)).length
    const rows = this.signing ? [...known, create] : this.preferNew ? [create, ...known] : [...known.slice(0, safe), create, ...known.slice(safe)]
    const lines = [...stopped, ...rows]
    lines.find(line => line.matches('button'))?.setAttribute('data-focus', '')
    this.done = false
    this.choosing = false
    const links = [
      state.others || usable.length > SUGGESTED ? button({ label: p.others, kind: 'ghost', act: () => this.leave(() => this.showChoice()) }) : null,
      state.site ? button({ label: p.mute, kind: 'ghost', act: () => this.mute() }) : null,
    ].filter(link => link !== null)
    this.render(true, [
      notice ? h('p', { class: 'avis avis--attention panneau__avis', role: 'alert' }, icon('warn'), h('span', { text: notice })) : null,
      !notice && state.exposed && shown.length ? h('p', { class: 'avis avis--attention panneau__avis' }, icon('warn'), h('span', { text: p.exposed })) : null,
      h('div', { class: 'lignes' }, ...lines),
      h('div', { class: 'panneau__barre' },
        h('span', { class: 'panneau__signe', title: 'Veilix' }, mark()),
        ...links,
        this.byKeyboard && !this.asked && links.length < 2 ? h('span', { class: 'panneau__marque' }, h('kbd', { text: '↓' }), ` ${p.arrow}`) : null,
        this.closer()),
    ])
  }

  private closer(): HTMLButtonElement {
    return button({ label: this.texts.close, kind: 'ghost', symbol: 'close', iconOnly: true, act: () => this.close(true) })
  }

  private async confirmFull(another: boolean): Promise<void> {
    if (!await this.verify('new', () => { void this.confirmFull(another) })) return
    const full = this.state?.full
    if (full) return this.showError(full, () => this.showList())
    await this.create(another)
  }

  private leave(next: () => void): void {
    this.box.focus({ preventScroll: true })
    next()
  }

  private showConnect(): void {
    const t = this.texts.panel
    const expired = this.state?.session === 'expired'
    const connect = button({ label: t.connect, kind: 'primary', block: true, act: () => { void this.page.ask({ type: 'open:connect' }); this.close() } })
    connect.dataset.focus = ''
    this.show(
      expired ? t.expiredTitle : t.connectTitle,
      h('p', { class: 'panneau__aide', text: expired ? t.expiredHelp : t.connectHelp }),
      h('div', { class: 'actions' }, connect),
    )
  }

  private showChoice(): void {
    const t = this.texts
    const results = h('div', { 'class': 'lignes lignes--defilantes', 'aria-live': 'polite' })
    let latest = 0
    const search = async () => {
      const mine = ++latest
      const found = await this.page.ask({ type: 'site:search', query: field.value.slice(0, 100), all: this.signing })
      if (mine !== latest || !results.isConnected) return
      if (!found.ok) return this.showError(found.error, () => this.showChoice())
      results.replaceChildren(...(found.value.length ? found.value.map(alias => this.row(alias, true)) : [h('p', { class: 'panneau__aide', text: t.panel.noResult })]), ...(found.value.length < SEARCH_RESULTS ? [] : [h('p', { class: 'panneau__aide', text: t.panel.limited(SEARCH_RESULTS) })]))
      this.place()
    }
    const wipe = button({ label: t.popup.clearSearch, kind: 'ghost', symbol: 'close', iconOnly: true, act: () => {
      field.value = ''
      field.focus()
      void search()
    } })
    const field = h('input', { 'type': 'search', 'class': 'saisie', 'data-focus': '', 'placeholder': t.panel.search, 'autocomplete': 'off', 'spellcheck': 'false', 'aria-label': t.panel.search, 'on': { input: () => { void search() } } })
    results.append(spinner(t.loading))
    this.show(
      t.panel.choose,
      h('div', { class: 'recherche' }, icon('search'), field, wipe),
      results,
    )
    this.choosing = true
    this.previous.hidden = false
    void search()
  }

  private way(label: string, href: string, kind: 'primary' | 'secondary'): HTMLElement {
    return h('a', { 'class': `btn btn--${kind} btn--bloc`, 'href': href, 'target': '_blank', 'rel': 'noopener noreferrer', 'aria-label': `${label} (${this.texts.popup.newTab})` }, h('span', { text: label }), icon('external'))
  }

  private showError(error: ErrorCode, again: () => void, held: Created | null = null): void {
    const t = this.texts
    const remedy = remedyFor(error, t)
    const actions = [
      error === 'domain' ? button({ label: t.panel.standard(ALIAS_DOMAIN), kind: 'primary', block: true, act: again }) : null,
      error === 'permission' ? button({ label: t.popup.allow, kind: 'primary', block: true, act: () => { void this.page.ask({ type: 'open:aliases' }); this.close() } }) : null,
      RECONNECT.has(error) ? button({ label: t.panel.connect, kind: 'primary', block: true, act: () => { void this.page.ask({ type: 'open:connect' }); this.close() } }) : null,
      this.state?.others && LIMITS.has(error) ? button({ label: t.panel.existing, kind: 'primary', block: true, act: () => this.showChoice() }) : null,
      FULL.has(error) ? button({ label: t.panel.all, block: true, act: () => { void this.page.ask({ type: 'open:aliases' }); this.close() } }) : null,
      remedy ? this.way(remedy.label, remedy.href, 'secondary') : null,
      LASTING.has(error) || RECONNECT.has(error) ? null : button({ label: t.retry, block: true, act: again }),
      held ? button({ label: t.panel.undo, block: true, act: () => this.revert(held) }) : null,
    ].filter(action => action !== null)
    actions[0]?.setAttribute('data-focus', '')
    this.show(FULL.has(error) ? t.panel.limit : error === 'expired' ? t.panel.expiredTitle : error === 'signed-out' ? t.panel.connectTitle : t.panel.failed, FULL.has(error) ? h('p', { class: 'panneau__aide', role: 'alert', text: t.popup.fullHelp }) : h('p', { class: 'avis avis--erreur', role: 'alert' }, icon('warn'), h('span', { text: t.errors[error] })), held ? h('p', { class: 'panneau__aide', text: t.panel.stillIn }) : null, actions.length ? h('div', { class: 'actions' }, ...actions) : null)
    this.choosing = false
    this.previous.hidden = held !== null || this.state?.session !== 'connected' || RECONNECT.has(error)
  }

  private async actDirectly(): Promise<void> {
    const active = this.state?.matches.filter(alias => alias.status === 'active') ?? []
    const existing = active.find(alias => !needsCheck(alias))
    if (existing && this.state?.exposed) return this.showList()
    if (existing && this.state?.prefer === 'existing') return this.useExisting(existing)
    if (active.length > 0 && !existing || this.signing) return this.showList()
    return this.create(this.state?.prefer === 'new')
  }

  private async useExisting(alias: Alias): Promise<void> {
    const t = this.texts.panel
    const here = this.linked(alias)
    let chosen = alias
    if (!await this.verify(here ? 'own' : 'foreign', () => { void this.useExisting(alias) })) return
    if (here && !this.signing) {
      const now = this.state?.matches.find(item => item.id === alias.id)
      if (now?.status !== 'active' && now?.status !== 'pending') return this.showList(now ? t.stopped : t.unavailable)
      chosen = now
    }
    if (!this.linked(chosen)) return this.confirmForeign(chosen)
    await this.settle(chosen)
  }

  private linked(alias: Alias): boolean {
    return this.state?.matches.some(item => item.id === alias.id) ?? false
  }

  private confirmForeign(alias: Alias): void {
    const t = this.texts.panel
    const site = this.state?.site ?? this.host
    const confirm = button({ label: t.foreignInsert(site), kind: 'primary', block: true, disabled: true, act: () => this.settle(alias) })
    this.show(
      t.foreignAsk,
      h('div', { class: 'boite' }, h('span', { class: 'ligne__texte' }, alias.label ? h('span', { class: 'ligne__nom', text: alias.label }) : null, address(alias.address, 'ligne__adresse'))),
      h('p', { class: 'panneau__aide', text: alias.sites[0] ? t.foreignElsewhere(alias.sites[0], site) : t.foreignUnlinked(site) }),
      h('div', { class: 'actions' }, confirm),
    )
    this.previous.hidden = false
    this.arming = setTimeout(() => {
      confirm.disabled = false
      confirm.dataset.focus = ''
      if (this.inside && document.activeElement === this.box) confirm.focus({ preventScroll: true })
    }, ARM_MS)
  }

  private async settle(chosen: Alias): Promise<void> {
    const t = this.texts.panel
    if (chosen.status === 'pending') {
      this.showResult({ alias: chosen, reused: false, regenerable: false }, t.known(this.state?.site ?? ''))
      this.previous.hidden = false
      return
    }
    await this.fill({ alias: chosen, reused: false, regenerable: false }, this.placed(chosen))
  }

  private placed(alias: Alias): string {
    const { state, texts } = this
    return state?.site && alias.status === 'active' && alias.sites.length < MAX_SITES && !state.matches.some(item => item.id === alias.id) ? texts.panel.linked : texts.panel.inserted
  }

  private async create(another: boolean): Promise<void> {
    const { turn, field } = this
    this.wait(this.texts.panel.creating)
    const reply = await this.page.ask({ type: 'site:create', another })
    if (turn !== this.turn) return this.finish(reply, field, null)
    if (!reply.ok) return this.showError(reply.error, () => { void this.create(another) })
    await this.afterCreation(reply.value)
  }

  private insertable(created: Created): boolean {
    return created.alias.status === 'active' && this.state?.insert !== 'ask'
  }

  private async afterCreation(created: Created): Promise<void> {
    const t = this.texts.panel
    if (!this.insertable(created)) return this.showResult(created, created.reused ? t.known(this.state?.site ?? '') : t.createdOnly)
    await this.fill(created, created.reused ? t.reused : t.created)
  }

  private accept(inserted: Inserted): boolean {
    this.insertion = inserted.placed === 'done' ? inserted.insertion : null
    return this.insertion !== null
  }

  private async finish(reply: Result<Created>, field: number | null, old: number | null): Promise<void> {
    const { panel: t } = this.texts
    if (!reply.ok) return this.say(notMade(this.texts, reply.error))
    const created = reply.value
    if (field === null || this.opened || this.over || !this.insertable(created) || (old !== null && !await this.page.undo(old))) return this.say(t.notInserted)
    const { turn } = this
    const inserted = await this.page.insert(field, created.alias.address, { vacant: old === null })
    const said = old !== null ? t.replaced(true) : created.reused ? t.reused : t.created
    if (turn !== this.turn) return this.conclude(created, inserted, said)
    if (!this.accept(inserted)) return this.say(t.notInserted)
    this.field = field
    this.turn++
    document.body.replaceChildren(this.box)
    this.page.post({ type: 'reopen', field })
    await this.associate(created, said)
  }

  private async regenerate(created: Created): Promise<void> {
    const { turn, field, insertion: old } = this
    const t = this.texts.panel
    this.wait(t.creating)
    const reply = await this.page.ask({ type: 'site:regenerate', id: created.alias.id })
    if (turn !== this.turn) return this.finish(reply, field, old)
    if (!reply.ok) return this.showError(reply.error, () => { void this.regenerate(created) }, this.insertion !== null ? created : null)
    const fresh = reply.value
    const cleared = old === null || await this.page.undo(old)
    const inserted = this.insertable(fresh) && field !== null ? await this.page.insert(field, fresh.alias.address) : null
    if (turn !== this.turn) return this.conclude(fresh, inserted, t.replaced(true))
    if (inserted) this.accept(inserted)
    else this.insertion = null
    const held = field !== null && await this.page.holds(field, created.alias.address)
    const removed = cleared && !held ? await this.page.ask({ type: 'site:discard', id: created.alias.id }) : null
    if (turn !== this.turn) return this.conclude(fresh, inserted, t.replaced(!removed?.ok || !removed.value))
    if (this.insertion !== null) return this.associate(fresh, t.replaced(!removed?.ok || !removed.value))
    this.showResult(fresh, t.createdOnly, inserted)
  }

  private obstacle({ placed }: Inserted): string {
    const { errors, panel: t } = this.texts
    if (placed === 'covered') return errors.covered
    return placed === 'gone' ? t.fieldGone : placed === 'long' ? t.fieldShort : t.insertFailed
  }

  private async fill(created: Created, success: string): Promise<void> {
    const { field, turn } = this
    if (field === null) return
    const foreign = !created.regenerable && !(this.state?.matches.some(alias => alias.id === created.alias.id) ?? false)
    const inserted = await this.page.insert(field, created.alias.address, { foreign })
    if (turn !== this.turn) return this.conclude(created, inserted, success)
    if (inserted.placed === 'covered' && !created.regenerable) return this.showError('covered', () => { void this.fill(created, success) })
    if (!this.accept(inserted)) return this.showResult(created, this.texts.panel.createdOnly, inserted)
    await this.associate(created, success)
  }

  private async conclude(created: Created, inserted: Inserted | null, success: string): Promise<void> {
    const { panel: t } = this.texts
    if (inserted?.placed !== 'done') return created.regenerable ? this.say(t.notInserted) : undefined
    const reply = await this.page.ask({ type: 'site:used', id: created.alias.id })
    this.say(success === t.linked && !reply.ok ? t.unlinked : success)
  }

  private async associate(created: Created, message: string): Promise<void> {
    const t = this.texts.panel
    const linking = message === t.linked
    this.showInserted(created, linking ? t.inserted : message)
    const step = this.step
    const reply = await this.page.ask({ type: 'site:used', id: created.alias.id })
    const dead = !this.signing && (reply.ok ? reply.value.status === 'disabled' : reply.error === 'gone')
    if (dead) {
      const warning = reply.ok ? t.stopped : t.unavailable
      return step === this.step && this.opened ? this.tell(warning, button({ label: t.undo, kind: 'ghost', act: () => this.revert(created) })) : this.say(warning)
    }
    if (!linking) return
    if (step !== this.step || !this.opened) return reply.ok ? undefined : this.say(t.unlinked)
    if (!reply.ok) return this.tell(t.unlinked, button({ label: this.texts.retry, kind: 'ghost', act: () => this.associate(created, message) }), button({ label: t.undo, kind: 'ghost', act: () => this.revert(created) }))
    this.body.querySelector('.fait span')!.textContent = message
    this.fade()
  }

  private showInserted(created: Created, message: string): void {
    const t = this.texts.panel
    const { inside } = this
    const withdraw = button({ label: t.undo, kind: 'ghost', act: () => this.revert(created) })
    const brief = message === t.created
    const renewable = this.renewable(created)
    const renew = button({ label: brief ? t.renew : t.regenerate, name: t.regenerate, kind: 'ghost', act: () => this.regenerate(created) })
    renew.title = this.texts.popup.replaceHelp
    const told = success(message)
    if (brief) told.querySelector('span')!.replaceChildren(t.createdOnly, h('span', { class: 'panneau__annonce', text: message.slice(t.createdOnly.length) }))
    this.done = true
    if (this.insertion !== null) this.past = { created, insertion: this.insertion }
    this.render(true, [
      h('div', { class: 'panneau__fait' }, told, renewable && !brief ? null : withdraw, renewable && brief ? renew : null, this.closer()),
      renewable && !brief ? h('div', { class: 'panneau__barre' }, withdraw, renew) : null,
    ])
    if (inside) this.refocus()
    if (this.byKeyboard) this.speak(t.reach)
    this.fade()
  }

  private fade(): void {
    clearTimeout(this.fading)
    this.fading = setTimeout(() => {
      if (this.hovered || this.inside) this.fade()
      else this.close()
    }, this.byKeyboard ? KEYBOARD_MS : DONE_MS)
  }

  private showResult(created: Created, message: string, inserted: Inserted | null = null): void {
    const t = this.texts.panel
    const { alias } = created
    const problem = inserted && this.obstacle(inserted)
    const control = copyButton(t.copy, t.copied, async () => {
      const done = await copy(alias.address)
      if (done) this.spare(alias)
      if (!done && !this.body.querySelector('.avis--copie')) this.body.querySelector('.boite')?.after(h('p', { class: 'avis avis--erreur avis--copie', role: 'alert' }, icon('warn'), h('span', { text: t.copyFailed })))
      return done
    })
    const pending = alias.status === 'pending'
    const confirm = pending && !problem ? this.way(this.texts.popup.confirmInbox, `${SITE_URL}/dashboard?statut=pending`, 'primary') : null
    const place = problem && inserted?.placed !== 'covered' ? null : button({ label: pending ? t.anyway : t.confirmInsert, kind: pending ? 'secondary' : 'primary', block: true, act: () => this.fill(created, this.placed(alias)) })
    const main = confirm ?? place
    ;(main ?? control).dataset.focus = ''
    const renewal = this.renewable(created) ? h('div', { class: 'actions remplacement' }, button({ label: t.regenerate, kind: 'ghost', block: true, act: () => this.regenerate(created) }), h('p', { class: 'panneau__mention', text: this.texts.popup.replaceHelp })) : null
    this.show(
      message,
      addressBox(alias.address, control),
      problem ? h('p', { class: 'avis avis--erreur', role: 'alert' }, icon('warn'), h('span', { text: problem })) : null,
      pending ? h('p', { class: 'avis avis--attention' }, icon('warn'), h('span', { text: t.pending })) : null,
      main || renewal ? h('div', { class: 'actions' }, confirm, place, renewal) : null,
    )
    this.shown = alias
  }

  private async revert(created: Created): Promise<void> {
    const t = this.texts.panel
    const { turn, field, insertion } = this
    const { alias } = created
    this.insertion = null
    void this.page.ask({ type: 'site:undone', id: alias.id })
    if (insertion !== null) await this.page.undo(insertion)
    const spent = !this.renewable(created) || (field !== null && await this.page.holds(field, alias.address))
    if (turn !== this.turn) return
    const again = this.line(alias.label, alias.address, null, false, () => this.fill(created, t.inserted))
    again.dataset.focus = ''
    this.done = false
    this.render(true, [
      this.told(t.undone),
      h('div', { class: 'lignes' }, again, this.fresh(true)),
      !spent ? h('div', { class: 'panneau__barre' }, button({ label: this.texts.popup.remove, kind: 'retrait', act: () => this.confirmDiscard(created) })) : null,
    ])
  }

  private confirmDiscard(created: Created): void {
    const { panel, popup } = this.texts
    this.tell(panel.discardAsk, button({ label: popup.keep(1), kind: 'ghost', act: () => this.close(true) }), button({ label: popup.removeConfirm, kind: 'retrait', act: () => this.discard(created) }))
  }

  private async discard(created: Created): Promise<void> {
    const { panel } = this.texts
    const turn = this.turn
    this.wait(panel.removing)
    const reply = await this.page.ask({ type: 'site:discard', id: created.alias.id })
    if (turn !== this.turn) return reply.ok ? undefined : this.say(this.texts.errors[reply.error])
    if (!reply.ok) return this.showError(reply.error, () => { void this.discard(created) })
    const another = !reply.value || (this.state?.matches.some(alias => alias.id !== created.alias.id) ?? false)
    this.tell(reply.value ? panel.discarded : panel.kept, button({ label: another ? panel.another : panel.create, kind: 'ghost', act: () => this.create(another) }))
    this.fade()
  }

  private told(text: string): HTMLElement {
    return h('div', { class: 'panneau__fait' }, h('p', { role: 'status', text }), this.closer())
  }

  private tell(text: string, ...actions: (HTMLButtonElement | null)[]): void {
    const ways = actions.filter(action => action !== null)
    ways[0]?.setAttribute('data-focus', '')
    this.render(true, [this.told(text), ways.length ? h('div', { class: 'panneau__barre' }, ...ways) : null])
  }

  private async mute(): Promise<void> {
    const t = this.texts
    const turn = this.turn
    const reply = await this.page.ask({ type: 'site:mute' })
    if (turn !== this.turn) return
    if (!reply.ok) return this.showError(reply.error, () => { void this.mute() })
    this.tell(t.panel.mutedHere(this.state?.site ?? this.host), button({ label: t.undo, kind: 'ghost', act: () => this.unmute() }))
  }

  private async unmute(): Promise<void> {
    const turn = this.turn
    const reply = await this.page.ask({ type: 'site:unmute' })
    if (turn !== this.turn) return
    if (!reply.ok) return this.showError(reply.error, () => { void this.unmute() })
    this.showList()
  }
}
