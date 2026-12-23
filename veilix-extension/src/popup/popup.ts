import { forSite, matchesQuery, sortAliases, type Filter, type SortOrder } from '../lib/aliases.ts'
import { copy } from '../lib/clipboard.ts'
import { API_URL, SITE_URL } from '../lib/config.ts'
import { addressBox, button, chooser, copyButton, h, icon, mark, spinner, success, tile } from '../lib/dom.ts'
import { ask, askTab, type Replies, type Request } from '../lib/messages.ts'
import { hostOf } from '../lib/sites.ts'
import { TEXTS, type Texts } from '../lib/texts.ts'
import type { Alias, Created, ErrorCode, Overview } from '../lib/types.ts'
import { announce, dressWindow, externalLink, formatDate } from '../lib/window.ts'

const app = document.getElementById('application') as HTMLElement
const FILTERS: Filter[] = ['all', 'active', 'disabled', 'pending']
const SORTS: SortOrder[] = ['recent', 'used', 'name']
const PAGE = 40
const NAME_ROOM = 32

let data: Overview
let t: Texts = TEXTS.fr
let tabId: number | null = null
let host: string | null = null
let fillable = false
let syncing = false
let created: Created | null = null
let creationError: ErrorCode | null = null
let creating = false
let query = ''
let filter: Filter = 'all'
let sort: SortOrder = 'recent'
let shown = PAGE

async function load(sync: boolean): Promise<boolean> {
  const reply = await ask({ type: 'overview', host, sync })
  if (!reply.ok) return false
  data = reply.value
  t = dressWindow(data.settings)
  return true
}

async function act<T extends Request>(message: T): Promise<Replies[T['type']] | null> {
  const reply = await ask(message)
  if (reply.ok) return reply.value
  announce(t.errors[reply.error])
  if (reply.error === 'expired' || reply.error === 'gone') {
    await load(false)
    showHome()
  }
  return null
}

function aliases(): Alias[] {
  return data.snapshot?.aliases ?? []
}

function header(): HTMLElement {
  const [kind, label] = syncing && !data.snapshot ? ['pending', t.popup.syncing] : data.session !== 'connected' ? ['disabled', t.popup.signedOut] : data.problem ? ['offline', t.popup.offline] : ['connected', t.popup.connected]
  return h('header', { class: 'tete' }, mark(), h('h1', { text: 'Veilix' }), h('span', { class: `etat etat--${kind}`, role: 'status', text: label }),
    button({ label: t.settings, kind: 'ghost', symbol: 'settings', iconOnly: true, act: () => { void chrome.runtime.openOptionsPage(); window.close() } }))
}

function welcome(title: string, help: string, action: HTMLElement, reassurance?: string): void {
  app.replaceChildren(header(), h('main', { class: 'corps' }, h('section', { class: 'section accueil' }, h('h2', { text: title }), h('p', { class: 'second', text: help }), action, reassurance ? h('p', { class: 'discret', text: reassurance }) : null)))
}

async function connect(): Promise<void> {
  await act({ type: 'connect' })
  window.close()
}

async function allow(): Promise<void> {
  if (!await chrome.permissions.request({ origins: [`${API_URL.replace(/:\d+$/, '')}/*`] })) return
  await load(true)
  showHome()
}

async function copyAddress(address: string): Promise<boolean> {
  const done = await copy(address)
  announce(done ? t.panel.copied : t.panel.copyFailed)
  return done
}

function copier(address: string, label = t.popup.copy(address)): HTMLButtonElement {
  return copyButton(label, t.panel.copied, () => copyAddress(address))
}

function describe(alias: Alias): string {
  return alias.label ?? alias.sites[0] ?? alias.address
}

function row(alias: Alias, onSite = false): HTMLElement {
  const name = describe(alias)
  const unnamed = onSite ? alias.label === null : name === alias.address
  const site = !onSite && alias.label && alias.sites[0] && alias.label.length + alias.sites[0].length <= NAME_ROOM ? alias.sites[0] : undefined
  return h('li', { class: ['alias', onSite && 'alias--ici', alias.status === 'disabled' && 'alias--eteint'].filter(Boolean).join(' ') },
    h('button', { 'type': 'button', 'class': 'alias__ouvrir', 'data-alias': alias.id, 'aria-label': `${t.popup.details(name)}, ${t.status[alias.status]}`, 'on': { click: () => showDetails(alias.id) } },
      onSite ? null : tile(unnamed ? null : name),
      h('span', { class: 'alias__texte' },
        unnamed && alias.status === 'active' ? null : h('span', { class: 'alias__titre' },
          unnamed ? null : h('span', { class: 'alias__nom', text: name }),
          site && alias.status === 'active' ? h('span', { class: 'alias__site discret', text: site }) : null,
          alias.status === 'active' ? null : h('span', { class: `etat etat--${alias.status}`, text: t.status[alias.status] })),
        h('span', { class: 'alias__adresse', text: alias.address }))),
    copier(alias.address))
}

