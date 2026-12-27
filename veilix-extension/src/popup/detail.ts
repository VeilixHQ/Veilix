import { needsCheck } from '../lib/aliases.ts'
import { LABEL_MAX, LEAK_MARK, MAX_SITES, SITE_URL } from '../lib/config.ts'
import { address, button, h, icon } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { hostFromInput } from '../lib/sites.ts'
import type { Alias } from '../lib/types.ts'
import { announce, externalLink, formatDate } from '../lib/window.ts'
import { aide, brief, copier, copyWide, crowded, describe, doubtful, fault, full, section, signal, toggleAlias, unfinished, uses } from './parts.ts'
import { segments } from './generate.ts'
import type { App } from './state.ts'

let pressed = false
let linking: number | null = null
for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const) document.addEventListener(type, () => { pressed = type === 'pointerdown' }, true)

function released(): Promise<void> {
  return new Promise(resolve => {
    if (!pressed) return resolve()
    for (const type of ['pointerup', 'pointercancel'] as const) document.addEventListener(type, () => { setTimeout(resolve) }, { once: true, capture: true })
  })
}

function removal(app: App, alias: Alias): HTMLElement {
  const { t } = app
  const p = t.popup
  const zone = h('section', { class: 'suppression' })
  const remove = async (): Promise<void> => {
    const reply = await ask({ type: 'alias:remove', id: alias.id })
    if (!reply.ok) return app.complain(reply.error, { again: remove })
    if (app.made?.value.alias.id === alias.id) app.made = null
    await app.load()
    app.leave('.tete h1')
    announce(p.removed(brief(alias)))
  }
  const offer = () => zone.replaceChildren(button({ label: p.remove, kind: 'retrait', disabled: app.offline, act: () => {
    confirm()
    zone.scrollIntoView({ block: 'end' })
    zone.querySelector('h2')?.focus()
  } }))
  const back = () => {
    offer()
    zone.querySelector('button')?.focus()
  }
  const confirm = () => zone.replaceChildren(h('div', { 'class': 'confirmation', 'data-annulable': '', 'on': { cancel: back } },
    h('h2', { text: p.removeTitle(describe(alias)), tabindex: '-1' }),
    describe(alias) === alias.address ? null : address(alias.address, 'alias__adresse'),
    h('p', { class: 'second', text: p.removeHelp }),
    h('div', { class: 'boutons' },
      button({ label: p.removeConfirm, kind: 'final', act: remove }),
      alias.status === 'disabled' ? null : button({ label: p.disableInstead, act: async () => { back(); await toggleAlias(app, alias, '#actif') } }),
      button({ label: p.keep(1), kind: 'ghost', act: back }))))
  if (app.removing && !app.offline) confirm()
  else offer()
  return zone
}

function fact(name: string, value: string): HTMLElement {
  return h('div', { class: 'fait-ligne' }, h('dt', { text: name }), h('dd', { text: value }))
}

function noteForm(app: App, alias: Alias): HTMLElement {
  const { t } = app
  const p = t.popup
  const key = `note:${alias.id}`
  const note = h('input', { id: 'note', class: 'saisie', type: 'text', maxlength: LABEL_MAX, disabled: app.offline, placeholder: p.notePlaceholder, value: app.jotting(key) ?? alias.label })
  const changed = () => note.value.trim() !== (alias.label ?? '')
  let sent: string | null = null
  const write = async (label: string, undo?: () => unknown): Promise<void> => {
    sent = label
    if (!await app.act({ type: 'alias:label', id: alias.id, label }, () => write(label, undo))) {
      sent = null
      return
    }
    app.scribble(key, null)
    await app.load()
    await released()
    app.draw(document.activeElement === confirm || document.activeElement === document.body ? '#note' : undefined)
    announce(label.trim() ? p.noteSaved : p.unnoted, { patient: true, undo })
  }
  const save = async () => { if (changed() && sent !== note.value) await write(note.value, () => write(alias.label ?? '')) }
  const confirm = button({ label: t.save, act: save })
  confirm.hidden = app.offline || !changed()
  const left = h('p', { class: 'aide', text: p.noteLeft, hidden: confirm.hidden })
  note.addEventListener('change', () => { void save() })
  note.addEventListener('input', () => {
    confirm.hidden = !changed()
    left.hidden = true
    app.scribble(key, changed() ? note.value : null)
  })
  return h('form', { class: 'fiche__ligne', on: { submit: event => { event.preventDefault(); void save() } } }, h('label', { for: 'note', text: p.note }), h('div', {}, h('div', { class: 'groupe' }, note, confirm), left))
}

