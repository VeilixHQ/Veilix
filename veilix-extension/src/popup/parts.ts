import { fullness, matchedSite, nameOf as describe, needsCheck, newestFirst, roomLeft, waits } from '../lib/aliases.ts'
import { ALIAS_DOMAIN, SITE_URL } from '../lib/config.ts'
import { address, button, copyButton, h, icon, spinner } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { LASTING, remedyFor } from '../lib/remedies.ts'
import type { Alias, AliasStatus, ErrorCode, Topic } from '../lib/types.ts'
import { announce, externalLink, formatDate } from '../lib/window.ts'
import type { App, Made, Origin } from './state.ts'

const BRIEF = 32

export const CONTROL = navigator.userAgent.includes('Mac') ? '⌘' : 'Ctrl'

export { describe }

export function brief(alias: Alias): string {
  const name = describe(alias)
  return name.length > BRIEF ? `${name.slice(0, BRIEF - 1).trimEnd()}…` : name
}

export function copier(app: App, value: string, label = app.t.popup.copy(value), before?: () => void): HTMLButtonElement {
  return copyButton(label, app.t.panel.copied, () => {
    before?.()
    return app.copy(value)
  })
}

export function heading(title: string, aside: Node | string | null = null): HTMLElement {
  return h('div', { class: 'section__tete' }, h('h2', { class: 'section__titre', text: title }), typeof aside === 'string' ? h('span', { class: 'discret', text: aside }) : aside)
}

export function section(title: string, aside: Node | string | null, ...content: (Node | null)[]): HTMLElement {
  return h('section', { class: 'section' }, heading(title, aside), h('div', { class: 'section__corps' }, ...content))
}

export function site(app: App, label: string, path: string, kind?: 'primary' | 'secondary'): HTMLAnchorElement {
  return externalLink(label, `${SITE_URL}${path}`, app.t.popup.newTab, { className: kind ? `btn btn--${kind}` : 'sortie', marked: true })
}

export function aide(app: App, topic: Topic, label = app.t.help.topics[topic][0]): HTMLButtonElement {
  const trigger = h('button', { 'type': 'button', 'class': 'lien', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'text': label, 'on': { click: () => openHelp(app, trigger, topic) } })
  return trigger
}

export function helpWays(app: App, topic: Topic): HTMLElement | null {
  const { t } = app
  const connected = app.data.session === 'connected'
  const way = topic === 'silent' ? button({ label: t.settings, act: () => app.go('settings', '.tete h1') })
    : topic === 'privacy' ? site(app, t.options.policy, t.pages.privacy, 'secondary')
      : !connected ? null
        : topic === 'pending' ? site(app, t.popup.confirmInbox, '/dashboard?statut=pending', 'secondary')
          : topic === 'inbox' ? site(app, t.options.inboxes, '/settings?onglet=boites', 'secondary')
            : topic === 'room' ? site(app, t.popup.plans, t.pages.plans, 'secondary')
              : topic === 'leak' && app.tab !== 'protection' && app.aliases().some(needsCheck) ? button({ label: t.help.alerts, act: () => app.go('protection', '.tete h1') })
                : null
  return way && h('div', { class: 'boutons' }, way)
}

export function full(app: App): boolean {
  return fullness(app.data.snapshot?.account) !== null
}

export function fullWays(app: App, kind: 'primary' | 'secondary' = 'secondary'): HTMLElement {
  const { t } = app
  return h('div', { class: 'boutons' }, button({ label: t.panel.all, kind, act: () => app.go('aliases', '.tete h1') }), fullness(app.data.snapshot?.account) === 'quota-pro' ? site(app, t.popup.plans, t.pages.plans, 'secondary') : null)
}

export function doubtful(app: App, alias: Alias): boolean {
  return needsCheck(alias) && !app.recognised(alias)
}

export function crowded(app: App, alias: Alias): boolean {
  return alias.status === 'disabled' && roomLeft(app.data.snapshot?.account) < 1
}

export function waiting(app: App): HTMLElement | null {
  const count = app.aliases().filter(waits).length
  if (!count) return null
  const { popup } = app.t
  return signal(popup.waiting(count), externalLink(popup.confirmInbox, `${SITE_URL}/dashboard?statut=pending`, popup.newTab, { marked: true }))
}

