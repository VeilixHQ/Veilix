import { copy } from '../lib/clipboard.ts'
import { address, addressBox, button, copyButton, h, icon, mark, spinner, success, tile } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { TEXTS, type Texts } from '../lib/texts.ts'
import { resolveTheme } from '../lib/theme.ts'
import type { Alias, Created, ErrorCode, SiteState } from '../lib/types.ts'
import { loadFonts } from './fonts.ts'
import { insert, undo, type Insertion } from './insert.ts'
import { Surface, parentFor } from './surface.ts'

export type View = 'start' | 'new' | 'existing' | 'suggest'

const WIDTH = 340
const GAP = 6
const SUGGESTED = 3
const LIMITS: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['quota', 'quota-pro', 'credits', 'rate'])
const RECONNECT: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['signed-out', 'expired'])

function signature(state: SiteState): string {
  return JSON.stringify([state.matches, state.others, state.site])
}

export class Panel {
  field: HTMLInputElement | null = null
  returning = false
  private state: SiteState | null = null
  private turn = 0
  private step = 0
  private light = false
  private insertion: Insertion | null = null
  private readonly surface = new Surface('panneau')
  private readonly body = h('div', { class: 'panneau__corps' })
  private readonly title = h('span', { class: 'panneau__titre' })
  private readonly dismiss = button({ label: '', kind: 'ghost', symbol: 'close', iconOnly: true, act: () => this.close(true) })
  private readonly tune = button({ label: '', kind: 'ghost', symbol: 'settings', iconOnly: true, act: () => ask({ type: 'open:settings' }) })
  private readonly box = h('div', { class: 'v panneau', role: 'dialog', tabindex: '-1' },
    h('div', { class: 'panneau__tete' }, mark(), this.title, this.tune, this.dismiss), this.body)

  constructor() {
    this.surface.root.append(this.box)
    this.box.addEventListener('pointerdown', () => { this.box.dataset.souris = '' })
    this.box.addEventListener('mousedown', event => { if (this.light) event.preventDefault() })
    this.box.addEventListener('animationend', () => this.box.classList.remove('panneau--entre'))
    this.box.addEventListener('keydown', event => {
      delete this.box.dataset.souris
      if (event.key === 'Escape') {
        event.preventDefault()
        this.close(true)
      }
    })
    new ResizeObserver(() => this.place()).observe(this.box)
  }

  get opened(): boolean {
    return this.field !== null
  }

  get suggesting(): boolean {
    return this.opened && this.light
  }

  owns(event: Event): boolean {
    return event.composedPath().includes(this.surface.host)
  }

  enter(): void {
    delete this.box.dataset.souris
    ;(this.body.querySelector<HTMLElement>('[data-focus]') ?? this.box).focus({ preventScroll: true })
  }

  private get texts(): Texts {
    return TEXTS[this.state?.lang ?? 'fr']
  }

  async open(field: HTMLInputElement, state: SiteState, view: View, pointer = false): Promise<void> {
    void loadFonts()
    if (pointer) this.box.dataset.souris = ''
    else delete this.box.dataset.souris
    if (!this.opened) this.box.classList.add('panneau--entre')
    this.field = field
    this.insertion = null
    this.update(state)
    this.surface.attach(parentFor(field))
    const turn = ++this.turn
    if (view === 'suggest') {
      this.showSuggestion()
      return
    }
    this.show(spinner(this.texts.loading))
    this.place()
    this.box.focus({ preventScroll: true })
    const direct = view === 'start' && state.iconClick === 'direct'
    const preferNew = view === 'new' || state.prefer === 'new'
    const instant = state.session === 'connected' && state.known && view !== 'existing' && !direct
    if (instant) this.showStart(preferNew)
    if (state.session === 'connected') {
      const step = this.step
      const fresh = await ask({ type: 'site:refresh' })
      if (turn !== this.turn || (instant && step !== this.step)) return
      if (fresh.ok) this.update(fresh.value)
      if (instant && fresh.ok && fresh.value.session === 'connected' && signature(fresh.value) === signature(state)) return
    }
    if (this.state?.session !== 'connected') return this.showConnect()
    if (view === 'existing') return this.showChoice()
    if (direct) return this.actDirectly()
    this.showStart(preferNew)
  }