function sitesForm(app: App, alias: Alias): HTMLElement {
  const { t } = app
  const p = t.popup
  const { id, sites } = alias
  const key = `site:${id}`
  const begun = app.jotting(key)
  const field = h('input', { 'id': 'site', 'value': begun, 'class': 'saisie', 'type': 'text', 'maxlength': 253, 'placeholder': p.addSitePlaceholder, 'autocomplete': 'off', 'spellcheck': 'false', 'aria-label': p.addSite, 'on': { input: () => {
    fault(field, null)
    app.scribble(key, field.value)
  } } })
  const write = async (wanted: string[], message: string, undo?: () => unknown): Promise<void> => {
    if (!await app.act({ type: 'alias:sites', id, sites: wanted }, () => write(wanted, message, undo))) return
    await app.load()
    app.draw(wanted.length < MAX_SITES ? '#associer' : '#note')
    announce(message, { undo })
  }
  const link = async () => {
    const host = hostFromInput(field.value)
    if (!host) {
      fault(field, t.errors.site)
      return field.focus()
    }
    app.scribble(key, null)
    linking = null
    await write([...sites, host], p.linked(host), () => write(sites, p.unlinked(host)))
  }
  const close = () => {
    linking = null
    form.hidden = true
    open.hidden = false
    fault(field, null)
    app.scribble(key, null)
    field.value = ''
    open.focus()
  }
  const writing = (Boolean(begun) || linking === id) && !app.offline
  const form = h('form', { 'class': 'groupe', 'hidden': !writing, 'data-annulable': '', 'on': { submit: event => { event.preventDefault(); void link() }, cancel: close } }, field, button({ label: p.add, act: link }), button({ label: t.close, kind: 'ghost', symbol: 'close', iconOnly: true, act: close }))
  const open = button({ label: p.addSite, kind: 'ghost', symbol: 'plus', disabled: app.offline, act: () => {
    linking = id
    open.hidden = true
    form.hidden = false
    field.focus()
  } })
  open.id = 'associer'
  open.hidden = writing
  return h('section', { class: 'fiche__ligne' }, h('h2', { text: p.sites }), h('div', { class: 'sites' },
    sites.length ? h('ul', {}, ...sites.map(name => h('li', {}, h('span', { text: name }), button({ label: p.removeSite(name), kind: 'ghost', symbol: 'close', iconOnly: true, disabled: app.offline, act: () => write(sites.filter(item => item !== name), p.unlinked(name), () => write(sites, p.linked(name))) })))) : null,
    ...(sites.length < MAX_SITES ? [open, form] : [h('p', { class: 'aide', text: p.sitesFull(MAX_SITES) })])))
}

function power(app: App, alias: Alias, kind: 'primary' | 'secondary' = 'secondary'): HTMLButtonElement {
  const { popup } = app.t
  const change = button({ label: alias.status === 'disabled' ? popup.enable : popup.disable, kind, disabled: app.offline || crowded(app, alias), act: () => toggleAlias(app, alias, '#actif') })
  change.id = 'actif'
  change.setAttribute('aria-describedby', 'etat')
  return change
}

function declined(app: App, alias: Alias): boolean {
  return doubtful(app, alias) && app.jotting(`refus:${alias.id}`) === alias.leakAt
}

