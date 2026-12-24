import { LABEL_MAX } from '../lib/config.ts'
import { button, chooser, h, spinner } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { hostFromInput } from '../lib/sites.ts'
import { madeFrom, result, section, warning } from './parts.ts'
import type { App, View } from './state.ts'

function radio(app: App, id: string, label: string, short: boolean): HTMLElement {
  const input = h('input', { type: 'radio', name: 'longueur', id, checked: app.form.short === short, on: { change: () => { app.form.short = short } } })
  return h('label', { for: id }, input, h('span', { text: label }))
}

export const generate: View = app => {
  const { t, form } = app
  const g = t.generate
  const made = madeFrom(app, 'generate')
  const domains = app.data.snapshot?.domains ?? []
  const input = (id: 'site' | 'label', props: Record<string, unknown>) => {
    const control = h('input', { 'id': `nouveau-${id}`, 'type': 'text', 'class': 'saisie', 'autocomplete': 'off', 'placeholder': g.optional, ...props, 'on': { input: () => { form[id] = control.value } } })
    control.value = form[id]
    return control
  }
  const submit = async () => {
    const { site, ...choice } = form
    await app.make('generate', hostFromInput(site), choice, () => ask({ type: 'generate', site, choice }))
  }
  const domain = h('select', { id: 'nouveau-domaine', class: 'saisie', on: { change: () => { form.domainId = domain.value ? Number(domain.value) : null } } }, h('option', { value: '', text: t.options.veilixDomain }), ...domains.map(item => h('option', { value: item.id, text: item.name })))
  domain.value = String(form.domainId ?? '')
  const busy = app.busy === 'generate'
  return [
    made ? h('section', { 'class': 'heros', 'aria-label': g.title }, ...result(app, made)) : null,
    section(made ? g.next : null, h('form', { class: 'carte formulaire', on: { submit: event => { event.preventDefault(); if (event.isTrusted) void submit() } } },
      h('div', { class: 'champ' }, h('label', { for: 'nouveau-site', text: g.site }), input('site', { maxlength: 253, spellcheck: 'false', inputmode: 'url' })),
      h('div', { class: 'champ' }, h('label', { for: 'nouveau-label', text: g.note }), input('label', { maxlength: LABEL_MAX })),
      h('fieldset', { class: 'ligne-choix' }, h('legend', { text: g.length }), h('div', { class: 'segments' }, radio(app, 'longueur-standard', g.long, false), radio(app, 'longueur-courte', g.short, true))),
      domains.length ? h('div', { class: 'ligne-choix' }, h('label', { for: 'nouveau-domaine', text: g.domain }), chooser(domain)) : null,
      app.failure?.from === 'generate' ? warning(t.errors[app.failure.code]) : null,
      busy ? spinner(t.panel.creating) : button({ label: made ? g.again : g.act, kind: 'primary', symbol: 'plus', block: true, act: submit }),
      h('input', { type: 'submit', hidden: true }))),
  ].filter(part => part !== null)
}