  update(state: SiteState): void {
    this.state = state
    this.box.dataset.theme = resolveTheme(state.theme)
    this.box.lang = state.lang
    this.box.setAttribute('aria-label', this.texts.panel.title)
    this.title.textContent = this.texts.panel.title
    for (const [element, label] of [[this.dismiss, this.texts.close], [this.tune, this.texts.settings]] as const) {
      element.setAttribute('aria-label', label)
      element.title = label
    }
  }

  close(focusField = false): void {
    if (!this.field) return
    const field = this.field
    this.turn++
    this.field = null
    this.surface.remove()
    this.body.replaceChildren()
    if (!focusField || !field.isConnected) return
    this.refocus(field)
  }

  private refocus(field = this.field): void {
    this.returning = true
    field?.focus({ preventScroll: true })
    this.returning = false
  }

  place(): void {
    if (!this.field) return
    if (!this.field.isConnected) return this.close()
    const box = this.field.getBoundingClientRect()
    const height = this.box.offsetHeight
    const width = Math.min(WIDTH, document.documentElement.clientWidth - 2 * GAP)
    const below = box.bottom + GAP + height <= innerHeight || box.top - GAP - height < 0
    const x = Math.max(GAP, Math.min(box.left, document.documentElement.clientWidth - width - GAP))
    this.surface.place(this.box, x, below ? box.bottom + GAP : box.top - GAP - height)
  }

  private show(...content: (Node | null)[]): void {
    this.render(false, content)
  }

  private render(light: boolean, content: (Node | null)[]): void {
    this.step++
    this.light = light
    this.box.classList.toggle('panneau--leger', light)
    const inside = this.surface.root.activeElement !== null
    if (!content.some(node => node instanceof Element && node.matches('.attente'))) this.body.style.minHeight = ''
    this.body.replaceChildren(...content.filter(node => node !== null))
    this.place()
    if (inside) (this.body.querySelector<HTMLElement>('[data-focus]') ?? this.box).focus({ preventScroll: true })
  }

  private wait(label: string): void {
    this.body.style.minHeight = `${this.body.offsetHeight}px`
    this.render(this.light, [spinner(label)])
  }

  private row(alias: Alias, withSites = false): HTMLElement {
    const t = this.texts
    const name = withSites ? alias.label ?? alias.sites[0] ?? null : null
    const details = [name ? null : alias.label, alias.status === 'active' ? null : alias.status === 'pending' ? t.status.pending : t.panel.disabled].filter(Boolean).join(', ')
    const content = [
      withSites ? tile(name) : null,
      h('span', { class: 'ligne__texte' }, name ? h('span', { class: 'ligne__nom', text: name }) : null, address(alias.address, 'ligne__adresse'), details ? h('span', { class: 'ligne__detail', text: details }) : null),
    ]
    if (alias.status === 'disabled') return h('div', { class: 'ligne ligne--inactive' }, ...content)
    return h('button', { 'type': 'button', 'class': 'ligne', 'aria-label': [t.panel.use(alias.address), name, details].filter(Boolean).join(', '), 'on': { click: event => { if (event.isTrusted) void this.useExisting(alias) } } }, ...content, withSites ? null : h('span', { class: 'ligne__geste', text: t.panel.insertShort }))
  }

  private offer(name: string | HTMLElement, detail: string, label: string, gesture: string, act: () => unknown): HTMLElement {
    return h('button', { 'type': 'button', 'class': 'ligne', 'aria-label': label, 'on': { click: event => { if (event.isTrusted && event.detail < 2) void act() } } },
      h('span', { 'class': 'vignette', 'aria-hidden': 'true' }, mark()),
      h('span', { class: 'ligne__texte' }, typeof name === 'string' ? h('span', { class: 'ligne__nom', text: name }) : name, h('span', { class: 'ligne__detail', text: detail })),
      h('span', { class: 'ligne__geste', text: gesture }))
  }

  private showSuggestion(): void {
    const { state, texts: t } = this
    if (!state) return
    const site = state.site ?? location.hostname
    const usable = state.matches.filter(alias => alias.status !== 'disabled').slice(0, SUGGESTED)
    const another = state.matches.length > 0
    const rows = usable.map(alias => {
      const detail = alias.status === 'pending' ? t.status.pending : alias.label ?? t.panel.usedOn(site)
      return this.offer(address(alias.address, 'ligne__adresse'), detail, `${t.panel.use(alias.address)}, ${detail}`, t.panel.insertShort, () => this.useExisting(alias))
    })
    if (!rows.length || state.prefer === 'new') {
      const name = another ? t.panel.another : t.panel.create
      rows.unshift(this.offer(name, t.panel.reserved(site), `${name}, ${t.panel.reserved(site)}`, t.panel.createShort, () => this.create(another)))
    }
    rows[0]?.setAttribute('data-focus', '')
    const more = usable.length
      ? button({ label: t.panel.more, kind: 'ghost', act: () => this.leave(() => this.showStart()) })
      : state.others ? button({ label: t.panel.otherAlias, kind: 'ghost', act: () => this.leave(() => this.showChoice()) }) : null
    this.render(true, [
      h('div', { class: 'lignes' }, ...rows),
      h('div', { class: 'panneau__barre' }, more, button({ label: t.panel.mute, kind: 'ghost', act: () => this.mute() }), this.closer()),
    ])
  }