async function insertInPage(alias: Alias): Promise<void> {
  const done = tabId !== null && await askTab<boolean>(tabId, { type: 'tab:insert', address: alias.address })
  if (!done) {
    announce(t.panel.insertFailed)
    return
  }
  announce(t.popup.inserted)
  await ask({ type: 'used', id: alias.id, host })
}

async function create(another: boolean): Promise<void> {
  if (creating) return
  creating = true
  creationError = null
  showHome()
  const reply = await ask({ type: 'create', host, another })
  creating = false
  if (reply.ok) created = reply.value
  else creationError = reply.error
  await load(false)
  showHome('.resultat .btn, .ici .boite .btn, .ici .actions .btn')
}

async function regenerate(id: number): Promise<void> {
  if (creating) return
  creating = true
  created = null
  showHome()
  const reply = await ask({ type: 'regenerate', id, host })
  creating = false
  if (reply.ok) created = reply.value
  else creationError = reply.error
  await load(false)
  showHome('.resultat .btn, .ici .boite .btn, .ici .actions .btn')
}

function result(value: Created): HTMLElement[] {
  const { alias } = value
  return [
    success(value.reused ? t.popup.reused : t.popup.created),
    addressBox(alias.address, copier(alias.address, t.panel.copy)),
    ...(alias.status === 'pending' ? [h('p', { class: 'avis avis--attention', text: t.panel.pending })] : []),
    h('div', { class: 'actions resultat' },
      fillable ? button({ label: t.popup.insert, kind: 'primary', symbol: 'insert', block: true, act: () => insertInPage(alias) }) : null,
      value.regenerable ? button({ label: t.panel.regenerate, kind: fillable ? 'ghost' : 'secondary', block: true, act: () => regenerate(alias.id) }) : null),
  ]
}

function here(): HTMLElement {
  const matches = forSite(aliases(), host)
  const [first] = matches
  const known = first !== undefined
  const insertable = fillable && matches.length === 1 && first?.status !== 'disabled' ? first : undefined
  const summary = !host ? t.popup.noSite : known ? null : t.popup.noneHere
  return h('section', { class: 'section ici' },
    h('div', { class: 'site' }, host ? tile(data.site) : null, h('div', {}, h('h2', { text: data.site ?? t.popup.here }), summary && !created ? h('p', { class: 'second', text: summary }) : null)),
    known && !created ? h('ul', { class: 'liste' }, ...matches.slice(0, 3).map(alias => row(alias, true))) : null,
    ...(created ? result(created) : []),
    creationError ? h('p', { class: 'avis avis--erreur', role: 'alert', text: t.errors[creationError] }) : null,
    creating ? spinner(t.panel.creating) : null,
    created || creating ? null : h('div', { class: 'actions' },
      insertable ? button({ label: t.popup.insert, kind: 'primary', symbol: 'insert', block: true, act: () => insertInPage(insertable) }) : null,
      button({ label: known ? t.popup.another : t.popup.create, kind: insertable ? 'ghost' : known ? 'secondary' : 'primary', symbol: 'plus', block: true, act: () => create(known) })))
}

function picker<T extends string>(label: string, values: readonly T[], names: Record<T, string>, value: T, change: (value: T) => void): HTMLElement {
  const select = h('select', { 'class': 'saisie', 'aria-label': label, 'on': { change: () => change(select.value as T) } }, ...values.map(item => h('option', { value: item, text: names[item] })))
  select.value = value
  return chooser(select, true)
}

function fillList(list: HTMLElement): void {
  const chosen = sortAliases(aliases().filter(alias => (filter === 'all' || alias.status === filter) && matchesQuery(alias, query)), sort, data.recents)
  if (!chosen.length) {
    list.replaceChildren(h('li', { class: 'vide second' }, h('p', { text: aliases().length ? t.popup.noMatch : t.popup.empty }), aliases().length ? null : h('p', { class: 'discret', text: t.popup.emptyHelp })))
    return
  }
  const more = chosen.length > shown ? h('li', {}, button({ label: t.popup.showAll(chosen.length), kind: 'ghost', block: true, act: () => { shown = chosen.length; fillList(list) } })) : null
  list.replaceChildren(...chosen.slice(0, shown).map(alias => row(alias)), ...(more ? [more] : []))
}

