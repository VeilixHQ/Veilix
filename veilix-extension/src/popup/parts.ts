import { address, button, copyButton, h, icon, tile, type ICONS } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import type { Alias } from '../lib/types.ts'
import { announce } from '../lib/window.ts'
import type { App, Made, Origin } from './state.ts'

export function describe(alias: Alias): string {
  return alias.label ?? alias.sites[0] ?? alias.address
}

export function copier(app: App, value: string, label = app.t.popup.copy(value)): HTMLButtonElement {
  return copyButton(label, app.t.panel.copied, () => app.copy(value))
}

export function section(title: string | null, ...content: (Node | null | false)[]): HTMLElement {
  return h('section', { class: 'section' }, title ? h('h2', { class: 'section__titre', text: title }) : null, ...content)
}

export function heading(title: string, aside: Node | string | null): HTMLElement {
  return h('div', { class: 'section__tete' }, h('h2', { class: 'section__titre', text: title }), typeof aside === 'string' ? h('span', { class: 'discret', text: aside }) : aside)
}

export function warning(text: string): HTMLElement {
  return h('p', { class: 'avis avis--erreur', role: 'alert', text })
}

export function ghosts(count: number): HTMLElement {
  return h('ul', { 'class': 'carte', 'aria-hidden': 'true' }, ...Array.from({ length: count }, () => h('li', { class: 'fantome' }, h('span', { class: 'fantome__vignette' }), h('span', { class: 'fantome__lignes' }, h('span'), h('span')))))
}

let menu: HTMLElement | null = null

export function afterMenu(act: () => void): void {
  if (menu?.matches(':popover-open')) menu.addEventListener('toggle', act, { once: true })
  else act()
}

type Entry = { label: string; symbol: keyof typeof ICONS; act: () => unknown }

function openMenu(trigger: HTMLElement, label: string, entries: Entry[]): void {
  menu?.remove()
  const list = h('div', { 'class': 'menu', 'popover': 'auto', 'role': 'group', 'aria-label': label }, ...entries.map(entry => button({ label: entry.label, symbol: entry.symbol, kind: 'ghost', act: () => {
    list.hidePopover()
    return entry.act()
  } })))
  menu = list
  list.addEventListener('toggle', event => {
    const open = (event as ToggleEvent).newState === 'open'
    trigger.setAttribute('aria-expanded', String(open))
    if (open) return
    moved.abort()
    list.remove()
  })
  list.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault()
      list.hidePopover()
      trigger.focus()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [...list.querySelectorAll('button')]
    const next = items.indexOf(document.activeElement as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1)
    items.at(next % items.length)?.focus()
  })
  const moved = new AbortController()
  const follow = () => {
    const place = trigger.getBoundingClientRect()
    const area = document.querySelector('main')!.getBoundingClientRect()
    if (place.bottom <= area.top || place.top >= area.bottom) return list.hidePopover()
    const above = place.bottom + list.offsetHeight + 8 > area.bottom
    list.style.left = `${Math.max(8, place.right - list.offsetWidth)}px`
    list.style.top = `${Math.max(8, above ? place.top - list.offsetHeight - 4 : place.bottom + 4)}px`
  }
  trigger.after(list)
  list.showPopover()
  follow()
  list.querySelector('button')?.focus({ preventScroll: true })
  addEventListener('scroll', follow, { capture: true, passive: true, signal: moved.signal })
  addEventListener('resize', follow, { signal: moved.signal })
}

export async function toggleAlias(app: App, alias: Alias, focus?: string): Promise<void> {
  const active = alias.status === 'disabled'
  if (!await app.act({ type: 'alias:active', id: alias.id, active })) return
  await app.load()
  app.draw(focus)
  announce(active ? app.t.popup.enabled : app.t.popup.disabled)
}

export function row(app: App, alias: Alias): HTMLElement {
  const p = app.t.popup
  const name = describe(alias)
  const unnamed = name === alias.address
  const state = alias.status !== 'active' ? { kind: alias.status, text: app.t.status[alias.status] } : alias.leakAt ? { kind: 'pending', text: p.toCheck } : null
  const more = button({ label: p.actions(name), kind: 'ghost', symbol: 'more', iconOnly: true, act: () => openMenu(more, p.actions(name), [
    ...(app.fillable && alias.status !== 'disabled' ? [{ label: p.insert, symbol: 'insert' as const, act: () => app.insert(alias) }] : []),
    { label: alias.status === 'disabled' ? p.enable : p.disable, symbol: alias.status === 'disabled' ? 'check' : 'stop', act: () => toggleAlias(app, alias, `[data-actions="${alias.id}"]`) },
    { label: p.open, symbol: 'next', act: () => app.open(alias.id) },
  ]) })
  more.dataset.actions = String(alias.id)
  more.setAttribute('aria-expanded', 'false')
  return h('li', { class: alias.status === 'disabled' ? 'alias alias--eteint' : 'alias' },
    h('button', { 'type': 'button', 'class': 'alias__ouvrir', 'data-alias': alias.id, 'aria-label': [p.details(name), state?.text ?? app.t.status.active].join(', '), 'on': { click: () => app.open(alias.id) } },
      tile(unnamed ? null : name),
      h('span', { class: 'alias__texte' },
        unnamed && !state ? null : h('span', { class: 'alias__titre' }, unnamed ? null : h('span', { class: 'alias__nom', text: name }), state ? h('span', { class: `etat etat--${state.kind}`, text: state.text }) : null),
        h('span', { class: 'alias__adresse', text: alias.address }))),
    copier(app, alias.address),
    more)
}

export function list(app: App, aliases: Alias[]): HTMLElement {
  return h('ul', { class: 'carte' }, ...aliases.map(alias => row(app, alias)))
}

export function madeFrom(app: App, from: Origin): Made | null {
  return app.made?.from === from ? app.made : null
}

export function result(app: App, made: Made): Node[] {
  const { t, fillable } = app
  const { alias, reused, regenerable } = made.value
  const site = made.host ? alias.sites[0] ?? made.host : null
  const copyWide = button({ label: t.panel.copy, name: t.popup.copy(alias.address), kind: fillable ? 'secondary' : 'primary', symbol: 'copy', block: true, act: async () => { if (await app.copy(alias.address)) announce(t.panel.copied) } })
  return [
    h('p', { class: 'heros__fait', role: 'status' }, icon('check'), h('span', { text: reused ? t.popup.reused : site ? t.generate.createdFor(site) : t.popup.created })),
    address(alias.address, 'heros__adresse'),
    ...(alias.status === 'pending' ? [h('p', { class: 'avis avis--attention', text: t.panel.pending })] : []),
    h('div', { class: fillable ? 'paire' : 'actions' }, fillable ? button({ label: t.popup.insert, kind: 'primary', symbol: 'insert', block: true, act: () => app.insert(alias) }) : null, copyWide),
    ...(regenerable ? [button({ label: t.panel.regenerate, kind: 'ghost', block: true, act: () => app.make(made.from, made.host, made.choice, () => ask({ type: 'regenerate', id: alias.id, host: made.host, choice: made.choice })) })] : []),
  ]
}
