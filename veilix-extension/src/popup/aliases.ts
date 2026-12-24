import { forSite, matchesFilter, matchesQuery, sortAliases, type Filter, type SortOrder } from '../lib/aliases.ts'
import { button, chooser, h, icon } from '../lib/dom.ts'
import type { Alias } from '../lib/types.ts'
import { ghosts, heading, list, section } from './parts.ts'
import type { App, View } from './state.ts'

const FILTERS: Filter[] = ['all', 'active', 'disabled', 'pending', 'leak', 'blocked', 'unlinked']
const SORTS: SortOrder[] = ['recent', 'used', 'name']
export const PAGE = 40

function picker<T extends string>(id: string, label: string, values: readonly T[], names: Record<T, string>, value: T, change: (value: T) => void): HTMLElement {
  const select = h('select', { id, class: 'saisie', on: { change: () => change(select.value as T) } }, ...values.map(item => h('option', { value: item, text: names[item] })))
  select.value = value
  return h('div', { class: 'champ' }, h('label', { for: id, text: label }), chooser(select))
}

function groups(app: App, zone: HTMLElement): void {
  const p = app.t.popup
  const { listing } = app
  const all = app.aliases()
  const narrowed = listing.filter !== 'all' || listing.query.trim() !== ''
  const chosen = sortAliases(all.filter(alias => matchesFilter(alias, listing.filter) && matchesQuery(alias, listing.query)), listing.sort, app.data.recents)
  const here = narrowed ? [] : forSite(all, app.host)
  const reset = () => {
    Object.assign(listing, { query: '', filter: 'all', shown: PAGE })
    app.draw('#recherche')
  }
  const showAll = () => {
    listing.shown = chosen.length
    groups(app, zone)
    zone.querySelectorAll<HTMLElement>('[data-alias]')[here.length + PAGE]?.focus()
  }
  const block = (title: string, aliases: Alias[], shown = aliases.length) => h('section', { class: 'section' }, heading(title, String(aliases.length)), list(app, aliases.slice(0, shown)))
  if (!all.length) return zone.replaceChildren(h('div', { class: 'carte vide' }, h('p', { text: p.empty }), h('p', { class: 'discret', text: p.emptyHelp }), button({ label: app.t.generate.act, kind: 'primary', symbol: 'plus', act: () => app.go('generate', '.tete h1') })))
  if (!chosen.length) return zone.replaceChildren(h('div', { class: 'carte vide', role: 'status' }, h('p', { text: p.noMatch }), button({ label: p.clearFilter, act: reset })))
  zone.replaceChildren(
    ...(here.length ? [block(p.forSite(app.data.site ?? ''), here)] : []),
    block(narrowed ? p.results : p.all, chosen, listing.shown),
    ...(chosen.length > listing.shown ? [button({ label: p.showAll(chosen.length), block: true, act: showAll })] : []),
    ...(narrowed ? [button({ label: p.clearFilter, kind: 'ghost', block: true, act: reset })] : []))
}

export const aliases: View = app => {
  const p = app.t.popup
  const { listing } = app
  if (!app.data.snapshot) return app.data.problem ? [] : [ghosts(6)]
  const zone = h('div', { class: 'groupes' })
  groups(app, zone)
  if (app.aliases().length < 2) return [zone]
  const search = h('input', { 'id': 'recherche', 'type': 'search', 'class': 'saisie', 'autocomplete': 'off', 'spellcheck': 'false', 'placeholder': p.search, 'aria-label': p.search, 'on': { input: () => { Object.assign(listing, { query: search.value, shown: PAGE }); groups(app, zone) } } })
  search.value = listing.query
  const tools = h('div', { id: 'outils', class: 'outils', hidden: !listing.open },
    picker('filtre', p.filter, FILTERS, p.filters, listing.filter, value => { Object.assign(listing, { filter: value, shown: PAGE }); groups(app, zone) }),
    picker('tri', p.sort, SORTS, p.sorts, listing.sort, value => { listing.sort = value; groups(app, zone) }))
  const toggle = button({ label: p.options, symbol: 'filter', iconOnly: true, act: () => {
    listing.open = !listing.open
    tools.hidden = !listing.open
    toggle.setAttribute('aria-expanded', String(listing.open))
  } })
  toggle.setAttribute('aria-expanded', String(listing.open))
  toggle.setAttribute('aria-controls', 'outils')
  return [section(null, h('div', { class: 'barre' }, h('div', { class: 'recherche' }, icon('search'), search), toggle), tools), zone]
}