function library(): HTMLElement {
  const list = h('ul', { class: 'liste' })
  const search = h('input', { 'type': 'search', 'class': 'saisie', 'autocomplete': 'off', 'spellcheck': 'false', 'placeholder': t.popup.search, 'aria-label': t.popup.search, 'on': { input: () => { query = search.value; shown = PAGE; fillList(list) } } })
  search.value = query
  fillList(list)
  const searchable = aliases().length > 1
  const { account } = data.snapshot ?? { account: null }
  return h('section', { class: 'section' },
    h('div', { class: 'section__titre' }, h('h2', { text: t.popup.aliases }), account ? h('span', { class: 'discret', text: t.popup.used(account.used, account.quota) }) : null),
    searchable ? h('div', { class: 'recherche' }, icon('search'), search) : null,
    searchable ? h('div', { class: 'outils' },
      picker(t.popup.filter, FILTERS, t.popup.filters, filter, value => { filter = value; shown = PAGE; fillList(list) }),
      picker(t.popup.sort, SORTS, t.popup.sorts, sort, value => { sort = value; fillList(list) })) : null,
    list)
}

function footer(): HTMLElement {
  return h('footer', { class: 'pied' }, externalLink(t.popup.dashboard, `${SITE_URL}/dashboard`, t.popup.newTab, icon('external')))
}

function showHome(focus?: string, back = false): void {
  if (!data.permitted) return welcome(t.popup.permission, t.popup.permissionHelp, button({ label: t.popup.allow, kind: 'primary', block: true, act: allow }))
  if (data.session === 'signed-out') return welcome(t.popup.welcome, t.popup.welcomeHelp, button({ label: t.panel.connect, kind: 'primary', block: true, act: connect }), t.panel.connectHelp)
  if (data.session === 'pending') return welcome(t.popup.pendingTitle, t.popup.pendingHelp, button({ label: t.popup.reopen, block: true, act: connect }))
  if (data.session === 'expired') return welcome(t.panel.expiredTitle, t.panel.expiredHelp, button({ label: t.panel.connect, kind: 'primary', block: true, act: connect }))
  const scroll = app.querySelector('.corps')?.scrollTop ?? 0
  const failed = data.problem && !data.snapshot
  const body = h('main', { class: back ? 'corps corps--recule' : 'corps' },
    data.problem ? h('section', { class: 'section' }, h('p', { class: 'avis avis--erreur', role: 'alert', text: t.errors[data.problem] }), h('div', { class: 'actions' }, button({ label: t.retry, act: refresh }))) : null,
    data.snapshot ? here() : null,
    data.snapshot ? library() : failed ? null : h('section', { class: 'section' }, spinner(t.loading)))
  app.replaceChildren(header(), body, footer())
  body.scrollTop = scroll
  if (focus) app.querySelector<HTMLElement>(focus)?.focus()
}

