import { forSite } from '../lib/aliases.ts'
import { ALIAS_DOMAIN, LABEL_MAX } from '../lib/config.ts'
import { address, button, chooser, h, spinner } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { displaySite, hostFromInput } from '../lib/sites.ts'
import type { ErrorCode } from '../lib/types.ts'
import { room } from './home.ts'
import { aide, domainNotice, fault, full, fullWays, madeFrom, result, section, warning } from './parts.ts'
import { tell } from '../lib/window.ts'
import type { View } from './state.ts'

let flagged = false
let told = ''

const FULL: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['quota', 'quota-pro', 'credits'])

export function segments(name: string, legend: string, value: string, options: [string, string][], change: (value: string) => void): HTMLElement {
  return h('fieldset', { class: 'champ' }, h('legend', { text: legend }), h('div', { class: 'segments' }, ...options.map(([key, text]) => {
    const input = h('input', { type: 'radio', name, id: `${name}-${key}`, checked: key === value, on: { change: () => change(key) } })
    return h('label', { for: input.id }, input, h('span', { text }))
  })))
}

export const generate: View = app => {
  const { t, form, failure } = app
  const g = t.generate
  const made = madeFrom(app, 'generate')
  if (made) return [result(app, made), h('div', { class: 'boutons' },
    button({ label: t.popup.fresher, act: () => { app.made = null; app.draw('#nouveau-site') } }),
    button({ label: t.popup.open, kind: 'ghost', act: () => app.open(made.value.alias.id) }))]
  if (full(app) && app.busy !== 'generate') return [section(t.panel.limit, null, h('p', { class: 'texte', text: t.popup.fullHelp }), fullWays(app, 'primary'), aide(app, 'room'))]
  const domains = app.data.snapshot?.domains ?? []
  const input = (id: 'site' | 'label', props: Record<string, unknown>) => {
    const control = h('input', { 'id': `nouveau-${id}`, 'type': 'text', 'class': 'saisie', 'autocomplete': 'off', ...props, 'on': { input: () => {
      form[id] = control.value
      if (id === 'site') check(false)
      hint()
      app.jot()
    } } })
    control.value = form[id]
    return control
  }
  const field = input('site', { 'aria-describedby': 'nouveau-site-aide', maxlength: 253, spellcheck: 'false', inputmode: 'url', placeholder: t.popup.addSitePlaceholder })
  const twin = h('p', { class: 'aide', id: 'nouveau-site-aide' })
  const check = (strict: boolean): boolean => {
    const host = hostFromInput(form.site)
    const wrong = form.site.trim() !== '' && !host
    flagged = wrong && (strict || flagged)
    if (strict || !wrong) fault(field, wrong ? t.errors.site : null)
    const twins = forSite(app.aliases(), host).filter(alias => alias.id !== app.former)
    const [first] = twins
    twin.hidden = !first
    const known = first && host ? g.exists(twins.length, displaySite(host, first.sites)) : ''
    if (known !== told) tell(known)
    told = known
    twin.replaceChildren(...(first && host ? [known, ' ', h('button', { type: 'button', class: 'lien', text: t.popup.see, on: { click: () => app.open(first.id) } })] : []))
    return !wrong
  }
  const advice = h('p', { class: 'aide', id: 'nouveau-label-aide' })
  const hint = () => { advice.textContent = form.site.trim() || form.label.trim() ? g.noteHelp : g.bare }
  const submit = async () => {
    if (!check(true)) return field.focus()
    const { site, ...choice } = form
    const former = app.relay?.id ?? null
    await app.make({ from: 'generate', host: hostFromInput(site), choice, work: () => ask({ type: 'generate', site, choice, former }) })
  }
  const domain = h('select', { id: 'nouveau-domaine', class: 'saisie', on: { change: () => {
    form.domainId = domain.value ? Number(domain.value) : null
    fault(domain, null)
    app.jot()
  } } }, h('option', { value: '', text: ALIAS_DOMAIN }), ...domains.map(item => h('option', { value: item.id, text: item.name })))
  domain.value = String(form.domainId ?? '')
  field.addEventListener('change', () => { check(true) })
  const optional = () => h('span', { class: 'discret', text: ` (${g.optional})` })
  const failed = failure?.from === 'generate' ? failure.code : null
  const { relay } = app
  const page = h('form', { class: 'formulaire', on: { submit: event => { event.preventDefault(); if (event.isTrusted) void submit() } } },
    failed === 'domain' ? null : domainNotice(app),
    relay ? h('div', { class: 'echange' }, address(relay.address, 'alias__adresse'), h('p', { class: 'second', text: t.popup.replacingHelp })) : null,
    h('div', { class: 'champ' }, h('label', { for: 'nouveau-site' }, g.site, optional()), field, twin),
    h('div', { class: 'champ' }, h('label', { for: 'nouveau-label' }, g.note, optional()), input('label', { 'maxlength': LABEL_MAX, 'aria-describedby': 'nouveau-label-aide' }), advice),
    h('div', { class: 'duo' }, segments('longueur', g.length, form.short ? 'short' : 'long', [['long', g.long], ['short', g.short]], value => { form.short = value === 'short'; app.jot() }), domains.length ? h('div', { class: 'champ' }, h('label', { for: 'nouveau-domaine', text: g.domain }), chooser(domain)) : null, h('p', { class: 'aide', text: g.shortHelp })),
    h('div', { class: 'formulaire__fin' },
      failure?.from === 'generate' ? warning(app, failure.code, failure.code === 'domain' ? submit : failure.again) : null,
      app.busy === 'generate' ? spinner(t.panel.creating) : failed && FULL.has(failed) ? null : h('div', { class: 'boutons' }, failed === 'domain' ? null : button({ label: relay ? t.popup.replaceAct : g.act, kind: 'primary', disabled: app.offline, act: submit })),
      failed && FULL.has(failed) ? null : room(app)),
    app.offline ? null : h('input', { type: 'submit', hidden: true }))
  check(flagged)
  hint()
  return [page]
}