  private closer(): HTMLButtonElement {
    return button({ label: this.texts.close, kind: 'ghost', symbol: 'close', iconOnly: true, act: () => this.close(true) })
  }

  private leave(next: () => void): void {
    this.box.focus({ preventScroll: true })
    next()
  }

  private showStart(preferNew = false): void {
    const { state, texts: t } = this
    if (!state) return
    const site = state.site ?? location.hostname
    const usable = state.matches.filter(alias => alias.status !== 'disabled')
    const create = button({ label: state.matches.length ? t.panel.another : t.panel.create, kind: usable.length && !preferNew ? 'secondary' : 'primary', symbol: 'plus', block: true, act: () => this.create(state.matches.length > 0) })
    if (!usable.length || preferNew) create.dataset.focus = ''
    const rows = state.matches.slice(0, SUGGESTED).map(alias => this.row(alias))
    if (usable.length && !preferNew) rows[0]?.setAttribute('data-focus', '')
    this.show(
      h('p', { class: 'panneau__phrase', text: state.matches.length ? t.panel.known(site) : t.panel.none(site) }),
      rows.length ? h('div', { class: 'lignes' }, ...rows) : h('p', { class: 'panneau__aide', text: t.panel.noneHelp }),
      h('div', { class: 'actions' }, create, state.others ? button({ label: t.panel.existing, kind: 'ghost', block: true, act: () => this.showChoice() }) : null),
    )
  }

  private showConnect(): void {
    const t = this.texts.panel
    const expired = this.state?.session === 'expired'
    const connect = button({ label: t.connect, kind: 'primary', block: true, act: () => { void ask({ type: 'open:connect' }); this.close() } })
    connect.dataset.focus = ''
    this.show(
      h('p', { class: 'panneau__phrase', text: expired ? t.expiredTitle : t.connectTitle }),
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
      const found = await ask({ type: 'site:search', query: field.value.slice(0, 100) })
      if (mine !== latest || !results.isConnected) return
      if (!found.ok) return this.showError(found.error, () => this.showChoice())
      results.replaceChildren(...(found.value.length ? found.value.map(alias => this.row(alias, true)) : [h('p', { class: 'panneau__aide', text: t.panel.noResult })]))
      this.place()
    }
    const field = h('input', { 'type': 'search', 'class': 'saisie', 'data-focus': '', 'autocomplete': 'off', 'spellcheck': 'false', 'placeholder': t.panel.search, 'aria-label': t.panel.search, 'on': { input: () => { void search() } } })
    results.append(spinner(t.loading))
    this.show(
      h('div', { class: 'panneau__retour' }, button({ label: t.back, kind: 'ghost', symbol: 'back', iconOnly: true, act: () => this.showStart() }), h('span', { class: 'panneau__phrase', text: t.panel.choose })),
      h('div', { class: 'recherche' }, icon('search'), field),
      results,
    )
    void search()
  }

  private showError(error: ErrorCode, again: () => void): void {
    const t = this.texts
    const action = RECONNECT.has(error)
      ? button({ label: t.panel.connect, kind: 'primary', block: true, act: () => { void ask({ type: 'open:connect' }); this.close() } })
      : button({ label: t.retry, kind: 'secondary', block: true, act: again })
    action.dataset.focus = ''
    this.show(h('p', { class: 'avis avis--erreur', role: 'alert', text: t.errors[error] }), h('div', { class: 'actions' }, action,
      this.state?.others && LIMITS.has(error) ? button({ label: t.panel.existing, kind: 'ghost', block: true, act: () => this.showChoice() }) : null))
  }

  private actDirectly(): Promise<void> {
    const existing = this.state?.matches.find(alias => alias.status === 'active')
    if (existing && this.state?.prefer === 'existing') return this.useExisting(existing)
    return this.create(this.state?.prefer === 'new')
  }

