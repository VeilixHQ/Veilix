import { forSite, matchesFilter, matchesQuery, roomLeft, sortAliases, type Filter } from '../lib/aliases.ts'
import { button, chooser, h, icon } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import type { Alias, SortOrder } from '../lib/types.ts'
import { tell } from '../lib/window.ts'
import { aide, brief, doubtful, facts, ghosts, heading, list, section } from './parts.ts'
import type { App, View } from './state.ts'

const FILTERS: Filter[] = ['all', 'active', 'disabled', 'pending', 'leak', 'blocked', 'unlinked']
const SORTS: SortOrder[] = ['recent', 'used', 'name', 'blocked']
const TOLD: Filter[] = ['leak', 'pending', 'disabled']
const NAMED = 3
export const PAGE = 40
let anchor: number | null = null
let stretched = false

function picker<T extends string>(id: string, label: string, values: readonly T[], names: Record<T, string>, value: T, change: (value: T) => void): HTMLElement {
  const select = h('select', { id, class: 'saisie', on: { change: () => change(select.value as T) } }, ...values.map(item => h('option', { value: item, text: names[item] })))
  select.value = value
  return h('div', { class: 'champ' }, h('label', { for: id, text: label }), chooser(select))
}

function chosen(app: App, except: Alias[] = []): Alias[] {
  const { filter, query, sort } = app.listing
  return sortAliases(app.aliases().filter(alias => !except.includes(alias) && matchesFilter(alias, filter) && (filter !== 'leak' || doubtful(app, alias)) && matchesQuery(alias, query)), sort, app.data.recents)
}

export function tally(app: App): number {
  return chosen(app).length
}

function pickable(app: App, alias: Alias, picked: Set<number>): HTMLElement {
  const box = h('input', { type: 'checkbox', class: 'coche', id: `choix-${alias.id}`, checked: picked.has(alias.id), on: { click: event => { stretched = event.shiftKey }, change: () => {
    const shown = chosen(app).map(item => item.id)
    const from = stretched && anchor !== null ? shown.indexOf(anchor) : -1
    const to = shown.indexOf(alias.id)
    const reached = from < 0 ? [alias.id] : shown.slice(Math.min(from, to), Math.max(from, to) + 1)
    for (const id of reached) box.checked ? picked.add(id) : picked.delete(id)
    anchor = alias.id
    app.draw()
  } } })
  return h('li', {}, h('label', { class: alias.status === 'disabled' ? 'alias alias--choix alias--eteint' : 'alias alias--choix' }, box, h('span', { class: 'alias__ouvrir' }, ...facts(app, alias, {}))))
}

export function results(app: App): HTMLElement {
  const p = app.t.popup
  const { listing } = app
  const all = app.aliases()
  const account = app.data.snapshot?.account
  const { picked } = listing
  const narrowed = listing.filter !== 'all' || listing.query.trim() !== ''
  const here = narrowed || picked ? [] : forSite(all, app.host)
  const found = chosen(app, here)
  const clear = (kind: 'ghost' | 'secondary') => button({ label: listing.filter === 'all' ? p.clearSearch : p.clearFilter, kind, act: () => app.reset() })
  if (!found.length && !here.length) {
    const searched = listing.query.trim() !== ''
    const filtered = listing.filter !== 'all'
    const widen = button({ label: p.searchAll, act: () => { Object.assign(listing, { filter: 'all', shown: PAGE }); app.draw('#recherche') } })
    return h('div', { class: 'section' },
      app.large && listing.open ? tools(app) : null,
      h('p', { class: 'second', text: !filtered ? p.noMatch : searched ? p.noMatchIn(p.filters[listing.filter]) : p.noneIn(p.filters[listing.filter]) }),
      h('div', { class: 'boutons' }, searched && filtered ? widen : clear('secondary')))
  }
  const visible = found.slice(0, listing.shown)
  const showAll = () => {
    listing.shown = found.length
    app.draw(`[data-alias="${found[visible.length]?.id}"]`)
  }
  const title = listing.query.trim() ? listing.filter === 'all' ? p.found(found.length) : p.foundIn(p.found(found.length), p.filters[listing.filter]) : listing.filter !== 'all' ? p.counted(p.filters[listing.filter], found.length) : here.length ? p.rest : null
  const pick = picked || found.length < 2 || app.tab !== 'aliases' ? null : button({ label: p.select, name: p.selectName, kind: 'ghost', act: () => { anchor = null; listing.picked = new Set(); app.draw('.coche') } })
  if (pick) pick.id = 'selectionner'
  const told = listing.query.trim() ? null : listing.filter === 'pending' ? app.t.protection.pendingHelp : listing.filter === 'leak' ? app.t.protection.why(found.length) : null
  const explain = told ? h('p', { class: 'texte', text: told }) : null
  const adjust = app.large && app.tab === 'aliases' && !picked ? optionsButton(app) : null
  const quota = account?.quota ? p.quota(account.used, account.quota) : null
  return h('div', { class: 'groupes' },
    here.length ? section(app.data.site ?? '', null, list(app, here, { here: true })) : null,
    found.length ? h('section', { class: 'section' },
      heading(`${title ?? p.total(found.length)}${listing.open || found.length < 2 ? '' : p.sorted[listing.sort]}`, narrowed || pick || adjust ? h('div', { class: 'section__gestes' }, narrowed ? clear('ghost') : null, adjust, pick) : null),
      app.large && listing.open ? tools(app) : null,
      explain,
      picked ? h('ul', { class: 'liste' }, ...visible.map(alias => pickable(app, alias, picked))) : list(app, visible, { marked: !TOLD.includes(listing.filter) })) : null,
    found.length > visible.length ? button({ label: p.showAll(found.length), act: showAll }) : null,
    narrowed || !quota || app.tab !== 'aliases' ? null : h('p', { class: 'discret' }, quota, ' ', aide(app, 'room')))
}