function remedy(app: App, code: ErrorCode, again: () => unknown): Node[] {
  const { t } = app
  if (code === 'signed-out' || code === 'expired') return [button({ label: t.panel.connect, act: () => ask({ type: 'connect' }) })]
  if (code === 'domain') return [button({ label: t.panel.standard(ALIAS_DOMAIN), kind: 'primary', act: again })]
  const way = remedyFor(code, t)
  return [
    way ? externalLink(way.label, way.href, t.popup.newTab, { className: 'btn btn--secondary', marked: true }) : null,
    (code === 'quota' || code === 'quota-pro') && app.aliases().length ? button({ label: t.panel.all, act: () => app.go('aliases', '.tete h1') }) : null,
    LASTING.has(code) ? null : button({ label: t.retry, act: again }),
  ].filter(part => part !== null)
}

export function warning(app: App, code: ErrorCode, again: () => unknown): HTMLElement {
  const ways = remedy(app, code, again)
  return h('div', { class: 'avis avis--erreur', role: 'alert' }, icon('warn'), h('div', {}, h('p', { text: app.t.errors[code] }), ways.length ? h('div', { class: 'boutons' }, ...ways) : null))
}

export function domainNotice(app: App): HTMLElement | null {
  const { popup } = app.t
  if (!app.data.domainLost) return null
  const accept = async () => {
    if (await app.act({ type: 'settings:save', changes: { domainId: null } }) === null) return
    await app.load()
    app.draw('.tete h1')
  }
  return h('div', { class: 'avis avis--attention' }, icon('warn'), h('div', {}, h('p', { text: popup.domainLost }), h('div', { class: 'boutons' }, button({ label: popup.understood, act: accept }))))
}

export function unfinished(app: App, former: Alias): HTMLElement | null {
  const { popup } = app.t
  const swap = app.data.swaps.find(item => item.former === former.id)
  const fresh = swap && app.aliases().find(alias => alias.id === swap.fresh)
  if (!fresh) return null
  const settle = async (message: { type: 'swap:end'; id: number } | { type: 'swap:start'; id: number; fresh: number }): Promise<boolean> => {
    const reply = await ask(message)
    if (!reply.ok) {
      void app.complain(reply.error)
      return false
    }
    await app.load()
    app.draw('.tete h1')
    return true
  }
  const keep = async () => {
    if (await settle({ type: 'swap:end', id: former.id })) announce(popup.bothKept, { undo: () => settle({ type: 'swap:start', id: former.id, fresh: fresh.id }) })
  }
  return h('div', { class: 'echange' },
    h('p', { class: 'texte', text: popup.swapHelp(former.sites[0] ?? fresh.sites[0] ?? null) }),
    h('dl', { class: 'faits' },
      h('div', { class: 'fait-ligne' }, h('dt', { text: popup.fresh }), h('dd', {}, address(fresh.address, 'alias__adresse'), copier(app, fresh.address))),
      h('div', { class: 'fait-ligne' }, h('dt', { text: popup.former }), h('dd', {}, address(former.address, 'alias__adresse')))),
    h('div', { class: 'boutons' },
      button({ label: popup.disableOld, kind: app.tab === 'home' ? 'secondary' : 'primary', disabled: app.offline, act: () => toggleAlias(app, former, '.tete h1') }),
      button({ label: popup.keepBoth, kind: 'ghost', act: keep })))
}

export function fault(field: HTMLInputElement | HTMLSelectElement, message: string | null): void {
  const id = `${field.id}-erreur`
  const place = field.closest('.champ, .sites') ?? field.parentElement!
  document.getElementById(id)?.remove()
  place.querySelector(`[id="${id}"]`)?.remove()
  const described = (field.getAttribute('aria-describedby') ?? '').split(' ').filter(name => name && name !== id)
  if (message) described.unshift(id)
  if (described.length) field.setAttribute('aria-describedby', described.join(' '))
  else field.removeAttribute('aria-describedby')
  if (!message) return field.removeAttribute('aria-invalid')
  field.setAttribute('aria-invalid', 'true')
  place.append(h('p', { id, class: 'erreur', role: 'alert' }, h('span', { text: message })))
}

export function ghosts(count: number): HTMLElement {
  return h('ul', { 'class': 'liste', 'aria-hidden': 'true' }, ...Array.from({ length: count }, () => h('li', { class: 'fantome' }, h('span'), h('span'))))
}

let menu: HTMLElement | null = null
let owner: HTMLElement | null = null
let held: HTMLElement | null = null

document.addEventListener('pointerdown', () => { held = menu?.matches(':popover-open') ? owner : null }, true)
document.addEventListener('click', () => { held = null })

