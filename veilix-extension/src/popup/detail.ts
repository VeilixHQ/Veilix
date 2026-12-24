import { LABEL_MAX, SITE_URL } from '../lib/config.ts'
import { address, button, h } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import type { Alias } from '../lib/types.ts'
import { announce, externalLink, formatDate } from '../lib/window.ts'
import { section, toggleAlias } from './parts.ts'
import type { App } from './state.ts'

function removal(app: App, alias: Alias): HTMLElement {
  const { t } = app
  const p = t.popup
  const zone = h('section', { class: 'section' })
  const remove = async () => {
    const reply = await ask({ type: 'alias:remove', id: alias.id })
    if (!reply.ok) return announce(t.errors[reply.error])
    if (app.made?.value.alias.id === alias.id) app.made = null
    await app.load()
    app.leave('.tete h1')
    announce(p.removed)
  }
  const offer = () => zone.replaceChildren(h('div', { class: 'paire' },
    button({ label: alias.status === 'disabled' ? p.enable : p.disable, act: () => toggleAlias(app, alias, '.section:last-child .btn') }),
    button({ label: p.remove, kind: 'danger', act: confirm })))
  const confirm = () => {
    zone.replaceChildren(h('div', { class: 'carte carte--texte' },
      h('h2', { text: p.removeTitle, tabindex: '-1' }),
      h('p', { class: 'second', text: p.removeHelp }),
      h('div', { class: 'paire' },
        button({ label: t.cancel, act: () => { offer(); zone.querySelector<HTMLElement>('.btn--danger')?.focus() } }),
        button({ label: p.removeConfirm, kind: 'final', act: remove }))))
    zone.scrollIntoView({ block: 'end' })
    zone.querySelector('h2')?.focus()
  }
  offer()
  return zone
}

export function detail(app: App, alias: Alias): Node[] {
  const { t, fillable } = app
  const p = t.popup
  const { id } = alias
  const apply = async (change: Promise<Alias | null>, focus: string) => {
    if (!await change) return
    await app.load()
    app.draw(focus)
    announce(p.saved)
  }
  const note = h('input', { id: 'note', class: 'saisie', type: 'text', maxlength: LABEL_MAX, placeholder: p.notePlaceholder })
  note.value = alias.label ?? ''
  const changed = () => note.value.trim() !== (alias.label ?? '')
  const saveNote = () => { if (changed()) void apply(app.act({ type: 'alias:label', id, label: note.value }), '#note') }
  const noteButton = button({ label: t.save, disabled: true, act: saveNote })
  note.addEventListener('input', () => { noteButton.disabled = !changed() })
  const site = h('input', { 'id': 'site', 'class': 'saisie', 'type': 'text', 'maxlength': 253, 'placeholder': p.addSitePlaceholder, 'autocomplete': 'off', 'spellcheck': 'false', 'aria-label': p.addSite })
  const link = () => { if (site.value.trim()) void apply(app.act({ type: 'alias:sites', id, sites: [...alias.sites, site.value.trim()] }), '#site') }
  const lastUse = app.data.recents.find(recent => recent.id === id)
  const fact = (name: string, value: string) => h('div', {}, h('dt', { text: name }), h('dd', { text: value }))
  const insertable = fillable && alias.status !== 'disabled'
  return [
    h('section', { 'class': 'heros', 'aria-label': p.details(alias.address) },
      address(alias.address, 'heros__adresse'),
      h('div', { class: insertable ? 'paire' : 'actions' },
        insertable ? button({ label: p.insert, kind: 'primary', symbol: 'insert', block: true, act: () => app.insert(alias) }) : null,
        button({ label: t.panel.copy, name: p.copy(alias.address), kind: insertable ? 'secondary' : 'primary', symbol: 'copy', block: true, act: async () => { if (await app.copy(alias.address)) announce(t.panel.copied) } }))),
    alias.status === 'pending' ? h('p', { class: 'avis avis--attention', text: t.panel.pending }) : null,
    alias.leakAt ? h('div', { class: 'avis avis--attention avis--lien' }, h('p', { text: p.leak }), externalLink(p.leakLink, `${SITE_URL}/dashboard`, p.newTab)) : null,
    section(null, h('div', { class: 'carte formulaire formulaire--colonne' },
      h('form', { class: 'champ', on: { submit: event => { event.preventDefault(); saveNote() } } }, h('label', { for: 'note', text: p.note }), h('div', { class: 'groupe' }, note, noteButton)),
      h('form', { class: 'champ', on: { submit: event => { event.preventDefault(); link() } } }, h('h2', { class: 'libelle', text: p.sites }),
        alias.sites.length ? h('ul', { class: 'sites' }, ...alias.sites.map(name => h('li', {}, h('span', { text: name }), button({ label: p.removeSite(name), kind: 'ghost', symbol: 'close', iconOnly: true, act: () => apply(app.act({ type: 'alias:sites', id, sites: alias.sites.filter(item => item !== name) }), '#site') })))) : null,
        h('div', { class: 'groupe' }, site, button({ label: p.add, act: link }))))),
    section(null, h('dl', { class: 'carte faits' },
      fact(p.destination, alias.destination),
      fact(p.traffic, p.trafficValue(alias.forwarded, alias.blocked)),
      fact(p.createdOn, formatDate(alias.createdAt) ?? p.unknownDate),
      lastUse ? fact(p.lastUsed, formatDate(lastUse.at) ?? p.unknownDate) : null)),
    removal(app, alias),
  ].filter(part => part !== null)
}
