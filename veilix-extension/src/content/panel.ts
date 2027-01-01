import { h } from '../lib/dom.ts'
import type { FromFrame, Inserted, Stake, Task, ToFrame, View } from '../lib/frame.ts'
import { ask, type PageRequest, type Placed } from '../lib/messages.ts'
import { TEXTS, notMade } from '../lib/texts.ts'
import { resolveTheme } from '../lib/theme.ts'
import type { Created, ErrorCode, Result, SiteState } from '../lib/types.ts'
import { emailFields, inView, isVisible, shared, signingIn } from './detect.ts'
import { insert, undo, type Insertion } from './insert.ts'
import { Link } from './link.ts'
import { release } from './quiet.ts'
import { Surface, crowded, dialogsAround, parentFor } from './surface.ts'

const WIDTH = 340
const EDGE = 2
const GAP = 6
const TALLEST = 480
const WATCH_MS = 100
const STEADY_MS = 400
const PATIENCE_MS = 1500
const DRIFT = 8
const JOLT_MS = 250
const MAKING: ReadonlySet<PageRequest['type']> = new Set<PageRequest['type']>(['site:create', 'site:regenerate'])
const GUARDED: ReadonlySet<PageRequest['type']> = new Set<PageRequest['type']>(['site:create', 'site:regenerate', 'site:discard', 'site:mute'])

export type Hooks = {
  say(text: string): void
  learned(state: SiteState): void
  blocked(asked: boolean): void
}

export class Panel {
  field: HTMLInputElement | null = null
  returning = false
  private light = false
  private done = false
  private shared = false
  private asked = false
  private height = 0
  private hiddenAt = -Infinity
  private awayAt = 0
  private seen = false
  private clear = true
  private clearedAt = -Infinity
  private crowdedAt = -Infinity
  private around: HTMLDialogElement[] = []
  private beats = 0
  private readonly reopened = new MutationObserver(() => {
    this.surface.raise()
    this.crowdedAt = performance.now()
  })
  private over = false
  private spot = { x: 0, y: 0 }
  private movedAt = -Infinity
  private delivered: Created | null = null
  private state: SiteState | null = null
  private leaving: ReturnType<typeof setTimeout> | undefined
  private link: Link | null = null
  private watch: ReturnType<typeof setInterval> | undefined
  private room = ''
  private readonly hooks: Hooks
  private readonly fields: HTMLInputElement[] = []
  private readonly insertions: Insertion[] = []
  private readonly surface = new Surface('panneau')
  private readonly box = h('div', { class: 'v volet volet--cache' })
  private readonly cover: IntersectionObserver | null

  constructor(hooks: Hooks) {
    this.hooks = hooks
    this.surface.root.append(this.box)
    this.box.addEventListener('animationend', () => this.box.classList.remove('volet--entre'))
    this.cover = 'isVisible' in IntersectionObserverEntry.prototype
      ? new IntersectionObserver(entries => { this.look((entries.at(-1) as IntersectionObserverEntry & { isVisible: boolean }).isVisible) }, { trackVisibility: true, delay: WATCH_MS, threshold: [0, 0.5, 1] } as IntersectionObserverInit)
      : null
  }

  get opened(): boolean {
    return this.field !== null
  }

  get visible(): boolean {
    return this.opened && !this.box.classList.contains('volet--cache')
  }

  get suggesting(): boolean {
    return this.opened && this.light
  }

  owns(event: Event): boolean {
    return event.composedPath().includes(this.surface.host)
  }

  private key(field: HTMLInputElement): number {
    const known = this.fields.indexOf(field)
    return known >= 0 ? known : this.fields.push(field) - 1
  }

  private about(field: HTMLInputElement, state: SiteState) {
    return { state, field: this.key(field), returning: signingIn(field), host: location.hostname }
  }