export function afterMenu(act: () => void): void {
  if (menu?.matches(':popover-open')) menu.addEventListener('toggle', act, { once: true })
  else act()
}

function float(trigger: HTMLElement, panel: HTMLElement, side: 'start' | 'end'): void {
  menu?.remove()
  menu = panel
  owner = trigger
  const moved = new AbortController()
  const follow = () => {
    const place = trigger.getBoundingClientRect()
    const main = document.querySelector('main')!.getBoundingClientRect()
    const area = (trigger.closest('.volet, .defile, .bande') ?? document.querySelector('main')!).getBoundingClientRect()
    if (!trigger.isConnected || place.bottom <= area.top || place.top >= area.bottom) return panel.hidePopover()
    const above = place.bottom + panel.offsetHeight + 8 > main.bottom
    const wanted = side === 'end' ? place.right - panel.offsetWidth : place.left - 16
    panel.style.left = `${Math.max(8, Math.min(wanted, innerWidth - panel.offsetWidth - 8))}px`
    panel.style.top = `${Math.max(8, above ? place.top - panel.offsetHeight - 4 : place.bottom + 4)}px`
  }
  panel.addEventListener('toggle', event => {
    const open = (event as ToggleEvent).newState === 'open'
    trigger.setAttribute('aria-expanded', String(open))
    if (open) return
    moved.abort()
    panel.remove()
  })
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    panel.hidePopover()
    trigger.focus()
  })
  panel.showPopover()
  follow()
  addEventListener('scroll', follow, { capture: true, passive: true, signal: moved.signal })
  addEventListener('resize', follow, { signal: moved.signal })
}

function openHelp(app: App, trigger: HTMLElement, topic: Topic): void {
  if (held === trigger) return
  const { t } = app
  const [asked, answer] = t.help.topics[topic]
  const close = () => {
    bubble.hidePopover()
    trigger.focus()
  }
  const bubble = h('div', { 'class': 'bulle', 'popover': 'auto', 'role': 'dialog', 'aria-labelledby': 'bulle-titre', 'tabindex': '-1', 'on': { click: event => { if ((event.target as HTMLElement).closest('.boutons')) bubble.hidePopover() } } },
    h('div', { class: 'bulle__tete' }, h('h2', { id: 'bulle-titre', text: asked }), button({ label: t.close, kind: 'ghost', symbol: 'close', iconOnly: true, act: close })),
    h('p', { class: 'texte', text: answer }),
    h('div', { class: 'boutons' }, ...(helpWays(app, topic)?.childNodes ?? []), button({ label: t.help.all, kind: 'ghost', act: () => app.help(topic) })))
  document.querySelector('main')!.append(bubble)
  float(trigger, bubble, 'start')
  bubble.focus({ preventScroll: true })
}

type Entry = { label: string; act: () => unknown; danger?: boolean; disabled?: boolean; keys?: string; why?: string | null }

function openMenu(trigger: HTMLElement, label: string, entries: Entry[]): void {
  if (held === trigger) return
  const list = h('div', { 'class': 'menu', 'popover': 'auto', 'role': 'group', 'aria-label': label }, ...entries.flatMap(entry => {
    const choice = button({ label: entry.label, kind: entry.danger ? 'retrait' : 'ghost', disabled: entry.disabled, act: () => {
      list.hidePopover()
      return entry.act()
    } })
    if (entry.keys) choice.append(h('kbd', { 'aria-hidden': 'true', 'text': entry.keys }))
    return entry.why ? [choice, h('p', { class: 'menu__raison', text: entry.why })] : [choice]
  }))
  list.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    event.stopPropagation()
    const items = [...list.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const next = items.indexOf(document.activeElement as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1)
    items.at(next % items.length)?.focus()
  })
  trigger.after(list)
  float(trigger, list, 'end')
  list.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
}

export async function toggleAlias(app: App, alias: Alias, focus?: string, active = alias.status === 'disabled'): Promise<void> {
  const again = () => toggleAlias(app, alias, focus, active)
  const reply = await ask({ type: 'alias:active', id: alias.id, active })
  if (!reply.ok) return app.complain(reply.error, { again })
  await app.load()
  app.draw(document.activeElement?.matches('input[type="text"]') ? undefined : focus)
  const { enabled, disabled } = app.t.popup
  announce((active ? enabled : disabled)(brief(alias)), { undo: () => toggleAlias(app, alias, focus, !active) })
}

type Mark = { kind: AliasStatus; text: string }

