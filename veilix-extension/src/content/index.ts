import { copy } from '../lib/clipboard.ts'
import type { View } from '../lib/frame.ts'
import { ask, type Placed, type TabRequest } from '../lib/messages.ts'
import { hostOf } from '../lib/sites.ts'
import { TEXTS, type Texts } from '../lib/texts.ts'
import { onSystemTheme, resolveTheme } from '../lib/theme.ts'
import type { SiteState } from '../lib/types.ts'
import { emailFields, focused, inView, isEmailField, isVisible, openRoots, shared, sends, signingIn } from './detect.ts'
import { FieldIcon } from './icon.ts'
import { announce, warn } from './notice.ts'
import { Panel } from './panel.ts'
import { hush, release } from './quiet.ts'

const MAX_FIELDS = 12
const SCAN_DELAY_MS = 120
const SCAN_SHARE = 10
const LATE_MS = [1000, 3000]
const TAB_MS = 500
const PRESS_MS = 1000
const FRESH_MS = 1000

const icons = new Map<HTMLInputElement, FieldIcon>()
const roots = new Set<ShadowRoot>()
const life = new AbortController()
let panel: Panel | null = null
let state: SiteState | null = null
let lastField: HTMLInputElement | null = null
let scanTimer: ReturnType<typeof setTimeout> | undefined
let scanCost = 0
let frame = 0
let pressed: { x: number; y: number; at: number } | null = null
let dismissed: HTMLInputElement | null = null
let tabbedAt = -Infinity

const orphaned = (): boolean => !chrome.runtime?.id

function leave(): void {
  life.abort()
  clearTimeout(scanTimer)
  changes.disconnect()
  for (const field of [...icons.keys()]) drop(field)
  panel?.destroy()
  panel = null
  release()
}

function say(pick: (texts: Texts) => string, tell: (state: SiteState, text: string, bare?: string) => void = announce, bare?: (texts: Texts) => string): void {
  if (state) tell(state, pick(TEXTS[state.lang]), bare?.(TEXTS[state.lang]))
}

function control(): Panel {
  panel ??= new Panel({
    say: text => say(() => text),
    learned: fresh => { state = fresh },
    blocked: asked => {
      if (orphaned()) return retire(asked)
      if (asked) say(texts => texts.panel.blocked, warn)
    },
  })
  return panel
}

function retire(asked: boolean): void {
  if (asked) say(texts => texts.panel.outdated, warn)
  leave()
}

async function loadState(): Promise<SiteState | null> {
  const reply = await ask({ type: 'site:state' })
  if (reply.ok) state = reply.value
  return reply.ok ? reply.value : null
}

function draw(): void {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    for (const icon of icons.values()) icon.update()
    panel?.place()
  })
}

const sizes = new ResizeObserver(draw)
const views = new IntersectionObserver(draw, { threshold: [0, 0.5, 1] })

function drop(field: HTMLInputElement): void {
  icons.get(field)?.remove()
  icons.delete(field)
  sizes.unobserve(field)
  views.unobserve(field)
}

function known(root: ShadowRoot): void {
  if (roots.has(root)) return
  roots.add(root)
  watch(root)
}

function explore(node: Document | Element): void {
  for (const root of openRoots(node)) known(root)
}

async function scan(): Promise<void> {
  if (orphaned()) return retire(false)
  const start = performance.now()
  for (const root of roots) if (!root.host.isConnected) roots.delete(root)
  for (const field of icons.keys()) if (!field.isConnected || !isEmailField(field)) drop(field)
  const fields = emailFields([document, ...roots]).slice(0, MAX_FIELDS)
  scanCost = performance.now() - start
  if (!fields.length) return draw()
  if (!state) await loadState()
  if (!state?.detect) return
  const label = TEXTS[state.lang].open
  for (const field of fields) {
    if (icons.has(field)) continue
    const icon = new FieldIcon(field, label, target => {
      const again = dismissed === target
      dismissed = null
      if (!again) void open(target, 'start', true)
    }, draw)
    icon.dress(resolveTheme(state.theme), label)
    icons.set(field, icon)
    sizes.observe(field)
    views.observe(field)
  }
  draw()
}

function planScan(): void {
  if (scanTimer !== undefined) return
  scanTimer = setTimeout(() => {
    scanTimer = undefined
    void scan()
  }, Math.max(SCAN_DELAY_MS, scanCost * SCAN_SHARE))
}