  private prepare(field: HTMLInputElement, state: SiteState, light: boolean): Link {
    this.field = field
    this.light = light
    this.done = false
    this.over = false
    this.shared = shared(field)
    this.dress(state)
    if (this.surface.attach(parentFor(field)) || !this.link?.alive) {
      this.link?.drop()
      const link = new Link(message => { if (link === this.link) this.receive(message) }, () => {
        if (link !== this.link) return
        const { opened, asked, delivered } = this
        this.close()
        this.link = null
        if (delivered) return this.settle(delivered)
        if (opened) this.hooks.blocked(asked)
      })
      this.link = link
      this.box.replaceChildren(link.frame)
    }
    this.box.classList.add('volet--cache')
    this.room = ''
    this.watchOver()
    this.anchor()
    return this.link!
  }

  private watchOver(): void {
    clearInterval(this.watch)
    this.hiddenAt = -Infinity
    this.seen = false
    this.clear = true
    this.clearedAt = -Infinity
    this.crowdedAt = -Infinity
    this.movedAt = -Infinity
    this.reopened.disconnect()
    this.around = this.cover ? [] : dialogsAround(this.surface.host)
    for (const dialog of this.around) this.reopened.observe(dialog, { attributeFilter: ['open'] })
    this.watch = setInterval(() => {
      this.place()
      this.follow()
      if (!this.cover && !this.light && ++this.beats % 2 === 0) this.alone()
      if (this.surface.shown) return
      this.hiddenAt = performance.now()
      if (!this.surface.front) this.surface.raise()
    }, WATCH_MS)
    this.cover?.disconnect()
    if (!this.box.classList.contains('volet--cache')) this.cover?.observe(this.box)
  }

  private follow(): void {
    const { x, y } = this.box.getBoundingClientRect()
    if (Math.abs(x - this.spot.x) <= DRIFT && Math.abs(y - this.spot.y) <= DRIFT) return
    this.spot = { x, y }
    this.movedAt = performance.now()
  }

  private anchor(): void {
    this.place()
    const { x, y } = this.box.getBoundingClientRect()
    this.spot = { x, y }
  }

  private still(since = STEADY_MS): boolean {
    this.follow()
    return performance.now() - this.movedAt > since
  }

  private look(clear: boolean): void {
    if (clear && !this.clear) this.clearedAt = performance.now()
    this.clear = clear
    this.seen = true
  }

  private async observe(): Promise<void> {
    const { field, watch } = this
    await Promise.allSettled(this.box.getAnimations().map(animation => animation.finished))
    if (field && field === this.field && watch === this.watch) this.cover?.observe(this.box)
  }

  private async checked(): Promise<boolean> {
    const until = performance.now() + PATIENCE_MS
    while (!this.seen && this.opened && performance.now() < until) await new Promise(resolve => { setTimeout(resolve, WATCH_MS) })
    return this.seen
  }

  private alone(): boolean {
    if (crowded(this.around)) this.crowdedAt = performance.now()
    return performance.now() - this.crowdedAt > STEADY_MS
  }

  private safe(): boolean {
    const now = performance.now()
    return this.surface.shown && this.clear && now - Math.max(this.hiddenAt, this.clearedAt) > STEADY_MS
  }

  private framed(): boolean {
    const { top, right, bottom, left, width, height } = this.box.getBoundingClientRect()
    const shown = Math.max(0, Math.min(right, innerWidth) - Math.max(left, 0)) * Math.max(0, Math.min(bottom, innerHeight) - Math.max(top, 0))
    return shown * 2 >= width * height
  }

  private async exposed(stake: Stake): Promise<boolean> {
    if (!this.framed()) return false
    if (stake === 'own') return this.safe()
    const known = this.cover ? await this.checked() : stake === 'new' || this.alone()
    return (known || stake === 'new') && this.safe() && this.still(stake === 'new' ? JOLT_MS : STEADY_MS)
  }

  open(field: HTMLInputElement, state: SiteState, view: View, pointer = false): void {
    const { box } = this
    const kept = this.insertions.findLastIndex(insertion => insertion.field === field && field.value === insertion.address)
    this.asked = view !== 'suggest'
    const link = this.prepare(field, state, true)
    box.classList.add('volet--entre')
    if (this.asked) link.frame.focus({ preventScroll: true })
    link.post({ type: 'open', opening: { ...this.about(field, state), view, pointer, kept: kept < 0 ? null : kept } })
  }

