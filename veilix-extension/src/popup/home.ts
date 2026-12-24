import { forSite, newestFirst, sortAliases } from '../lib/aliases.ts'
import { address, button, h, spinner, tile } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import type { Alias } from '../lib/types.ts'
import { copier, describe, ghosts, heading, list, madeFrom, result, section, warning } from './parts.ts'
import type { App, View } from './state.ts'

const SHOWN = { small: 3, large: 6 }
const HERE = 2

function known(app: App, alias: Alias, named: boolean): HTMLElement {
  const dimmed = alias.status !== 'active'
  return h('div', { class: 'heros__alias' }, h('span', { class: 'heros__texte' },
    named || dimmed ? h('span', { class: 'heros__note', text: [named ? describe(alias) : null, dimmed ? app.t.status[alias.status] : null].filter(Boolean).join(', ') }) : null,
    address(alias.address, 'heros__adresse')), copier(app, alias.address))
}

function hero(app: App): HTMLElement {
  const { t, data, host, fillable } = app
  const p = t.popup
  const matches = forSite(app.aliases(), host)
  const made = madeFrom(app, 'home')
  const [first] = matches
  const insertable = fillable && matches.length === 1 && first?.status !== 'disabled' ? first : undefined
  const create = () => app.make('home', host, null, () => ask({ type: 'create', host, another: first !== undefined }))
  const offer = button({ label: insertable ? p.newAlias : first ? p.another : host ? p.createHere : p.create, kind: insertable ? 'secondary' : 'primary', symbol: 'plus', block: true, act: create })
  const summary = !host ? (app.large ? p.newAliasHelp : p.noSite) : first ? p.knownHere(matches.length) : p.noneHere
  return h('section', { class: 'heros' },
    made ? null : h('div', { class: 'heros__site' }, tile(host ? data.site : null), h('div', {}, h('h2', { text: data.site ?? p.newAlias }), h('p', { text: summary }))),
    ...(made ? result(app, made) : matches.slice(0, HERE).map(alias => known(app, alias, matches.length > 1))),
    app.failure?.from === 'home' ? warning(t.errors[app.failure.code]) : null,
    app.busy === 'home' ? spinner(t.panel.creating) : made ? null : h('div', { class: insertable ? 'paire' : 'actions' }, insertable ? button({ label: p.insert, kind: 'primary', symbol: 'insert', block: true, act: () => app.insert(insertable) }) : null, offer))
}

function figures(app: App): HTMLElement | null {
  const account = app.data.snapshot?.account
  const total = (read: (alias: Alias) => number) => app.aliases().reduce((sum, alias) => sum + read(alias), 0)
  const format = new Intl.NumberFormat(document.documentElement.lang)
  const forwarded = total(alias => alias.forwarded)
  const blocked = total(alias => alias.blocked)
  const figure = (value: number, label: string) => h('div', {}, h('dt', { text: label }), h('dd', { text: format.format(value) }))
  return h('dl', { class: 'chiffres' },
    account ? figure(account.used, app.t.popup.quota(account.quota, account.used)) : null,
    figure(forwarded, app.t.popup.forwarded(forwarded)),
    figure(blocked, app.t.popup.blocked(blocked)))
}

function recent(app: App): HTMLElement {
  const p = app.t.popup
  const room = app.large ? SHOWN.large : SHOWN.small
  const aliases = app.aliases()
  if (!aliases.length) return section(p.latest, h('div', { class: 'carte vide' }, h('p', { text: p.empty }), h('p', { class: 'discret', text: p.emptyHelp })))
  const used = sortAliases(aliases.filter(alias => app.data.recents.some(item => item.id === alias.id)), 'used', app.data.recents)
  const enough = used.length > 1 || used.length === aliases.length
  const chosen = enough ? used : [...aliases].sort(newestFirst)
  return h('section', { class: 'section' },
    heading(enough ? p.recent : p.latest, aliases.length > 1 ? button({ label: p.seeAll, kind: 'ghost', act: () => app.go('aliases', '.tete h1') }) : null),
    list(app, chosen.slice(0, room)))
}

export const home: View = app => app.data.snapshot
  ? [hero(app), figures(app), recent(app)].filter(part => part !== null)
  : app.data.problem ? [] : [h('div', { 'class': 'fantome fantome--heros', 'aria-hidden': 'true' }), ghosts(3)]
