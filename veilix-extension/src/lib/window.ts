import { button, h, icon } from './dom.ts'
import { resolveLang } from './lang.ts'
import { TEXTS, type Texts } from './texts.ts'
import { onSystemTheme, resolveTheme } from './theme.ts'
import type { Settings } from './types.ts'

const ANNOUNCE_MS = 3200
const UNDO_MS = 10_000
const TURNED_MS = 4000
const TELL_MS = 600
let current: Settings | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let whisper: ReturnType<typeof setTimeout> | undefined
let pending: { content: HTMLElement; act: () => unknown; until: number; waiting?: boolean } | null = null
let beside: HTMLElement | null = null

function paint(): void {
  if (current) document.documentElement.dataset.theme = resolveTheme(current.theme)
}

onSystemTheme(paint)

export function dressWindow(settings: Settings): Texts {
  current = settings
  paint()
  const lang = resolveLang(settings.lang)
  document.documentElement.lang = lang
  if (!live.isConnected) {
    const nav = document.querySelector('.onglets')
    if (nav && !document.documentElement.hasAttribute('data-grand')) nav.before(live, loud)
    else document.body.append(live, loud)
    document.body.append(voice)
  }
  return TEXTS[lang]
}

const words = (): Texts => TEXTS[document.documentElement.lang === 'en' ? 'en' : 'fr']
const live = h('div', { role: 'status' })
const loud = h('div', { role: 'alert' })
const voice = h('div', { class: 'masque', role: 'status' })

function clear(): void {
  clearTimeout(timer)
  live.replaceChildren()
  loud.replaceChildren()
}

export function hush(): void {
  pending = null
  clear()
}

function pass(): void {
  clear()
  if (!pending || pending.until <= Date.now()) return hush()
  live.replaceChildren(pending.content)
  if (pending.waiting) {
    pending.waiting = false
    return last(pending.content, UNDO_MS)
  }
  timer = setTimeout(hush, Math.min(pending.until - Date.now(), UNDO_MS))
}

function last(content: HTMLElement, delay: number): void {
  const start = () => {
    clearTimeout(timer)
    if (pending?.content === content) pending.until = Date.now() + delay
    timer = setTimeout(pass, delay)
  }
  const hold = () => {
    clearTimeout(timer)
    if (pending?.content === content) pending.until = Infinity
  }
  const release = () => { if (content.isConnected && !content.matches(':hover, :focus-within')) start() }
  content.addEventListener('pointerenter', hold)
  content.addEventListener('focusin', hold)
  content.addEventListener('pointerleave', release)
  content.addEventListener('focusout', () => queueMicrotask(release))
  start()
}

function reveal(): void {
  const { activeElement } = document
  if (activeElement?.closest('main')) activeElement.scrollIntoView({ block: 'nearest' })
}

function undoing(): HTMLButtonElement {
  const control = button({ label: words().undo, act: revert })
  control.title = navigator.userAgent.includes('Mac') ? '⌘Z' : 'Ctrl+Z'
  return control
}

export function announce(text: string, { quiet = false, aside = false, patient = false, undo }: { quiet?: boolean; aside?: boolean; patient?: boolean; undo?: () => unknown } = {}): void {
  const content = h('div', { class: quiet ? 'annonce annonce--muette' : 'annonce' }, h('span', { text }), undo ? undoing() : null, undo ? button({ label: words().close, symbol: 'close', iconOnly: true, act: hush }) : null)
  if (undo && patient && beside?.isConnected) {
    pending = { content, act: undo, until: Infinity, waiting: true }
    return
  }
  clear()
  beside = aside ? content : null
  if (!aside) pending = undo ? { content, act: undo, until: 0 } : null
  live.replaceChildren(content)
  reveal()
  last(content, undo ? UNDO_MS : ANNOUNCE_MS)
}

type Remedies = { way?: { label: string; href: string } | null; undo?: () => unknown; action?: { label: string; act: () => unknown } | null }

export function alarm(text: string, { way, undo, action }: Remedies = {}): void {
  const content = h('div', { class: 'annonce annonce--erreur' }, h('span', {}, text, ...(way ? [' ', externalLink(way.label, way.href, words().popup.newTab, { marked: true })] : [])), undo ? undoing() : null, action ? button(action) : null, button({ label: words().close, symbol: 'close', iconOnly: true, act: undo ? hush : pass }))
  clear()
  if (undo) pending = { content, act: undo, until: Infinity }
  loud.replaceChildren(content)
  reveal()
}

export function tell(text: string): void {
  clearTimeout(whisper)
  whisper = setTimeout(() => { voice.textContent = text }, TELL_MS)
}

export function reversible(): boolean {
  return pending !== null && pending.until > Date.now()
}

export function turn(): void {
  if (pending && loud.contains(pending.content)) return
  if (loud.hasChildNodes() || !reversible()) return pass()
  clearTimeout(timer)
  timer = setTimeout(clear, TURNED_MS)
}

export function revert(): unknown {
  const act = pending?.act
  hush()
  return act?.()
}

function parse(value: string | number | null): Date | null {
  if (value === null) return null
  const date = new Date(typeof value === 'string' && !/(Z|[+-]\d\d:?\d\d)$/.test(value) ? `${value}Z` : value)
  return Number.isNaN(date.getTime()) ? null : date
}

function show(value: string | number | null, options: Intl.DateTimeFormatOptions): string | null {
  const date = parse(value)
  return date && new Intl.DateTimeFormat(document.documentElement.lang === 'fr' ? 'fr-FR' : 'en-GB', options).format(date).replace(/^(\d+) /, '$1\u00a0')
}

export function formatDate(value: string | number | null): string | null {
  return show(value, { day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatMoment(value: number): string {
  const today = new Date(value).toDateString() === new Date().toDateString()
  return show(value, { ...(today ? {} : { day: 'numeric', month: 'long' }), hour: '2-digit', minute: '2-digit' }) ?? ''
}

export function externalLink(label: string, href: string, newTab: string, { className, marked = false }: { className?: string; marked?: boolean } = {}): HTMLAnchorElement {
  return h('a', { href, 'class': className, 'target': '_blank', 'rel': 'noopener noreferrer', 'aria-label': `${label} (${newTab})` }, h('span', { text: label }), marked ? icon('external') : null)
}
