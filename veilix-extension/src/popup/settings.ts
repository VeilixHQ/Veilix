import { ALIAS_DOMAIN, SITE_URL } from '../lib/config.ts'
import { button, chooser, h, icon } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import type { Settings } from '../lib/types.ts'
import { alarm, announce, externalLink, formatDate } from '../lib/window.ts'
import { segments } from './generate.ts'
import { aide, CONTROL, section, site } from './parts.ts'
import type { App, View } from './state.ts'

const REACH = 160
const SETTLE_MS = 300
const SOURCE = 'https://github.com/VeilixHQ/Veilix'
const REDRAWN: (keyof Settings)[] = ['lang', 'detect', 'mutedSites', 'notifications', 'iconClick', 'prefer', 'insert']
type Flag = 'detect' | 'suggest'

const SAVED_MS = 1800
const INBOXES = 2
let unfolded = false

function keys(app: App, ...shortcuts: string[]): HTMLElement {
  const names: Record<string, string> = { Shift: app.t.options.shift, Enter: app.t.options.enter, Escape: app.t.options.escape }
  return h('span', { class: 'touches' }, ...shortcuts.map(shortcut => h('span', {}, ...shortcut.split('+').map(key => h('kbd', { text: names[key] ?? key })))))
}

function departure(app: App): HTMLElement {
  const { t } = app
  const o = t.options
  const zone = h('li', {})
  const leave = async (): Promise<void> => {
    const reply = await ask({ type: 'disconnect' })
    if (!reply.ok) return app.complain(reply.error, { again: leave })
    app.made = null
    await app.load()
    app.draw('.tete h1')
    if (reply.value) announce(app.t.options.disconnected)
    else alarm(app.t.options.disconnectedOffline)
  }
  const offer = () => zone.replaceChildren(button({ label: o.disconnect, kind: 'retrait', act: confirm }))
  const back = () => {
    offer()
    zone.querySelector('button')?.focus()
  }
  const confirm = () => {
    zone.replaceChildren(h('div', { 'class': 'confirmation', 'data-annulable': '', 'on': { cancel: back } },
      h('h3', { text: o.disconnectTitle, tabindex: '-1' }),
      h('p', { class: 'second', text: o.disconnectHelp }),
      h('div', { class: 'boutons' }, button({ label: o.disconnectConfirm, kind: 'final', act: leave }), button({ label: o.stay, kind: 'ghost', act: back }))))
    zone.scrollIntoView({ block: 'nearest' })
    zone.querySelector('h3')?.focus()
  }
  offer()
  return zone
}

function space(app: App): HTMLElement | null {
  const { snapshot } = app.data
  if (!snapshot?.account) return null
  const o = app.t.options
  const { plan, openedAt } = snapshot.account
  const inboxes = [...new Set(snapshot.aliases.map(alias => alias.destination).filter(Boolean))]
  const opened = formatDate(openedAt)
  return h('div', { class: 'reglage reglage--seul' }, h('div', {},
    h('p', { class: 'appareil', text: o.space(o.offers[plan] ?? plan) }),
    opened ? h('p', { text: o.opened(opened) }) : null,
    inboxes.length ? h('p', { text: o.arrives(inboxes.slice(0, INBOXES), Math.max(0, inboxes.length - INBOXES)) }) : null))
}

function summary(app: App, parts: HTMLElement[]): HTMLElement {
  const main = document.querySelector('main')!
  let settled = 0
  const entries = parts.flatMap(part => {
    const title = part.querySelector('h2')
    if (!title) return []
    const control = h('button', { type: 'button', text: title.textContent, on: { click: () => {
      settled = Date.now() + SETTLE_MS
      part.scrollIntoView({ block: 'start' })
      title.tabIndex = -1
      title.focus({ preventScroll: true })
      mark(control)
    } } })
    return [{ part, control }]
  })
  const mark = (current: HTMLElement | undefined) => {
    for (const { control } of entries) {
      if (control === current) control.setAttribute('aria-current', 'true')
      else control.removeAttribute('aria-current')
    }
  }
  const nav = h('nav', { 'class': 'sommaire', 'aria-label': app.t.popup.tabs.settings }, ...entries.map(({ control }) => control))
  const follow = () => {
    if (!nav.isConnected) return main.removeEventListener('scroll', follow)
    if (Date.now() < settled) return
    const line = main.getBoundingClientRect().top + REACH
    mark(entries.filter(({ part }, at) => at === 0 || part.getBoundingClientRect().top <= line).at(-1)?.control)
  }
  main.addEventListener('scroll', follow, { passive: true })
  mark(entries[0]?.control)
  return nav
}