function standing(app: App, alias: Alias): HTMLElement {
  const { popup, status } = app.t
  return h('section', { class: 'fiche__ligne' }, h('h2', { text: popup.state }), h('div', { class: 'etat-ligne' },
    h('div', { id: 'etat' }, h('p', { text: status[alias.status] }), h('p', { class: 'aide', text: popup.stateHelp[alias.status](alias.destination) }), crowded(app, alias) ? h('p', { class: 'aide' }, popup.noRoom, ' ', h('button', { type: 'button', class: 'lien', text: app.t.panel.all, on: { click: () => app.go('aliases', '.tete h1') } })) : null),
    declined(app, alias) || unfinished(app, alias) ? null : power(app, alias)))
}

export function detail(app: App, alias: Alias): Node[] {
  const { t } = app
  const p = t.popup
  const lastUse = app.data.recents.find(recent => recent.id === alias.id && recent.kind === 'used')
  const { source } = app
  const left = unfinished(app, alias)
  const suspected = needsCheck(alias) && !left
  const familiar = app.recognised(alias)
  const refused = declined(app, alias)
  const judge = async (value: string) => {
    app.scribble(`refus:${alias.id}`, value === 'oui' ? null : alias.leakAt)
    await app.act({ type: 'alert:judge', id: alias.id, known: value === 'oui' }, () => judge(value))
    await app.load()
    app.draw(`#expediteur-${value}`)
  }
  return [
    h('section', { 'class': 'bande', 'aria-label': p.details(alias.address) },
      source && app.beside(alias.id) ? h('div', { class: 'retour' }, button({ label: p.returnTo[source] ?? t.back, kind: 'ghost', symbol: 'back', act: () => app.go(source, `[data-alias="${alias.id}"]`) })) : null,
      app.beside(alias.id) && describe(alias) !== alias.address ? h('h2', { text: describe(alias) }) : null,
      suspected ? h('div', { class: 'bande__alias' }, address(alias.address, 'bande__adresse'), copier(app, alias.address)) : address(alias.address, 'bande__adresse'),
      alias.status === 'pending' ? signal(t.panel.pending) : null,
      alias.status === 'disabled' ? h('div', { class: 'boutons' }, copyWide(app, alias, 'secondary')) : suspected ? app.fillable ? h('div', { class: 'boutons' }, button({ label: p.insertShort, name: p.insert, act: () => app.insert(alias) })) : null : uses(app, alias)),
    left ? section(p.swapTitle, null, left) : suspected ? h('div', { class: familiar ? 'avis avis--reconnu' : 'avis avis--attention' }, icon(familiar ? 'check' : 'warn'), h('div', {},
      familiar ? h('p', { class: 'avis__titre', text: p.senderKnown }) : h('p', {}, p.leak(formatDate(alias.leakAt)), ' ', aide(app, 'leak', t.protection.learn)),
      familiar ? null : h('div', {}, h('p', { text: p.leakSearch }), h('p', { class: 'mention' }, h('code', { text: LEAK_MARK }), copier(app, LEAK_MARK, p.copyMention, () => app.scribble(`recherche:${alias.id}`, String(Date.now()))))),
      segments('expediteur', p.leakAsk, familiar ? 'oui' : refused ? 'non' : '', [['non', p.no], ['oui', p.yes]], value => { void judge(value) }),
      familiar
        ? h('div', {}, externalLink(p.leakLink, `${SITE_URL}/dashboard?alias=${alias.id}`, p.newTab, { className: 'sortie', marked: true }), h('p', { class: 'aide', text: p.leakWhere }))
        : refused ? h('div', {}, h('div', { class: 'boutons' },
          full(app) ? null : button({ label: p.replace, kind: 'primary', disabled: app.offline, act: () => app.compose(alias) }),
          power(app, alias, full(app) ? 'primary' : 'secondary')),
        full(app) ? h('p', { class: 'aide', text: p.replaceFull }) : null) : null)) : null,
    h('div', { class: 'fiche' },
      standing(app, alias),
      noteForm(app, alias),
      sitesForm(app, alias)),
    h('dl', { class: 'faits' },
      fact(p.traffic, p.trafficValue(alias.forwarded, alias.blocked)),
      fact(p.createdOn, formatDate(alias.createdAt) ?? p.unknownDate),
      lastUse ? fact(p.lastUsed, formatDate(lastUse.at) ?? p.unknownDate) : null),
    removal(app, alias),
  ].filter(part => part !== null)
}
