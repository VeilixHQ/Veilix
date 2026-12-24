import { needsCheck, waits, type Filter } from '../lib/aliases.ts'
import { button, h, icon } from '../lib/dom.ts'
import type { Alias } from '../lib/types.ts'
import { PAGE } from './aliases.ts'
import { aide, blockedCount, doubtful, facts, ghosts, list, section, site, suspect } from './parts.ts'
import type { App, View } from './state.ts'

const TOP = 5

function tally(app: App, alias: Alias): HTMLElement {
  return h('li', {}, h('button', { type: 'button', class: 'compte', on: { click: () => app.open(alias.id) } },
    h('span', { class: 'compte__texte' }, ...facts(app, alias, { marked: false })),
    blockedCount(app, alias), icon('next')))
}

export const protection: View = app => {
  const { t } = app
  const p = t.protection
  if (!app.data.snapshot) return app.data.problem && !app.syncing ? [] : [ghosts(5)]
  const all = app.aliases()
  if (!all.length) return [section(p.clear, null, h('p', { class: 'texte', text: p.empty }), aide(app, 'leak', p.learn))]
  const show = (aliases: Alias[], filter: Filter) => () => {
    const [only] = aliases
    if (aliases.length === 1 && only) return app.open(only.id)
    Object.assign(app.listing, { query: '', filter, shown: PAGE, sort: filter === 'blocked' ? 'blocked' : app.listing.sort })
    app.go('aliases', '.tete h1')
  }
  const leaks = all.filter(alias => doubtful(app, alias))
  const known = all.filter(alias => needsCheck(alias) && app.recognised(alias))
  const pending = all.filter(waits)
  const stopped = all.filter(alias => alias.blocked > 0).sort((a, b) => b.blocked - a.blocked)
  return [
    section(leaks.length ? p.check(leaks.length) : p.clear, null,
      leaks.length || !known.length ? h('p', { class: 'texte', text: leaks.length ? p.why(leaks.length) : p.clearHelp }) : null,
      leaks.length ? h('ul', { class: 'liste' }, ...leaks.map(alias => suspect(app, alias))) : null,
      aide(app, 'leak', p.learn)),
    known.length ? section(p.known, null, h('p', { class: 'texte', text: p.knownHelp }), h('ul', { class: 'liste' }, ...known.map(alias => suspect(app, alias)))) : null,
    pending.length ? section(t.status.pending, null, h('p', { class: 'texte', text: p.pendingHelp }), list(app, pending, { marked: false }), h('div', { class: 'boutons' }, site(app, t.popup.confirmInbox, '/dashboard?statut=pending', 'secondary'), aide(app, 'pending'))) : null,
    stopped.length ? section(p.blocked, stopped.length > TOP ? button({ label: t.popup.seeAll, kind: 'ghost', act: show(stopped, 'blocked') }) : null,
      h('p', { class: 'texte', text: p.blockedHelp }),
      h('ul', { class: 'liste' }, ...stopped.slice(0, TOP).map(alias => tally(app, alias)))) : null,
  ].filter(part => part !== null)
}