export const settings: View = app => {
  const { t, data } = app
  const o = t.options
  const { settings: current, snapshot } = data
  const connected = data.session === 'connected'
  const domains = snapshot?.domains ?? []

  const write = async (changes: Partial<Settings>): Promise<boolean> => {
    const reply = await ask({ type: 'settings:save', changes })
    await app.load()
    if (!reply.ok || REDRAWN.some(name => name in changes)) app.draw()
    if (!reply.ok) await app.complain(reply.error, { again: () => save(changes) })
    return reply.ok
  }
  const save = async (changes: Partial<Settings>) => {
    if (!await write(changes)) return
    announce(app.t.options.saved, { quiet: true })
    document.querySelector('.enregistre')?.remove()
    const told = h('span', { 'class': 'enregistre', 'aria-hidden': 'true' }, icon('check'), app.t.options.savedShort)
    document.activeElement?.closest('.reglage')?.querySelector('legend, label')?.append(told)
    setTimeout(() => told.remove(), SAVED_MS)
  }
  const toggle = (id: string, label: string, help: string, checked: boolean, change: (checked: boolean) => void) => {
    const box = h('input', { 'type': 'checkbox', 'role': 'switch', 'class': 'bascule', id, 'checked': checked, 'aria-describedby': `${id}-aide`, 'on': { change: () => change(box.checked) } })
    return h('div', { class: 'reglage reglage--bascule' }, h('div', {}, h('label', { for: id, text: label }), h('p', { id: `${id}-aide`, text: help })), box)
  }
  const flag = (name: Flag, label: string, help: string) => toggle(name, label, help, current[name], checked => { void save({ [name]: checked }) })
  const forget = async (work: () => Promise<boolean>, message: string, focus: string, back?: Partial<Settings>) => {
    const { recents } = data
    if (!await work()) return
    await app.load()
    app.draw(focus)
    announce(message, { undo: recents.length || back ? async () => {
      if (back && !await write(back)) return
      const reply = await ask({ type: 'history:restore', recents })
      await app.load()
      app.draw(focus)
      if (!reply.ok) await app.complain(reply.error)
    } : undefined })
  }
  const pick = (name: string, label: string, value: string, options: [string, string][], change: (value: string) => void, help?: string) => h('div', { class: 'reglage reglage--segments' }, segments(name, label, value, options, change), help ? h('p', { text: help }) : null)
  const domain = () => {
    const select = h('select', { 'id': 'domaine', 'class': 'saisie', 'aria-describedby': 'domaine-aide', 'on': { change: () => { void save({ domainId: select.value ? Number(select.value) : null }) } } }, h('option', { value: '', text: ALIAS_DOMAIN }), ...domains.map(item => h('option', { value: item.id, text: item.name })))
    select.value = String(current.domainId ?? '')
    return h('div', { class: 'reglage' }, h('div', {}, h('label', { for: 'domaine', text: o.domain }), h('p', { id: 'domaine-aide', text: o.domainHelp })), chooser(select))
  }
  const notify = async (wanted: boolean) => {
    if (wanted && !await chrome.permissions.request({ permissions: ['notifications'] })) {
      app.draw()
      return alarm(o.notificationsDenied)
    }
    if (!wanted) await chrome.permissions.remove({ permissions: ['notifications'] })
    await save({ notifications: wanted })
  }
  const reset = async (): Promise<void> => {
    const reply = await ask({ type: 'settings:reset' })
    if (!reply.ok) return app.complain(reply.error, { again: reset })
    await app.load()
    app.draw('#retablir')
    announce(app.t.options.resetDone, { undo: async () => {
      if (!await write(current)) return
      app.draw('#retablir')
      announce(app.t.options.saved)
    } })
  }
  const speakAgain = async (host: string) => {
    if (!await write({ mutedSites: current.mutedSites.filter(item => item !== host) })) return
    announce(app.t.popup.unmuted(host), { undo: () => write({ mutedSites: current.mutedSites }) })
  }
  const firefox = chrome.runtime.getURL('').startsWith('moz-extension:')
  const api = chrome.commands as { openShortcutSettings?: () => Promise<void> }
  const restore = button({ label: o.reset, kind: 'ghost', act: reset })
  restore.id = 'retablir'

  const shortcuts = section(o.shortcuts, null,
    h('div', { class: 'pile' }, h('h3', { text: o.everywhere }), h('ul', {}, ...app.commands.map(command => h('li', {}, h('span', { text: t.commands[command.name ?? ''] ?? command.description ?? '' }), command.shortcut ? keys(app, command.shortcut) : h('span', { class: 'discret', text: o.shortcutNone }))), current.detect && current.suggest ? h('li', {}, h('span', { text: o.inField }), keys(app, '↓')) : null)),
    h('div', { class: 'rangee rangee--suite' }, firefox && !api.openShortcutSettings
      ? h('p', { class: 'discret', text: o.shortcutsManual })
      : button({ label: o.shortcutsEdit, act: () => (firefox ? api.openShortcutSettings?.() : chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })) })),
    connected ? h('div', { class: 'pile' }, h('h3', { text: o.inside }), h('ul', {}, ...([['search', `${CONTROL}+F`, '/'], ['first', 'Enter'], ['browse', '↑', '↓'], ['insert', `${CONTROL}+Enter`], ['copy', `${CONTROL}+C`], ['undo', `${CONTROL}+Z`], ['leave', 'Escape']] as const).map(([name, ...shortcuts]) => h('li', {}, h('span', { text: o.keys[name] }), keys(app, ...shortcuts))))) : null)
  const heading = shortcuts.querySelector('h2')!
  if (app.large) Object.assign(heading, { id: 'raccourcis', tabIndex: -1 })
  const folded: HTMLDetailsElement = h('details', { id: 'raccourcis', class: 'section replie', tabindex: '-1', open: unfolded, on: { toggle: () => { unfolded = folded.open }, focus: () => { folded.open = true } } })
  if (!app.large) folded.append(h('summary', {}, heading, icon('down')), shortcuts.querySelector('.section__corps')!)

  const parts = [
    connected ? null : section(o.connection, null, h('div', { class: 'rangee' }, h('p', { class: 'second', text: o.signedOutHelp }), button({ label: t.panel.connect, kind: 'primary', act: () => ask({ type: 'connect' }) }))),
    section(o.fields, null,
      flag('detect', o.detect, o.detectHelp),
      current.detect ? flag('suggest', o.suggest, o.suggestHelp) : null,
      current.detect ? pick('icone', o.iconClick, current.iconClick, (['panel', 'direct'] as const).map(value => [value, o.iconClicks[value]]), value => { void save({ iconClick: value as Settings['iconClick'] }) }, current.iconClick === 'panel' ? o.iconClickHelp.panel : o.iconClickHelp[current.prefer]) : null,
      pick('preference', o.prefer, current.prefer, (['existing', 'new'] as const).map(value => [value, o.prefers[value]]), value => { void save({ prefer: value as Settings['prefer'] }) }, o.preferHelp[current.prefer]),
      current.mutedSites.length ? h('div', { class: 'pile' }, h('h3', { text: o.muted }), h('ul', {}, ...current.mutedSites.map(host => h('li', {}, h('span', { text: host }), button({ label: o.unmute(host), kind: 'ghost', symbol: 'close', iconOnly: true, act: () => speakAgain(host) }))))) : null),
    section(o.generation, null,
      pick('insertion', o.insert, current.insert, (['direct', 'ask'] as const).map(value => [value, o.inserts[value]]), value => { void save({ insert: value as Settings['insert'] }) }, o.insertHelp[current.insert]),
      pick('taille', o.length, current.short ? 'short' : 'long', [['long', o.long], ['short', o.short]], value => { void save({ short: value === 'short' }) }),
      domains.length ? domain() : null),
    section(o.appearance, null,
      pick('theme', o.theme, current.theme, (['system', 'light', 'dark'] as const).map(value => [value, o.themes[value]]), value => { void save({ theme: value as Settings['theme'] }) }),
      pick('langue', o.lang, current.lang, (['auto', 'fr', 'en'] as const).map(value => [value, o.langs[value]]), value => { void save({ lang: value as Settings['lang'] }) })),
    section(o.privacy, null,
      toggle('history', o.history, o.historyHelp, current.history, checked => { void (checked ? save({ history: true }) : forget(() => write({ history: false }), o.cleared, '#history', { history: true })) }),
      data.recents.length ? h('div', { class: 'rangee rangee--suite' }, button({ label: o.clearHistory, act: () => forget(async () => {
        const reply = await ask({ type: 'history:clear' })
        if (!reply.ok) await app.complain(reply.error)
        return reply.ok
      }, o.cleared, '#history') })) : null,
      toggle('notifications', o.notifications, o.notificationsHelp, app.notified, checked => { void notify(checked) }),
      h('div', { class: 'rangee' }, aide(app, 'privacy'))),
    connected ? section(o.connection, null,
      data.device ? h('div', { class: 'reglage reglage--seul' }, h('div', {}, h('p', { class: 'appareil', text: data.device }), data.since ? h('p', { text: o.since(formatDate(data.since) ?? '') }) : null)) : null,
      space(app),
      h('ul', { class: 'acces' },
        h('li', {}, site(app, t.popup.dashboard, '/dashboard')),
        h('li', {}, site(app, o.devices, '/settings?onglet=securite')),
        h('li', {}, site(app, o.inboxes, '/settings?onglet=boites')),
        departure(app))) : null,
    app.large ? shortcuts : folded,
    h('div', { class: 'remise' }, restore),
    h('footer', { class: 'liens' },
      externalLink(o.policy, `${SITE_URL}${t.pages.privacy}`, t.popup.newTab, { marked: true }),
      externalLink(o.source, SOURCE, t.popup.newTab, { marked: true }),
      h('span', { text: o.version(chrome.runtime.getManifest().version) })),
  ].filter(part => part !== null)
  return app.large ? [h('div', { class: 'reperes' }, h('div', { class: 'groupes' }, ...parts), summary(app, parts))] : parts
}