function markOf(app: App, alias: Alias): Mark | null {
  const { swaps } = app.data
  if (alias.status === 'active' && swaps.some(swap => swap.former === alias.id)) return { kind: 'active', text: app.t.popup.former }
  if (alias.status === 'active' && swaps.some(swap => swap.fresh === alias.id)) return { kind: 'active', text: app.t.popup.fresh }
  if (alias.status !== 'active') return { kind: alias.status, text: app.t.status[alias.status] }
  return needsCheck(alias) ? app.recognised(alias) ? { kind: 'active', text: app.t.popup.senderKnown } : { kind: 'pending', text: app.t.popup.toCheck } : null
}

type Look = { here?: boolean; marked?: boolean; wide?: boolean }

export function facts(app: App, alias: Alias, { here = false, marked = true, wide = false }: Look, state = marked ? markOf(app, alias) : null): Node[] {
  const p = app.t.popup
  const matched = matchedSite(alias, app.listing.query)
  const linked = matched ?? alias.sites[0]
  const others = here || alias.sites.length < 2 ? '' : `+${alias.sites.length - 1}`
  const name = alias.label ?? (here ? null : linked ?? (wide ? p.unnamed : null))
  const named = !here && alias.label && linked ? `${linked} ${others}`.trim() : others
  const place = named ? h('span', { class: 'alias__site', text: named }) : null
  const mark = state ? h('span', { class: `etat etat--${state.kind}`, text: state.text }) : null
  const line = address(alias.address, 'alias__adresse')
  return [
    name ? h('span', { class: matched ? 'alias__titre alias__titre--trouve' : 'alias__titre', title: here ? name : [...new Set([name, ...alias.sites])].join(', ') }, h('span', { class: 'alias__nom', text: name }), place) : null,
    mark ? h('span', { class: 'alias__suite' }, line, mark) : line,
    wide ? h('span', { class: 'alias__trafic', text: p.trafficValue(alias.forwarded, alias.blocked) }) : null,
  ].filter(part => part !== null)
}

export function identity(app: App, alias: Alias, look: Look, state?: Mark | null): HTMLElement {
  return h('button', { 'type': 'button', 'class': 'alias__ouvrir', 'data-alias': alias.id, 'data-adresse': alias.address, 'aria-current': app.beside(alias.id) ? 'true' : undefined, 'on': { click: () => app.open(alias.id) } }, ...facts(app, alias, look, state))
}

export function suspect(app: App, alias: Alias): HTMLElement {
  const p = app.t.popup
  const date = formatDate(alias.leakAt)
  return h('li', { class: 'alias' },
    identity(app, alias, {}, date ? { kind: app.recognised(alias) ? 'active' : 'pending', text: p.since(date) } : null),
    button({ label: app.recognised(alias) ? p.see : p.verify, name: p.verifyName(describe(alias)), act: () => app.open(alias.id) }))
}

export function blockedCount(app: App, alias: Alias): HTMLElement {
  return h('span', { class: 'compte__nombre' }, String(alias.blocked), h('span', { class: 'masque', text: ` ${app.t.protection.blockedUnit(alias.blocked)}` }))
}

function row(app: App, alias: Alias, look: Look): HTMLElement {
  const p = app.t.popup
  const name = describe(alias)
  const disabled = alias.status === 'disabled'
  const insertable = app.fillable && alias.status === 'active'
  const near = look.here || (app.listing.query.trim() !== '' && !doubtful(app, alias))
  const direct = insertable && near ? button({ label: p.insertShort, name: p.insertName(name), kind: look.here ? 'secondary' : 'ghost', act: () => app.insert(alias) }) : null
  const more = button({ label: p.actions(name), kind: 'ghost', symbol: 'more', iconOnly: true, act: () => openMenu(more, p.actions(name), [
    { label: p.open, act: () => app.open(alias.id) },
    ...(insertable && !look.here ? [{ label: p.insert, keys: `${CONTROL} ${app.t.options.enter}`, act: () => app.insert(alias) }] : []),
    { label: disabled ? p.enable : p.disable, disabled: app.offline || crowded(app, alias), why: crowded(app, alias) ? p.noRoom : null, act: () => toggleAlias(app, alias, `[data-actions="${alias.id}"]`) },
    { label: p.remove, disabled: app.offline, act: () => app.open(alias.id, true), danger: true },
  ]) })
  more.dataset.actions = String(alias.id)
  more.setAttribute('aria-expanded', 'false')
  return h('li', { class: disabled ? 'alias alias--eteint' : 'alias' },
    identity(app, alias, look),
    direct,
    app.tab === 'aliases' && (app.listing.sort === 'blocked' || app.listing.filter === 'blocked') ? blockedCount(app, alias) : null,
    copier(app, alias.address),
    more)
}