  private async useExisting(alias: Alias): Promise<void> {
    if (alias.status === 'pending') return this.showResult({ alias, reused: false, regenerable: false }, this.texts.panel.known(this.state?.site ?? ''), false)
    await this.fill({ alias, reused: false, regenerable: false }, this.texts.panel.inserted)
  }

  private async create(another: boolean): Promise<void> {
    const turn = this.turn
    this.wait(this.texts.panel.creating)
    const reply = await ask({ type: 'site:create', another })
    if (turn !== this.turn) return
    if (!reply.ok) return this.showError(reply.error, () => { void this.create(another) })
    await this.afterCreation(reply.value)
  }

  private async afterCreation(created: Created): Promise<void> {
    const t = this.texts.panel
    if (created.alias.status !== 'active' || this.state?.insert === 'ask') return this.showResult(created, created.reused ? t.inserted : t.createdOnly, false)
    await this.fill(created, created.reused ? t.reused : t.created)
  }

  private async regenerate(created: Created): Promise<void> {
    const turn = this.turn
    this.wait(this.texts.panel.creating)
    const reply = await ask({ type: 'site:regenerate', id: created.alias.id })
    if (turn !== this.turn) return
    if (!reply.ok) return this.showError(reply.error, () => { void this.regenerate(created) })
    if (this.insertion) undo(this.insertion)
    this.insertion = null
    await this.afterCreation(reply.value)
  }

  private async fill(created: Created, success: string): Promise<void> {
    const field = this.field
    if (!field) return
    const turn = this.turn
    if (!field.isConnected) return this.showResult(created, this.texts.panel.createdOnly, false, this.texts.panel.fieldGone)
    this.insertion = await insert(field, created.alias.address)
    if (turn !== this.turn) return
    if (!this.insertion) return this.showResult(created, this.texts.panel.createdOnly, false, this.texts.panel.insertFailed)
    void ask({ type: 'site:used', id: created.alias.id })
    if (this.light) return this.showInserted(created, success)
    this.showResult(created, success, true)
  }

  private showInserted(created: Created, message: string): void {
    const t = this.texts.panel
    const inside = this.surface.root.activeElement !== null
    this.render(true, [
      h('div', { class: 'panneau__fait' }, success(message), this.closer()),
      h('div', { class: 'panneau__barre' },
        button({ label: t.undo, kind: 'ghost', act: () => this.revert(created.alias) }),
        created.regenerable ? button({ label: t.regenerate, kind: 'ghost', act: () => this.regenerate(created) }) : null),
    ])
    if (inside) this.refocus()
  }

  private showResult(created: Created, message: string, inserted: boolean, problem?: string): void {
    const t = this.texts.panel
    const { alias } = created
    const control = copyButton(t.copy, t.copied, async () => {
      const done = await copy(alias.address)
      if (!done && !this.body.querySelector('.avis--copie')) this.body.querySelector('.boite')?.after(h('p', { class: 'avis avis--erreur avis--copie', role: 'alert', text: t.copyFailed }))
      return done
    })
    const main = inserted
      ? button({ label: t.done, kind: 'primary', block: true, act: () => this.close(true) })
      : problem ? null : button({ label: t.confirmInsert, kind: 'primary', block: true, act: () => this.fill(created, t.inserted) })
    ;(main ?? control).dataset.focus = ''
    const others = [
      inserted ? button({ label: t.undo, kind: 'ghost', act: () => this.revert(alias) }) : null,
      created.regenerable ? button({ label: t.regenerate, kind: 'ghost', act: () => this.regenerate(created) }) : null,
    ].filter(item => item !== null)
    this.show(
      inserted ? success(message) : h('p', { class: 'panneau__phrase', role: 'status', text: message }),
      addressBox(alias.address, control),
      problem ? h('p', { class: 'avis avis--erreur', role: 'alert', text: problem }) : null,
      alias.status === 'pending' ? h('p', { class: 'avis avis--attention', text: t.pending }) : null,
      main || others.length ? h('div', { class: 'actions' }, main, others.length ? h('div', { class: 'actions__paire' }, ...others) : null) : null,
    )
  }

  private revert(alias: Alias): void {
    if (this.insertion) undo(this.insertion)
    this.insertion = null
    void ask({ type: 'site:undone', id: alias.id })
    this.close(true)
  }

  private async mute(): Promise<void> {
    await ask({ type: 'site:mute' })
    this.close()
  }
}