const changes = new MutationObserver(records => {
  let wanted = false
  for (const { type, addedNodes } of records) {
    if (type === 'attributes') wanted = true
    for (const node of addedNodes) {
      if (!(node instanceof Element) || node.hasAttribute('data-veilix')) continue
      wanted = true
      explore(node)
    }
  }
  if (wanted) planScan()
  if (icons.size || panel?.opened) draw()
})

function watch(root: Document | ShadowRoot): void {
  changes.observe(root instanceof Document ? root.documentElement : root, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'disabled', 'readonly'] })
}

async function open(field: HTMLInputElement, view: View, pointer = false): Promise<void> {
  if (orphaned()) return retire(true)
  const current = await loadState()
  if (current) show(field, current, view, pointer)
}

function show(field: HTMLInputElement, current: SiteState, view: View, pointer = false): void {
  lastField = field
  control().open(field, current, view, pointer)
}

function target(): HTMLInputElement | null {
  const active = focused()
  if (isEmailField(active) && isVisible(active)) return active
  if (lastField && isEmailField(lastField) && isVisible(lastField)) return lastField
  const visible = emailFields([document, ...roots]).filter(isVisible)
  const empty = visible.filter(field => field.value === '')
  return empty.find(inView) ?? empty[0] ?? visible[0] ?? null
}

function within(field: HTMLInputElement, { x, y }: { x: number; y: number }): boolean {
  const { left, right, top, bottom } = field.getBoundingClientRect()
  return x >= left && x <= right && y >= top && y <= bottom
}

async function suggest(field: HTMLInputElement, keyboard = false): Promise<void> {
  if (orphaned()) return retire(false)
  if (panel?.opened || field.value !== '' || !state?.suggest || !isVisible(field)) return
  let current = await loadState()
  if (current?.suggest && current.session === 'connected' && !current.known && signingIn(field)) {
    const fresh = await Promise.race([ask({ type: 'site:refresh' }), new Promise<null>(resolve => { setTimeout(() => resolve(null), FRESH_MS) })])
    if (fresh?.ok) current = fresh.value
  }
  if (!current?.suggest || current.session !== 'connected' || panel?.opened || focused() !== field || field.value !== '') return
  show(field, current, 'suggest', !keyboard)
}

function onIcon(event: Event): boolean {
  return [...icons.values()].some(icon => icon.owns(event))
}

function inFrame(): boolean {
  const active = focused()
  const root = active?.getRootNode()
  return active instanceof HTMLIFrameElement && !(root instanceof ShadowRoot && root.host.hasAttribute('data-veilix'))
}

function ours(event: Event): boolean {
  return panel?.owns(event) === true || onIcon(event)
}

async function enter(field: Element | null): Promise<void> {
  if (!isEmailField(field)) return
  lastField = field
  if (!icons.has(field)) await scan()
  if (icons.has(field)) await suggest(field)
  if (!panel?.opened) release()
}

function reserve(field: HTMLInputElement | undefined): void {
  if (field && field.value === '' && state?.suggest && state.session === 'connected' && isEmailField(field) && !shared(field)) hush(field)
}

async function apply(): Promise<void> {
  const current = await loadState()
  if (!current) return
  if (!current.detect) {
    for (const field of [...icons.keys()]) drop(field)
    return
  }
  const label = TEXTS[current.lang].open
  for (const icon of icons.values()) icon.dress(resolveTheme(current.theme), label)
  if (panel?.opened) panel.update(current)
  planScan()
}

async function answer(request: TabRequest): Promise<unknown> {
  switch (request.type) {
    case 'tab:changed':
      await apply()
      return true
    case 'tab:probe':
      return target() !== null
    case 'tab:panel': {
      const field = target()
      if (field) void open(field, request.view)
      return field !== null
    }
    case 'tab:insert': {
      const field = hostOf(location.href) === request.host ? target() : null
      const current = field && await loadState()
      if (!field || !current) return 'gone' satisfies Placed
      lastField = field
      return control().deliver(field, current, request.created)
    }
    case 'tab:copy': {
      if (!state) await loadState()
      const done = await copy(request.address)
      if (done) say(texts => texts.panel.recentCopied([request.name, request.address].filter(Boolean).join(', ')), announce, texts => texts.panel.copied)
      return done
    }
  }
}

chrome.runtime.onMessage.addListener((message: unknown, sender, reply: (value: unknown) => void) => {
  if (sender.id !== chrome.runtime.id || typeof message !== 'object' || message === null) return false
  void answer(message as TabRequest).then(value => reply(value ?? false), () => reply(false))
  return true
})

for (const leftover of document.querySelectorAll('[data-veilix]')) leftover.remove()

const always = { capture: true, signal: life.signal }