export function list(app: App, aliases: Alias[], look: Look = {}): HTMLElement {
  return h('ul', { class: look.wide ? 'liste liste--large' : 'liste' }, ...aliases.map(alias => row(app, alias, look)))
}

export function latestFirst(aliases: Alias[]): Alias[] {
  return [...aliases].sort(newestFirst)
}

export function madeFrom(app: App, from: Origin): Made | null {
  return app.made?.from === from ? app.made : null
}

export function copyWide(app: App, alias: Alias, kind: 'primary' | 'secondary'): HTMLButtonElement {
  return button({ label: app.t.panel.copy, name: app.t.popup.copy(alias.address), kind, act: () => app.copy(alias.address) })
}

export function signal(text: string, ...after: (Node | null)[]): HTMLElement {
  return h('div', { class: 'signal' }, icon('warn'), h('p', {}, text, ...after.flatMap(part => part ? [' ', part] : [])))
}

export function copiesWide(app: App, alias: Alias, extra: HTMLElement | null = null): boolean {
  return alias.status === 'pending' ? !app.fillable : !extra || (alias.status === 'active' && !app.fillable)
}

export function uses(app: App, alias: Alias, extra: HTMLElement | null = null, regenerable = false): HTMLElement {
  const { t, fillable } = app
  const p = t.popup
  const insert = (label: string, kind: 'primary' | 'secondary') => fillable ? button({ label, name: label === p.insertShort ? p.insert : undefined, kind, act: () => app.insert(alias, regenerable) }) : null
  const wide = copiesWide(app, alias, extra)
  if (alias.status === 'pending') return h('div', { class: 'boutons' }, site(app, p.confirmInbox, '/dashboard?statut=pending', 'primary'), insert(t.panel.anyway, 'secondary'), wide ? copyWide(app, alias, 'secondary') : null)
  if (alias.status === 'disabled') return h('div', { class: 'boutons' }, button({ label: p.enable, kind: 'primary', disabled: app.offline || crowded(app, alias), act: () => toggleAlias(app, alias, '.bande .btn') }), extra ?? copyWide(app, alias, 'secondary'))
  const main = doubtful(app, alias) ? 'secondary' : 'primary'
  if (extra && doubtful(app, alias)) return h('div', { class: 'boutons' }, extra, insert(p.insertShort, 'secondary'), wide ? copyWide(app, alias, 'secondary') : null)
  return h('div', { class: 'boutons' }, insert(p.insertShort, main), wide ? copyWide(app, alias, fillable ? 'secondary' : main) : null, extra)
}

export function result(app: App, made: Made): HTMLElement {
  const { t } = app
  const { alias, reused, regenerable } = made.value
  const former = app.aliases().find(item => item.id === made.former && item.status !== 'disabled')
  const linked = made.host ? alias.sites[0] ?? made.host : null
  const ways = uses(app, alias, null, regenerable && made.from === 'home')
  if (made.from === 'home') ways.append(button({ label: t.popup.open, kind: 'ghost', act: () => app.open(alias.id) }))
  return h('section', { 'class': 'bande bande--creation', 'data-resultat': '', 'aria-label': t.generate.title },
    h('p', { class: 'fait', role: 'status' }, icon('check'), h('span', { text: made.replaced ? t.popup.replaced(made.value.kept === true) : reused ? t.popup.reused : linked ? t.generate.createdFor(linked) : t.popup.created })),
    address(alias.address, 'bande__adresse bande__adresse--nee'),
    alias.status === 'pending' ? signal(t.panel.pending) : null,
    ways,
    former ? h('div', { class: 'ancien' }, h('p', { text: t.popup.thenDisable }), address(former.address, 'alias__adresse'), button({ label: t.popup.disableOld, disabled: app.offline, act: () => toggleAlias(app, former, '[data-resultat] .btn') })) : null,
    app.busy === made.from ? spinner(t.panel.creating) : regenerable && !former && !made.taken ? h('div', { class: 'remplacer' },
      button({ label: t.panel.regenerate, kind: 'ghost', disabled: app.offline, act: () => app.make({ from: made.from, host: made.host, choice: made.choice, work: () => ask({ type: 'regenerate', id: alias.id, host: made.host, choice: made.choice }), replaced: true }) }),
      h('p', { class: 'discret', text: t.popup.replaceHelp })) : null)
}