  async deliver(field: HTMLInputElement, state: SiteState, created: Created): Promise<Placed> {
    if (!inView(field)) field.scrollIntoView({ block: 'center' })
    const done = await insert(field, created.alias.address)
    if (!done) return this.refusal(field, created.alias.address)
    this.asked = true
    const link = this.prepare(field, state, true)
    this.done = true
    this.delivered = created
    link.post({ type: 'deliver', delivery: { ...this.about(field, state), created, insertion: this.insertions.push(done) - 1 } })
    this.refocus()
    return 'done'
  }

  private settle({ alias }: Created): void {
    this.delivered = null
    void ask({ type: 'site:used', id: alias.id })
    if (this.state) this.hooks.say(TEXTS[this.state.lang].panel.inserted)
  }

  private refusal(field: HTMLInputElement, address: string): Exclude<Placed, 'done'> {
    return !field.isConnected ? 'gone' : field.maxLength > 0 && address.length > field.maxLength ? 'long' : 'refused'
  }

  private dress(state: SiteState): void {
    this.state = state
    this.box.dataset.theme = resolveTheme(state.theme)
  }

  update(state: SiteState): void {
    this.dress(state)
    this.link?.post({ type: 'update', state })
  }

  enter(): void {
    this.link?.frame.focus({ preventScroll: true })
    this.link?.post({ type: 'enter' })
  }

  private receive(message: FromFrame): void {
    switch (message.type) {
      case 'shape': return this.shape(message)
      case 'close': return this.hide(message.focus, message.focus)
      case 'refocus': return this.refocus()
      case 'say': return this.hooks.say(message.text)
      case 'reopen': return this.reopen(message.field)
      case 'task': {
        const { link, field } = this
        void this.run(message.task).then(value => {
          if (link?.alive) link.post({ type: 'answer', id: message.id, value })
          else if (message.task.kind === 'ask' && MAKING.has(message.task.message.type)) void this.salvage(value as Result<Created>, field)
        })
      }
    }
  }

  private async salvage(reply: Result<Created>, field: HTMLInputElement | null): Promise<void> {
    const { state } = this
    if (!state) return
    const { panel: t } = TEXTS[state.lang]
    if (!reply.ok) return this.hooks.say(notMade(TEXTS[state.lang], reply.error))
    if (this.field === field) this.close()
    const { alias, reused } = reply.value
    const placed = field !== null && !this.opened && !this.over && alias.status === 'active' && state.insert !== 'ask' && await this.replace(field, alias.address)
    this.hooks.say(!placed ? t.notInserted : reused ? t.reused : t.created)
  }

  private async replace(field: HTMLInputElement, address: string): Promise<boolean> {
    const former = this.insertions.findLast(insertion => insertion.field === field && field.value === insertion.address)
    if (former && !await undo(former)) return false
    if (field.value !== '' || !isVisible(field)) return false
    const done = await insert(field, address)
    if (done) this.insertions.push(done)
    return done !== null
  }

  private shape({ height, light, done }: Extract<FromFrame, { type: 'shape' }>): void {
    if (!this.opened || !height) return
    Object.assign(this, { height, light, done })
    this.delivered = null
    this.box.style.height = `${height + EDGE}px`
    const first = this.box.classList.contains('volet--cache')
    this.box.classList.remove('volet--cache')
    this.anchor()
    if (!first) return
    void this.observe()
    if (this.asked && !done && document.activeElement !== this.surface.host) this.link?.frame.focus({ preventScroll: true })
  }

  private reopen(key: number): void {
    const field = this.fields[key]
    if (!field || this.opened) return
    this.field = field
    this.surface.raise()
    this.watchOver()
    this.anchor()
  }