document.addEventListener('focusin', event => {
  const field = event.composedPath()[0]
  if (!event.isTrusted || panel?.owns(event)) return
  if (panel?.suggesting && panel.field !== field) panel.close()
  if (!(field instanceof HTMLInputElement)) return
  if (panel?.opened && panel.field !== field) panel.close()
  const root = field.getRootNode()
  if (root instanceof ShadowRoot && !roots.has(root)) {
    known(root)
    planScan()
  }
  if (!icons.has(field)) return
  lastField = field
  if (!panel?.returning && event.timeStamp - tabbedAt < TAB_MS) void suggest(field, true)
}, always)

document.addEventListener('click', event => {
  if (!event.isTrusted) return
  const hit = event.composedPath()[0]
  if (panel && !ours(event) && sends(hit)) panel.leave()
  const press = pressed && event.timeStamp - pressed.at < PRESS_MS ? pressed : null
  if (hit instanceof HTMLInputElement) {
    if (!press || within(hit, press)) void enter(hit)
    return
  }
  if (!press || onIcon(event)) return
  setTimeout(() => {
    const field = focused()
    if (field instanceof HTMLInputElement && within(field, press)) void enter(field)
    else if (!panel?.opened) release()
  })
}, always)

document.addEventListener('pointerdown', event => {
  if (!event.isTrusted) return
  pressed = { x: event.clientX, y: event.clientY, at: event.timeStamp }
  const field = panel?.field
  dismissed = field && icons.get(field)?.owns(event) ? field : null
  if (panel && event.pointerType !== 'touch' && !ours(event) && sends(event.composedPath()[0])) panel.leave()
  if (panel?.opened && !panel.owns(event) && event.composedPath()[0] !== panel.field) panel.close(false, dismissed !== null)
  if (!panel?.opened) release()
  if (ours(event)) return
  const { clientX: x, clientY: y } = event
  const hit = event.composedPath()[0]
  reserve(hit instanceof HTMLInputElement ? hit : [...icons.keys()].find(known => within(known, { x, y })))
}, always)

document.addEventListener('pointercancel', () => { if (!panel?.opened) release() }, always)
document.addEventListener('focusout', event => { if (!panel?.opened) release(event.composedPath()[0]) }, always)

addEventListener('keydown', event => {
  if (!event.isTrusted) return
  if (event.key === 'Tab') tabbedAt = event.timeStamp
  if (event.key === 'Enter' && panel && !ours(event)) panel.leave()
  if (!panel?.opened || panel.owns(event)) return
  const inField = event.composedPath()[0] === panel.field
  if (event.key === 'Escape' && !panel.visible) return panel.close()
  if (event.key === 'Escape' || (event.key === 'ArrowDown' && panel.suggesting && inField)) {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === 'Escape') panel.refuse()
    else panel.enter()
  }
}, always)

document.addEventListener('pointermove', event => { if (event.isTrusted && panel?.opened && !panel.owns(event)) panel.away(event.timeStamp) }, { ...always, passive: true })

document.addEventListener('input', event => {
  const field = event.composedPath()[0]
  if (!event.isTrusted || !(field instanceof HTMLInputElement)) return
  if (panel?.opened && field === panel.field) panel.close()
  if (field.value !== '' || !icons.has(field)) return
  reserve(field)
  void suggest(field, true).then(() => { if (!panel?.opened) release() })
}, always)

document.addEventListener('submit', event => {
  panel?.leave()
  if (event.isTrusted) panel?.close(false, true)
}, always)
for (const type of ['copy', 'cut', 'dragstart'] as const) document.addEventListener(type, event => {
  if (event.isTrusted && panel && !ours(event)) panel.lift(event.composedPath()[0])
}, always)
addEventListener('blur', event => {
  if (event.isTrusted && event.target === window) setTimeout(() => { if (inFrame()) panel?.leave() })
}, always)
for (const type of ['transitionend', 'animationend'] as const) document.addEventListener(type, () => { if (icons.size) draw() }, always)
addEventListener('scroll', () => { if (icons.size || panel?.opened) draw() }, { ...always, passive: true })
addEventListener('resize', () => { if (icons.size || panel?.opened) draw() }, { ...always, passive: true })
addEventListener('pageshow', event => { if (event.persisted) void apply() }, always)
onSystemTheme(() => { if (!orphaned()) void apply() })

watch(document)
explore(document)
void scan()
for (const delay of LATE_MS) setTimeout(() => {
  if (life.signal.aborted) return
  const before = roots.size
  explore(document)
  if (roots.size !== before) void scan()
}, delay)