function choosing(app: App, picked: Set<number>): HTMLElement {
  const p = app.t.popup
  const selected = sortAliases(app.aliases().filter(alias => picked.has(alias.id)), app.listing.sort, app.data.recents)
  const active = selected.length > 0 && selected.every(alias => alias.status === 'disabled')
  const found = chosen(app)
  const hidden = selected.filter(alias => !found.includes(alias)).length
  const stop = () => {
    app.listing.picked = null
    app.draw('#selectionner')
  }
  const apply = () => app.batch(active ? 'on' : 'off', selected.filter(alias => (alias.status === 'disabled') === active).map(alias => alias.id))
  const erase = () => app.batch('remove', selected.map(alias => alias.id))
  const left = roomLeft(app.data.snapshot?.account)
  const crowded = active && selected.length > left
  const idle = !selected.length || app.offline || app.working
  const ways = h('div', { class: 'boutons' })
  const offer = () => ways.replaceChildren(
    button({ label: active ? p.enable : p.disable, kind: 'primary', disabled: idle || crowded, act: apply }),
    button({ label: app.t.panel.copy, disabled: !selected.length, act: () => app.copyAll(selected) }),
    remove)
  const back = () => {
    offer()
    gestures.hidden = false
    zone.removeAttribute('data-annulable')
    remove.focus()
  }
  const remove = button({ label: p.deleteShort, kind: 'retrait', disabled: idle, act: () => {
    zone.dataset.annulable = ''
    gestures.hidden = true
    ways.replaceChildren(h('div', { class: 'confirmation' }, h('h2', { text: p.removeManyTitle(selected.length), tabindex: '-1' }), h('p', { class: 'texte', text: p.namely(selected.slice(0, selected.length > NAMED + 1 ? NAMED : NAMED + 1).map(brief), selected.length) }), h('p', { class: 'second', text: p.removeManyHelp }), h('div', { class: 'boutons' }, button({ label: p.removeConfirm, kind: 'final', act: erase }), active ? null : button({ label: p.disableInstead, act: apply }), button({ label: p.keep(selected.length), kind: 'ghost', act: back }))))
    ways.querySelector('h2')?.focus()
  } })
  const gestures = h('div', { class: 'section__gestes' },
    button({ label: p.selectAll, kind: 'ghost', disabled: found.every(alias => picked.has(alias.id)), act: () => { found.forEach(alias => picked.add(alias.id)); app.draw() } }),
    button({ label: p.unselect, kind: 'ghost', act: stop }))
  offer()
  const zone = h('section', { 'class': 'bande bande--choix', 'aria-label': p.select, 'on': { cancel: back } },
    h('div', { class: 'section__tete' }, h('p', { class: 'bande__compte', role: 'status', text: `${p.selected(selected.length)}${hidden ? p.masked(hidden) : ''}` }), gestures),
    crowded ? h('p', { class: 'second', text: p.roomFor(left) }) : null,
    ways)
  return zone
}

function tools(app: App): HTMLElement {
  const p = app.t.popup
  const { listing } = app
  return h('div', { id: 'outils', class: 'outils' },
    picker('filtre', p.filter, FILTERS, p.filters, listing.filter, value => { Object.assign(listing, { filter: value, shown: PAGE }); app.draw(); tell(p.found(tally(app))) }),
    picker('tri', p.sort, SORTS, p.sorts, listing.sort, value => { listing.sort = value; void ask({ type: 'settings:save', changes: { sort: value } }); app.draw() }))
}

export function optionsButton(app: App): HTMLButtonElement {
  const { listing } = app
  const { options, filters } = app.t.popup
  const toggle = button({ label: listing.filter === 'all' || app.large ? options : `${options} (${filters[listing.filter]})`, kind: 'ghost', symbol: 'filter', iconOnly: !app.large, act: () => {
    listing.open = !listing.open
    app.draw(listing.open ? '#filtre' : '#options')
  } })
  toggle.id = 'options'
  toggle.classList.toggle('btn--actif', listing.filter !== 'all')
  toggle.setAttribute('aria-expanded', String(listing.open))
  return toggle
}

export const aliases: View = app => {
  const p = app.t.popup
  const { listing } = app
  if (!app.data.snapshot) return app.data.problem && !app.syncing ? [] : [ghosts(7)]
  if (!app.aliases().length) return [section(p.emptyTitle, null, h('p', { class: 'texte', text: p.empty }), h('p', { class: 'texte', text: p.emptyHow }), h('div', { class: 'boutons' }, button({ label: p.fresher, kind: 'primary', act: () => app.compose() }), aide(app, 'inbox')))]
  return [listing.picked ? choosing(app, listing.picked) : null, listing.open && !app.large ? tools(app) : null, results(app)].filter(part => part !== null)
}

export function searchBox(app: App, input: HTMLInputElement): HTMLElement {
  const wipe = button({ label: app.t.popup.clearSearch, kind: 'ghost', symbol: 'close', iconOnly: true, act: () => app.reset() })
  return h('search', { class: 'recherche' }, icon('search'), input, wipe, h('kbd', { 'aria-hidden': 'true', 'text': '/' }))
}
