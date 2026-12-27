import { forSite, sortAliases, waits } from '../lib/aliases.ts'
import { address, button, h, spinner } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { belongsTo } from '../lib/sites.ts'
import type { Alias } from '../lib/types.ts'
import { announce, formatDate } from '../lib/window.ts'
import { results } from './aliases.ts'
import { aide, copier, copiesWide, domainNotice, doubtful, full, fullWays, ghosts, latestFirst, list, madeFrom, result, section, signal, suspect, unfinished, uses, waiting, warning } from './parts.ts'
import type { App, View } from './state.ts'

const SHOWN = { small: 4, large: 8 }
const HERE = 2
const NEARLY_FULL = 0.9

function known(app: App, alias: Alias, wide: boolean): (Node | null)[] {
  const { t } = app
  const p = t.popup
  const note = [alias.label, alias.status === 'disabled' ? alias.label ? t.status.disabled.toLowerCase() : t.status.disabled : null].filter(Boolean).join(', ')
  return [
    h('div', { class: 'bande__alias' }, h('div', {}, address(alias.address, 'bande__adresse'), note ? h('p', { class: 'second', text: note }) : null), wide ? null : copier(app, alias.address)),
    alias.status === 'pending' ? signal(t.panel.pending) : doubtful(app, alias) ? signal(p.leak(formatDate(alias.leakAt))) : null,
  ]
}

export function room(app: App): HTMLElement | null {
  const account = app.data.snapshot?.account
  if (!account?.quota || account.used < account.quota * NEARLY_FULL) return null
  const left = account.quota - account.used
  return h('p', { class: 'second' }, left > 0 ? app.t.popup.left(left) : app.t.popup.full(account.quota), ' ', aide(app, 'room'))
}

function muted(app: App): HTMLElement | null {
  const { t, host, data } = app
  const { mutedSites } = data.settings
  if (!host || !mutedSites.some(name => belongsTo(host, name))) return null
  const write = async (names: string[]): Promise<boolean> => {
    if (!await app.act({ type: 'settings:save', changes: { mutedSites: names } })) return false
    await app.load()
    app.draw('.bande .btn')
    return true
  }
  const speak = async () => { if (await write(mutedSites.filter(name => !belongsTo(host, name)))) announce(t.popup.unmuted(data.site ?? host), { undo: () => write(mutedSites) }) }
  return h('p', { class: 'second' }, t.popup.mutedHere, ' ', h('button', { type: 'button', class: 'lien', text: t.popup.unmute, on: { click: () => { void speak() } } }))
}

function unfillable(app: App): HTMLElement | null {
  const p = app.t.popup
  if (app.page === 'fieldless') return h('p', { class: 'second' }, p.noField, ' ', aide(app, 'silent'))
  if (app.page === 'closed') return h('p', { class: 'second', text: p.closed })
  if (app.page === 'asleep') return h('p', { class: 'second' }, p.asleep, ' ', h('button', { type: 'button', class: 'lien', text: p.reload, on: { click: () => app.reload() } }))
  return null
}

function band(app: App): HTMLElement {
  const { t, data, host, fillable } = app
  const p = t.popup
  const made = madeFrom(app, 'home')
  if (made) return result(app, made)
  const matches = forSite(app.aliases(), host)
  const [first] = matches
  const only = matches.length === 1 ? first : undefined
  const direct = fillable && data.settings.insert === 'direct'
  const create = () => app.make({ from: 'home', host, choice: null, work: () => ask({ type: 'create', host, another: first !== undefined }), direct })
  const blocked = full(app)
  const suspected = only && doubtful(app, only) ? only : null
  const offer = suspected ? button({ label: p.verify, kind: 'primary', act: () => app.open(suspected.id) }) : blocked ? null : button({ label: first ? direct ? p.anotherInsert : p.another : direct ? p.createInsert : p.create, kind: first ? 'secondary' : 'primary', disabled: app.offline, act: create })
  const every = matches.length > HERE ? button({ label: p.seeHere(matches.length), kind: 'ghost', act: () => app.go('aliases', '.tete h1') }) : null
  return h('section', { class: 'bande' },
    data.site ? h('h2', { text: data.site }) : null,
    ...(only ? known(app, only, copiesWide(app, only, offer)) : first ? [list(app, matches.slice(0, HERE), { here: true })] : [h('p', { class: 'second', text: host ? p.noneHere : app.own ? p.ownSite : p.noSite })]),
    app.failure?.from === 'home' ? warning(app, app.failure.code, app.failure.again) : null,
    app.busy === 'home' ? spinner(t.panel.creating) : only ? uses(app, only, offer) : offer || every ? h('div', { class: 'boutons' }, offer, every) : null,
    app.failure?.from === 'home' && blocked ? null : room(app),
    muted(app) ?? unfillable(app),
    blocked && !first && app.failure?.from !== 'home' ? fullWays(app) : null)
}

function recent(app: App): HTMLElement | null {
  const p = app.t.popup
  const all = app.aliases()
  if (!all.length) return section(p.emptyTitle, null, h('p', { class: 'texte', text: p.empty }), h('p', { class: 'texte', text: p.emptyHow }), aide(app, 'inbox'))
  const here = forSite(all, app.host)
  const others = all.filter(alias => !here.includes(alias) && alias.status !== 'disabled' && !(app.large && doubtful(app, alias)))
  if (!others.length) return null
  const used = sortAliases(others.filter(alias => app.data.recents.some(item => item.id === alias.id)), 'used', app.data.recents)
  const chosen = [...used, ...latestFirst(others.filter(alias => !used.includes(alias)))]
  return section(p.recent, button({ label: p.seeAll, kind: 'ghost', act: () => app.go('aliases', '.tete h1') }), list(app, chosen.slice(0, app.large ? SHOWN.large : SHOWN.small), { wide: app.large }))
}

function remaining(app: App): HTMLElement | null {
  const { swaps } = app.data
  const formers = app.aliases().filter(alias => swaps.some(swap => swap.former === alias.id) && app.made?.former !== alias.id)
  if (!formers.length) return null
  return section(app.t.popup.swapTitle, null, ...formers.map(alias => unfinished(app, alias)))
}

function toCheck(app: App): HTMLElement | null {
  const leaks = app.aliases().filter(alias => doubtful(app, alias))
  if (!app.large || !leaks.length) return null
  return section(app.t.popup.toCheck, null, h('ul', { class: 'liste' }, ...leaks.map(alias => suspect(app, alias))))
}

export const home: View = app => {
  if (!app.data.snapshot) return app.data.problem && !app.syncing ? [] : [app.large ? null : h('div', { 'class': 'bande bande--fantome', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')), ghosts(5)].filter(part => part !== null)
  if (app.listing.query.trim()) return [results(app)]
  const notice = app.failure?.code === 'domain' ? null : domainNotice(app)
  const here = forSite(app.aliases(), app.host)
  const idle = app.aliases().some(alias => waits(alias) && !here.includes(alias)) ? waiting(app) : null
  return [app.large ? null : band(app), idle ? h('div', { class: 'section' }, idle) : null, notice ? h('div', { class: 'section' }, notice) : null, remaining(app), toCheck(app), recent(app)].filter(part => part !== null)
}

