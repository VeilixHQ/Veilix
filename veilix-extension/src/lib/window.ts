import { h } from './dom.ts'
import { resolveLang } from './lang.ts'
import { TEXTS, type Texts } from './texts.ts'
import { onSystemTheme, resolveTheme } from './theme.ts'
import type { Settings } from './types.ts'

const ANNOUNCE_MS = 3200
let current: Settings | null = null
let timer: ReturnType<typeof setTimeout> | undefined

function paint(): void {
  if (current) document.documentElement.dataset.theme = resolveTheme(current.theme)
}

onSystemTheme(paint)

export function dressWindow(settings: Settings): Texts {
  current = settings
  paint()
  const lang = resolveLang(settings.lang)
  document.documentElement.lang = lang
  return TEXTS[lang]
}

const live = h('div', { role: 'status' })

export function announce(text: string): void {
  if (!live.isConnected) document.body.append(live)
  live.replaceChildren(h('div', { class: 'annonce', text }))
  clearTimeout(timer)
  timer = setTimeout(() => live.replaceChildren(), ANNOUNCE_MS)
}

export function formatDate(value: string | number | null): string | null {
  if (value === null) return null
  const date = new Date(typeof value === 'string' && !/(Z|[+-]\d\d:?\d\d)$/.test(value) ? `${value}Z` : value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(document.documentElement.lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

export function externalLink(label: string, href: string, newTab: string, ...children: Node[]): HTMLAnchorElement {
  return h('a', { href, 'target': '_blank', 'rel': 'noopener noreferrer', 'aria-label': `${label} (${newTab})` }, h('span', { text: label }), ...children)
}