  private async run(task: Task): Promise<unknown> {
    if (task.kind === 'undo') return undo(this.insertions[task.insertion]!)
    if (task.kind === 'holds') return this.fields[task.field]?.value === task.address || this.insertions.some(({ address, sent }) => sent && address === task.address)
    if (task.kind === 'clear') return this.exposed(task.stake)
    if (task.kind === 'insert') return this.insert(task)
    if (GUARDED.has(task.message.type) && !(task.message.type === 'site:create' ? await this.exposed('new') : this.safe() && this.still(JOLT_MS))) return { ok: false, error: 'covered' satisfies ErrorCode }
    const reply = await ask(task.message)
    if (reply.ok && (task.message.type === 'site:refresh' || task.message.type === 'site:verify')) this.hooks.learned(reply.value as SiteState)
    return reply
  }

  private async insert({ field: key, address, vacant, foreign }: Extract<Task, { kind: 'insert' }>): Promise<Inserted> {
    const field = this.fields[key]
    if (!field) return { placed: 'gone' }
    if (vacant && field.value !== '') return { placed: 'taken' }
    if (!vacant && this.opened && !await this.exposed(foreign ? 'foreign' : 'own')) return { placed: 'covered' }
    if (field.isConnected && !isVisible(field)) return { placed: 'refused' }
    const done = await insert(field, address)
    if (field.isConnected) return done ? { placed: 'done', insertion: this.insertions.push(done) - 1 } : { placed: this.refusal(field, address) }
    const heir = emailFields([field.ownerDocument]).find(item => item.value === address)
    return heir ? { placed: 'done', insertion: this.insertions.push({ field: heir, before: '', address }) - 1 } : { placed: 'gone' }
  }

  leave(): void {
    for (const insertion of this.insertions) if (insertion.field.value === insertion.address) insertion.sent = true
  }

  lift(source: EventTarget | undefined): void {
    const text = getSelection()?.toString() ?? ''
    for (const insertion of this.insertions) if (insertion.field === source || text.includes(insertion.address)) insertion.sent = true
  }

  away(now: number): void {
    if (!this.opened) return
    clearTimeout(this.leaving)
    const wait = this.awayAt + WATCH_MS - performance.now()
    if (wait > 0) {
      this.leaving = setTimeout(() => this.away(now), wait)
      return
    }
    this.awayAt = performance.now()
    this.link?.post({ type: 'away', at: performance.timeOrigin + now })
  }

  refuse(): void {
    this.close(true)
  }

  close(focusField = false, over = focusField): void {
    if (!this.field) return
    this.link?.post({ type: 'close', over } satisfies ToFrame)
    this.hide(focusField, over)
  }

  private hide(focusField: boolean, over = false): void {
    const { field } = this
    if (!field) return
    this.over = over
    release()
    clearInterval(this.watch)
    this.reopened.disconnect()
    clearTimeout(this.leaving)
    this.cover?.disconnect()
    if (focusField && field.isConnected) this.refocus()
    else if (document.activeElement === this.surface.host) this.link?.frame.blur()
    this.field = null
    this.box.classList.add('volet--cache')
  }

  private refocus(): void {
    this.returning = true
    this.field?.focus({ preventScroll: true })
    this.returning = false
  }

  destroy(): void {
    this.hide(false)
    this.link?.drop()
    this.surface.remove()
  }

  place(): void {
    if (!this.field) return
    if (!this.field.isConnected || !this.surface.host.isConnected) return this.close()
    const wide = document.documentElement.clientWidth
    this.box.style.width = `${Math.min(WIDTH, wide - 2 * GAP)}px`
    const box = this.field.getBoundingClientRect()
    const own = this.box.getBoundingClientRect()
    const scale = this.box.offsetWidth ? own.width / this.box.offsetWidth || 1 : 1
    const limits = { height: Math.min(TALLEST, Math.floor((innerHeight - 2 * GAP) / scale)) - EDGE, below: Math.round((innerHeight - box.bottom) / scale) }
    const room = JSON.stringify(limits)
    if (room !== this.room) {
      this.room = room
      this.link?.post({ type: 'room', ...limits })
    }
    const height = (this.height + EDGE) * scale
    const above = box.top - GAP - height >= 0
    const below = !above || (!this.done && !this.shared && box.bottom + GAP + height <= innerHeight)
    const x = Math.max(GAP, Math.min(box.left, wide - own.width - GAP))
    this.surface.place(this.box, x, below ? box.bottom + GAP : box.top - GAP - height)
  }
}
