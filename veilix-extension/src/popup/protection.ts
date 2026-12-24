import type { Filter } from '../lib/aliases.ts'
import { button, h, icon, svg, type ICONS } from '../lib/dom.ts'
import type { Alias } from '../lib/types.ts'
import { describe, ghosts, section } from './parts.ts'
import { PAGE } from './aliases.ts'
import type { App, View } from './state.ts'

const RADIUS = 62
const AROUND = 2 * Math.PI * RADIUS
const OPENING = 0.75

function gauge(safe: number, total: number, app: App): HTMLElement {
  const arc = (share: number, name: string) => svg('circle', { 'cx': 80, 'cy': 80, 'r': RADIUS, 'class': name, 'stroke-dasharray': `${AROUND * OPENING * share} ${AROUND}` })
  return h('div', { class: 'jauge' },
    svg('svg', { 'viewBox': '0 0 160 142', 'aria-hidden': 'true' }, svg('g', { transform: 'rotate(135 80 80)' }, arc(1, safe < total ? 'jauge__fond jauge__fond--alerte' : 'jauge__fond'), ...(safe ? [arc(safe / total, 'jauge__trait')] : []))),
    h('p', { 'aria-label': app.t.protection.ratio(safe, total), 'role': 'img' }, h('strong', { text: `${safe} / ${total}` }), h('span', { text: app.t.protection.safe })))
}

type Point = { symbol: keyof typeof ICONS; tone: 'alerte' | 'bien' | 'neutre'; title: string; help: string; act?: () => void }

function point({ symbol, tone, title, help, act }: Point): HTMLElement {
  const content = [
    h('span', { class: `vignette vignette--${tone}` }, icon(symbol)),
    h('span', { class: 'point__texte' }, h('span', { class: 'point__titre', text: title }), h('span', { class: 'discret', text: help })),
  ]
  return h('li', {}, act ? h('button', { type: 'button', class: 'point', on: { click: act } }, ...content, icon('next')) : h('div', { class: 'point' }, ...content))
}

export const protection: View = app => {
  const p = app.t.protection
  if (!app.data.snapshot) return app.data.problem ? [] : [h('div', { 'class': 'fantome fantome--jauge', 'aria-hidden': 'true' }), ghosts(3)]
  const all = app.aliases()
  if (!all.length) return [h('div', { class: 'carte vide' }, h('p', { text: p.empty }), h('p', { class: 'discret', text: p.emptyHelp }), button({ label: app.t.generate.act, kind: 'primary', symbol: 'plus', act: () => app.go('generate', '.tete h1') }))]
  const show = (aliases: Alias[], filter: Filter) => () => {
    const [only] = aliases
    if (aliases.length === 1 && only) return app.open(only.id)
    Object.assign(app.listing, { query: '', filter, open: true, shown: PAGE })
    app.go('aliases', '.tete h1')
  }
  const leaks = all.filter(alias => alias.leakAt)
  const stopped = all.filter(alias => alias.blocked > 0)
  const unlinked = all.filter(alias => !alias.sites.length)
  const pending = all.filter(alias => alias.status === 'pending')
  const blocked = stopped.reduce((sum, alias) => sum + alias.blocked, 0)
  const [leak] = leaks
  return [
    h('section', { class: 'bilan' }, gauge(all.length - leaks.length, all.length, app), h('h2', { text: leaks.length ? p.check(leaks.length) : p.clear })),
    section(null, h('ul', { class: 'carte' },
      point({ symbol: leak ? 'warn' : 'check', tone: leak ? 'alerte' : 'bien', title: p.leaks(leaks.length), help: !leak ? p.leakNone : leaks.length > 1 ? p.leakMany : p.leakOne(describe(leak)), ...(leak ? { act: show(leaks, 'leak') } : {}) }),
      pending.length ? point({ symbol: 'mail', tone: 'alerte', title: p.pending(pending.length), help: p.pendingHelp, act: show(pending, 'pending') }) : null,
      point({ symbol: 'stop', tone: blocked ? 'bien' : 'neutre', title: p.blocked(blocked), help: blocked ? p.blockedHelp : p.blockedNone, ...(blocked ? { act: show(stopped, 'blocked') } : {}) }),
      point({ symbol: 'link', tone: 'neutre', title: p.unlinked(unlinked.length), help: unlinked.length ? p.unlinkedHelp : p.unlinkedNone, ...(unlinked.length ? { act: show(unlinked, 'unlinked') } : {}) }))),
  ]
}