function showDetails(id: number, again = false): void {
  const alias = aliases().find(item => item.id === id)
  if (!alias) return showHome()
  const p = t.popup
  const apply = async (change: Promise<Alias | null>, message: string) => {
    if (!await change) return
    await load(false)
    showDetails(id, true)
    announce(message)
  }
  const note = h('input', { id: 'note', class: 'saisie', type: 'text', maxlength: 64, placeholder: p.notePlaceholder })
  note.value = alias.label ?? ''
  const saveNote = button({ label: t.save, disabled: true, act: () => apply(act({ type: 'alias:label', id, label: note.value }), p.saved) })
  note.addEventListener('input', () => { saveNote.disabled = note.value.trim() === (alias.label ?? '') })
  const site = h('input', { id: 'site', class: 'saisie', type: 'text', maxlength: 253, placeholder: p.addSitePlaceholder, 'autocomplete': 'off', 'spellcheck': 'false', 'aria-label': p.addSite })
  const link = () => { if (site.value.trim()) void apply(act({ type: 'alias:sites', id, sites: [...alias.sites, site.value.trim()] }), p.saved) }
  const lastUse = data.recents.find(recent => recent.id === id)
  const fact = (name: string, value: string | Node) => [h('dt', { text: name }), h('dd', {}, value)]
  const removal = h('section', { class: 'section' })
  const offerRemoval = () => removal.replaceChildren(h('div', { class: 'actions actions--paire' },
    button({ label: alias.status === 'disabled' ? p.enable : p.disable, act: () => apply(act({ type: 'alias:active', id, active: alias.status === 'disabled' }), alias.status === 'disabled' ? p.enabled : p.disabled) }),
    button({ label: p.remove, kind: 'danger', act: confirmRemoval })))
  const confirmRemoval = () => {
    removal.replaceChildren(
      h('h2', { text: p.removeTitle, tabindex: '-1' }),
      h('p', { class: 'second', text: p.removeHelp }),
      h('div', { class: 'actions' },
        button({ label: p.removeConfirm, kind: 'final', block: true, act: remove }),
        button({ label: t.cancel, kind: 'ghost', block: true, act: () => { offerRemoval(); removal.querySelector<HTMLElement>('.btn--danger')?.focus() } })))
    removal.scrollIntoView({ block: 'end' })
    removal.querySelector('h2')?.focus()
  }
  const remove = async () => {
    const reply = await ask({ type: 'alias:remove', id })
    if (!reply.ok) return announce(t.errors[reply.error])
    if (created?.alias.id === id) created = null
    await load(false)
    showHome('.recherche .saisie, .ici .btn', true)
    announce(p.removed)
  }
  offerRemoval()
  const scroll = again ? app.querySelector('.corps')?.scrollTop ?? 0 : 0
  app.replaceChildren(
    h('header', { class: 'tete tete--detail' }, button({ label: t.back, kind: 'ghost', symbol: 'back', iconOnly: true, act: () => { showHome(`[data-alias="${id}"]`, true) } }), h('h1', { text: describe(alias) }), h('span', { class: `etat etat--${alias.status}`, text: t.status[alias.status] })),
    h('main', { class: again ? 'corps' : 'corps corps--avance' },
      h('section', { class: 'section' },
        addressBox(alias.address, copier(alias.address, t.panel.copy)),
        alias.status === 'pending' ? h('p', { class: 'avis avis--attention', text: t.panel.pending }) : null,
        alias.leakAt ? h('p', { class: 'avis avis--attention', text: p.leak }) : null,
        fillable && alias.status !== 'disabled' ? button({ label: p.insert, kind: 'primary', symbol: 'insert', block: true, act: () => insertInPage(alias) }) : null),
      h('section', { class: 'section' },
        h('form', { class: 'champ', on: { submit: event => { event.preventDefault(); void apply(act({ type: 'alias:label', id, label: note.value }), p.saved) } } },
          h('label', { for: 'note', text: p.note }), h('div', { class: 'groupe' }, note, saveNote)),
        h('form', { class: 'champ', on: { submit: event => { event.preventDefault(); link() } } },
          h('h2', { class: 'libelle', text: p.sites }),
          alias.sites.length ? h('ul', { class: 'sites' }, ...alias.sites.map(name => h('li', {}, h('span', { text: name }), button({ label: p.removeSite(name), kind: 'ghost', symbol: 'close', iconOnly: true, act: () => apply(act({ type: 'alias:sites', id, sites: alias.sites.filter(item => item !== name) }), p.saved) })))) : null,
          h('div', { class: 'groupe' }, site, button({ label: p.add, act: link })))),
      h('section', { class: 'section' }, h('dl', { class: 'faits' },
        ...fact(p.destination, alias.destination),
        ...fact(p.createdOn, formatDate(alias.createdAt) ?? p.unknownDate),
        ...fact(p.traffic, p.trafficValue(alias.forwarded, alias.blocked)),
        ...(lastUse ? fact(p.lastUsed, formatDate(lastUse.at) ?? p.unknownDate) : []))),
      removal))
  if (scroll) (app.querySelector('.corps') as HTMLElement).scrollTop = scroll
  app.querySelector<HTMLElement>('.tete .btn')?.focus({ preventScroll: true })
}

async function refresh(): Promise<void> {
  syncing = true
  showHome()
  await load(true)
  syncing = false
  const busy = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement
  if (app.querySelector('.tete--detail')) return
  const selection = busy && document.activeElement instanceof HTMLInputElement ? document.activeElement.selectionStart : null
  showHome(busy ? '.recherche .saisie' : undefined)
  if (selection !== null) (document.activeElement as HTMLInputElement).setSelectionRange(selection, selection)
}

async function start(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  tabId = tab?.id ?? null
  host = hostOf(tab?.url)
  if (host === hostOf(SITE_URL)) host = null
  if (!await load(false)) return
  if (tabId !== null && host) fillable = await askTab<boolean>(tabId, { type: 'tab:probe' }) === true
  if (data.session === 'connected' && data.permitted) await refresh()
  else showHome()
}

void start()
