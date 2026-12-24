import { copy } from '../lib/clipboard.ts'
import { h } from '../lib/dom.ts'
import { ask, type Placed, type TabRequest } from '../lib/messages.ts'
import { TEXTS } from '../lib/texts.ts'
import { onSystemTheme, resolveTheme } from '../lib/theme.ts'
import type { SiteState } from '../lib/types.ts'
import { emailFields, inView, isEmailField, isVisible, signingIn } from './detect.ts'
import { FieldIcon } from './icon.ts'
import { Panel, type View } from './panel.ts'
import { Surface, parentFor } from './surface.ts'

const MAX_FIELDS = 12
const SCAN_DELAY_MS = 120
const MESSAGE_MS = 6000
const TAB_MS = 500

const icons = new Map<HTMLInputElement, FieldIcon>()
let panel: Panel | null = null
let state: SiteState | null = null
let lastField: HTMLInputElement | null = null
let scanTimer: ReturnType<typeof setTimeout> | undefined
let frame = 0
let dismissed: HTMLInputElement | null = null
let tabbedAt = -Infinity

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

async function scan(): Promise<void> {
  for (const field of icons.keys()) if (!field.isConnected || !isEmailField(field)) drop(field)
  const fields = emailFields().slice(0, MAX_FIELDS)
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
    })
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
  }, SCAN_DELAY_MS)
}

const changes = new MutationObserver(records => {
  if (records.some(record => record.type === 'attributes' || Array.from(record.addedNodes).some(node => node instanceof Element && !node.hasAttribute('data-veilix')))) planScan()
  if (icons.size || panel?.opened) draw()
})

async function open(field: HTMLInputElement, view: View, pointer = false): Promise<void> {
  const current = await loadState()
  if (current) await show(field, current, view, pointer)
}

async function show(field: HTMLInputElement, current: SiteState, view: View, pointer = false): Promise<void> {
  panel ??= new Panel(announce)
  lastField = field
  await panel.open(field, current, view, pointer)
}

function target(): HTMLInputElement | null {
  const active = document.activeElement
  if (isEmailField(active) && isVisible(active)) return active
  if (lastField && isEmailField(lastField) && isVisible(lastField)) return lastField
  const visible = emailFields().filter(isVisible)
  const empty = visible.filter(field => field.value === '')
  return empty.find(inView) ?? empty[0] ?? visible[0] ?? null
}

function announce(text: string): void {
  if (!state) return
  const surface = new Surface('message')
  const box = h('div', { 'class': 'v annonce', 'role': 'status', 'data-theme': resolveTheme(state.theme), 'text': text })
  surface.root.append(box)
  surface.attach(parentFor(null))
  setTimeout(() => surface.remove(), MESSAGE_MS)
}

async function suggest(field: HTMLInputElement, asked: boolean, keyboard = false): Promise<void> {
  if (panel?.opened || field.value !== '' || !state?.suggest) return
  let current = await loadState()
  if (current?.suggest && current.session === 'connected' && !current.known && signingIn(field)) {
    const fresh = await ask({ type: 'site:refresh' })
    if (fresh.ok) current = fresh.value
  }
  if (!current?.suggest || current.session !== 'connected' || panel?.opened || document.activeElement !== field || field.value !== '') return
  if (signingIn(field) ? current.matches.length > 0 : asked || current.matches.some(alias => alias.status === 'active')) await show(field, current, 'suggest', asked && !keyboard)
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
      const field = target()
      const current = field && await loadState()
      if (!field || !current) return 'gone' satisfies Placed
      panel ??= new Panel(announce)
      lastField = field
      return panel.deliver(field, current, request.created)
    }
    case 'tab:copy': {
      if (!state) await loadState()
      const done = await copy(request.address)
      if (done && state) announce(TEXTS[state.lang].panel.recentCopied([request.name, request.address].filter(Boolean).join(', ')))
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

document.addEventListener('focusin', event => {
  const field = event.composedPath()[0]
  if (!event.isTrusted || panel?.owns(event)) return
  if (panel?.suggesting && panel.field !== field) panel.close()
  if (!(field instanceof HTMLInputElement)) return
  if (panel?.opened && panel.field !== field) panel.close()
  if (!icons.has(field)) return
  lastField = field
  if (!panel?.returning) {
    const keyboard = event.timeStamp - tabbedAt < TAB_MS
    void suggest(field, keyboard, keyboard)
  }
}, true)

document.addEventListener('click', event => {
  const field = event.composedPath()[0]
  if (!event.isTrusted || !(field instanceof HTMLInputElement) || !icons.has(field)) return
  lastField = field
  void suggest(field, true)
}, true)

document.addEventListener('pointerdown', event => {
  const field = panel?.field
  dismissed = field && icons.get(field)?.owns(event) ? field : null
  if (panel?.opened && !panel.owns(event) && event.target !== panel.field) panel.close(false, dismissed !== null)
}, true)

document.addEventListener('keydown', event => {
  if (!event.isTrusted) return
  if (event.key === 'Tab') tabbedAt = event.timeStamp
  if (!panel?.opened || panel.owns(event)) return
  if (event.key === 'Escape') panel.refuse()
  if (event.key === 'ArrowDown' && panel.suggesting && event.target === panel.field) {
    event.preventDefault()
    panel.enter()
  }
}, true)

document.addEventListener('input', event => {
  if (event.isTrusted && panel?.opened && event.target === panel.field) panel.close()
}, true)

document.addEventListener('submit', () => panel?.close(false, true), true)
for (const type of ['transitionend', 'animationend'] as const) document.addEventListener(type, () => { if (icons.size) draw() }, true)
addEventListener('scroll', () => { if (icons.size || panel?.opened) draw() }, { capture: true, passive: true })
addEventListener('resize', () => { if (icons.size || panel?.opened) draw() }, { passive: true })
onSystemTheme(() => { void apply() })

changes.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'disabled', 'readonly'] })
void scan()
