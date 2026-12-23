import { copy } from '../lib/clipboard.ts'
import { button, h, icon, mark, spinner } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { TEXTS, type Texts } from '../lib/texts.ts'
import { resolveTheme } from '../lib/theme.ts'
import type { Alias, Created, ErrorCode, SiteState } from '../lib/types.ts'
import { insert, undo, type Insertion } from './insert.ts'
import { Surface, parentFor } from './surface.ts'

export type View = 'start' | 'new' | 'existing' | 'suggest'

const WIDTH = 340
const GAP = 6
const SUGGESTED = 3
const RECONNECT: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['signed-out', 'expired'])

export class Panel {
  field: HTMLInputElement | null = null
  returning = false
  private state: SiteState | null = null
  private turn = 0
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
    this.box.addEventListener('keydown', event => {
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

  owns(event: Event): boolean {
    return event.composedPath().includes(this.surface.host)
  }

  private get texts(): Texts {
    return TEXTS[this.state?.lang ?? 'fr']
  }

  async open(field: HTMLInputElement, state: SiteState, view: View): Promise<void> {
    this.field = field
    this.insertion = null
    this.update(state)
    this.surface.attach(parentFor(field))
    const turn = ++this.turn
    if (view === 'suggest') {
      this.showStart(true)
      this.place()
      return
    }
    this.show(spinner(this.texts.loading))
    this.place()
    this.box.focus({ preventScroll: true })
    if (state.session === 'connected') {
      const fresh = await ask({ type: 'site:refresh' })
      if (turn !== this.turn) return
      if (fresh.ok) this.update(fresh.value)
    }
    if (this.state?.session !== 'connected') return this.showConnect()
    if (view === 'existing') return this.showChoice()
    if (view === 'start' && this.state.iconClick === 'direct') return this.actDirectly()
    this.showStart(false, view === 'new' || this.state.prefer === 'new')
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
    this.returning = true
    field.focus({ preventScroll: true })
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
    const inside = this.surface.root.activeElement !== null
    if (!content.some(node => node instanceof Element && node.matches('.attente'))) this.body.style.minHeight = ''
    this.body.replaceChildren(...content.filter(node => node !== null))
    this.place()
    if (inside) (this.body.querySelector<HTMLElement>('[data-focus]') ?? this.box).focus({ preventScroll: true })
  }

  private wait(label: string): void {
    this.body.style.minHeight = `${this.body.offsetHeight}px`
    this.show(spinner(label))
  }

  private row(alias: Alias, withSites = false): HTMLElement {
    const t = this.texts
    const details = [alias.label, withSites ? alias.sites.slice(0, 2).join(', ') : null, alias.status === 'active' ? null : alias.status === 'pending' ? t.status.pending : t.panel.disabled].filter(Boolean).join(', ')
    const content = [h('span', { class: 'ligne__adresse', text: alias.address }), details ? h('span', { class: 'ligne__detail', text: details }) : null]
    if (alias.status === 'disabled') return h('div', { class: 'ligne ligne--inactive' }, ...content)
    return h('button', { 'type': 'button', 'class': 'ligne', 'aria-label': [t.panel.use(alias.address), details].filter(Boolean).join(', '), 'on': { click: event => { if (event.isTrusted) void this.useExisting(alias) } } }, ...content)
  }

  private showStart(suggested: boolean, preferNew = false): void {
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
      h('div', { class: 'actions' }, create, button({ label: t.panel.existing, kind: 'ghost', block: true, act: () => this.showChoice() })),
      suggested ? h('div', { class: 'panneau__pied' }, button({ label: t.panel.mute, kind: 'ghost', act: () => this.mute() })) : null,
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
      h('div', { class: 'panneau__retour' }, button({ label: t.back, kind: 'ghost', symbol: 'back', iconOnly: true, act: () => this.showStart(false) }), h('span', { class: 'panneau__phrase', text: t.panel.choose })),
      h('div', { class: 'recherche' }, icon('search'), field),
      results,
    )
    void search()
  }

  private showError(error: ErrorCode, again: () => void): void {
    const t = this.texts
    const action = RECONNECT.has(error)
      ? button({ label: t.panel.connect, kind: 'primary', act: () => { void ask({ type: 'open:connect' }); this.close() } })
      : button({ label: t.retry, kind: 'secondary', act: again })
    action.dataset.focus = ''
    this.show(h('p', { class: 'avis avis--erreur', role: 'alert', text: t.errors[error] }), h('div', { class: 'actions' }, action))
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
    this.showResult(created, success, true)
  }

  private showResult(created: Created, message: string, inserted: boolean, problem?: string): void {
    const t = this.texts.panel
    const { alias } = created
    const copyButton = button({ label: t.copy, symbol: 'copy', act: async () => {
      const done = await copy(alias.address)
      if (done) copyButton.replaceChildren(icon('check'), h('span', { text: t.copied }))
      else copyButton.after(h('p', { class: 'avis avis--erreur', role: 'alert', text: t.copyFailed }))
    } })
    const main = inserted
      ? button({ label: t.undo, act: () => this.revert(alias) })
      : problem ? null : button({ label: t.confirmInsert, kind: 'primary', act: () => this.fill(created, t.inserted) })
    main?.setAttribute('data-focus', '')
    this.show(
      h('p', { class: inserted ? 'avis avis--succes' : 'panneau__phrase', role: 'status' }, inserted ? icon('check') : null, h('span', { text: message })),
      h('p', { class: 'adresse', text: alias.address }),
      problem ? h('p', { class: 'avis avis--erreur', role: 'alert', text: problem }) : null,
      alias.status === 'pending' ? h('p', { class: 'avis avis--attention', text: t.pending }) : null,
      h('div', { class: 'actions actions--ligne' }, main, copyButton, created.regenerable ? button({ label: t.regenerate, kind: 'ghost', act: () => this.regenerate(created) }) : null),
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
