import { SITE_URL } from '../lib/config.ts'
import { button, chooser, h, mark } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import { TEXTS, type Texts } from '../lib/texts.ts'
import type { Overview, Settings } from '../lib/types.ts'
import { announce, dressWindow, externalLink } from '../lib/window.ts'

const SOURCE = 'https://github.com/VeilixHQ/Veilix'
const main = document.getElementById('contenu') as HTMLElement
let data: Overview
let t: Texts = TEXTS.fr
const REDRAWN: (keyof Settings)[] = ['lang', 'mutedSites', 'notifications']

async function load(sync = false): Promise<void> {
  const reply = await ask({ type: 'overview', host: null, sync })
  if (!reply.ok) return
  data = reply.value
  t = dressWindow(data.settings)
  document.title = `${t.options.title} | Veilix`
}

async function save(changes: Partial<Settings>): Promise<void> {
  const reply = await ask({ type: 'settings:save', changes })
  const focused = document.activeElement?.id
  await load()
  if (!reply.ok || REDRAWN.some(name => name in changes)) {
    await render()
    if (focused) document.getElementById(focused)?.focus()
  }
  announce(reply.ok ? t.options.saved : t.errors[reply.error])
}

type Flag = 'detect' | 'suggest' | 'history'

function toggle(id: string, label: string, help: string, checked: boolean, change: (checked: boolean) => void): HTMLElement {
  const box = h('input', { 'type': 'checkbox', 'role': 'switch', 'class': 'bascule', id, 'checked': checked, 'aria-describedby': `${id}-aide`, 'on': { change: () => change(box.checked) } })
  return h('div', { class: 'reglage reglage--bascule' }, h('div', {}, h('label', { for: id, text: label }), h('p', { id: `${id}-aide`, text: help })), box)
}

function flag(name: Flag, label: string, help: string): HTMLElement {
  return toggle(name, label, help, data.settings[name], checked => { void save({ [name]: checked }) })
}

function choice(id: string, label: string, value: string, options: [string, string][], change: (value: string) => void): HTMLElement {
  const select = h('select', { id, class: 'saisie', on: { change: () => change(select.value) } }, ...options.map(([key, text]) => h('option', { value: key, text })))
  select.value = value
  return h('div', { class: 'reglage' }, h('label', { for: id, text: label }), chooser(select))
}

function block(title: string, ...content: (Node | null)[]): HTMLElement {
  return h('section', { class: 'bloc' }, h('h2', { text: title }), ...content)
}

async function disconnect(): Promise<void> {
  const reply = await ask({ type: 'disconnect' })
  await load()
  await render()
  announce(!reply.ok ? t.errors[reply.error] : reply.value ? t.options.disconnected : t.options.disconnectedOffline)
}

async function setNotifications(wanted: boolean): Promise<void> {
  if (wanted && !await chrome.permissions.request({ permissions: ['notifications'] })) {
    await render()
    return announce(t.options.notificationsDenied)
  }
  if (!wanted) await chrome.permissions.remove({ permissions: ['notifications'] })
  await save({ notifications: wanted })
}

async function shortcuts(): Promise<HTMLElement> {
  const commands = await chrome.commands.getAll()
  const api = chrome.commands as { openShortcutSettings?: () => Promise<void> }
  const firefox = chrome.runtime.getURL('').startsWith('moz-extension:')
  const edit = firefox && !api.openShortcutSettings
    ? h('p', { class: 'discret', text: t.options.shortcutsManual })
    : button({ label: t.options.shortcutsEdit, act: () => (firefox ? api.openShortcutSettings?.() : chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })) })
  return block(t.options.shortcuts,
    h('ul', { class: 'pile' }, ...commands.map(command => h('li', {}, h('span', { text: t.commands[command.name ?? ''] ?? command.description ?? '' }), command.shortcut ? h('span', { class: 'touches' }, ...command.shortcut.split('+').map(key => h('kbd', { text: key }))) : h('span', { class: 'discret', text: t.options.shortcutNone })))),
    h('div', { class: 'rangee' }, edit))
}

function resetBlock(): HTMLElement {
  const zone = h('div', { class: 'rangee' })
  const idle = () => zone.replaceChildren(button({ label: t.options.reset, act: confirm }))
  const confirm = () => {
    zone.replaceChildren(h('p', { text: `${t.options.resetTitle} ${t.options.resetHelp}` }), h('div', { class: 'groupe' },
      button({ label: t.cancel, act: idle }),
      button({ label: t.options.reset, kind: 'primary', act: async () => {
        await ask({ type: 'settings:reset' })
        await load()
        await render()
        announce(t.options.resetDone)
      } })))
    zone.querySelector('button')?.focus()
  }
  idle()
  return zone
}

async function render(): Promise<void> {
  const o = t.options
  const { settings, snapshot } = data
  const connected = data.session === 'connected'
  const domains = snapshot?.domains ?? []
  const granted = settings.notifications && await chrome.permissions.contains({ permissions: ['notifications'] })
  const keys = await shortcuts()
  main.replaceChildren(
    h('div', { class: 'entete' }, mark(), h('h1', { text: o.title })),
    block(o.connection,
      h('p', { class: 'connexion second' }, h('span', { class: `etat etat--${connected ? 'connected' : 'disabled'}` }), connected ? o.connectedHelp : o.signedOutHelp),
      h('div', { class: 'rangee' },
        connected ? button({ label: o.disconnect, kind: 'danger', act: disconnect }) : button({ label: t.panel.connect, kind: 'primary', act: () => ask({ type: 'connect' }) }),
        externalLink(o.devices, `${SITE_URL}/settings?onglet=securite`, t.popup.newTab))),
    block(o.fields,
      flag('detect', o.detect, o.detectHelp),
      flag('suggest', o.suggest, o.suggestHelp),
      choice('icone', o.iconClick, settings.iconClick, [['panel', o.iconPanel], ['direct', o.iconDirect]], value => { void save({ iconClick: value as Settings['iconClick'] }) }),
      choice('preference', o.prefer, settings.prefer, [['existing', o.preferExisting], ['new', o.preferNew]], value => { void save({ prefer: value as Settings['prefer'] }) }),
      choice('insertion', o.insert, settings.insert, [['direct', o.insertDirect], ['ask', o.insertAsk]], value => { void save({ insert: value as Settings['insert'] }) }),
      h('div', { class: 'pile' }, h('span', { text: o.muted }), settings.mutedSites.length
        ? h('ul', {}, ...settings.mutedSites.map(site => h('li', {}, h('span', { text: site }), button({ label: o.unmute(site), kind: 'ghost', symbol: 'close', iconOnly: true, act: () => save({ mutedSites: settings.mutedSites.filter(item => item !== site) }) }))))
        : h('p', { class: 'discret', text: o.mutedEmpty }))),
    block(o.generation,
      choice('longueur', o.length, settings.short ? 'short' : 'long', [['long', o.long], ['short', o.short]], value => { void save({ short: value === 'short' }) }),
      domains.length ? choice('domaine', o.domain, String(settings.domainId ?? ''), [['', o.veilixDomain], ...domains.map((domain): [string, string] => [String(domain.id), domain.name])], value => { void save({ domainId: value ? Number(value) : null }) }) : null),
    keys,
    block(o.appearance,
      choice('theme', o.theme, settings.theme, (['system', 'light', 'dark'] as const).map(value => [value, o.themes[value]]), value => { void save({ theme: value as Settings['theme'] }) }),
      choice('langue', o.lang, settings.lang, (['auto', 'fr', 'en'] as const).map(value => [value, o.langs[value]]), value => { void save({ lang: value as Settings['lang'] }) })),
    block(o.privacy,
      flag('history', o.history, o.historyHelp),
      toggle('notifications', o.notifications, o.notificationsHelp, granted, checked => { void setNotifications(checked) }),
      h('div', { class: 'rangee' }, button({ label: o.clearHistory, disabled: !data.recents.length, act: async () => {
        await ask({ type: 'history:clear' })
        await load()
        await render()
        announce(o.cleared)
      } }))),
    resetBlock(),
    h('footer', { class: 'liens' }, externalLink(o.policy, `${SITE_URL}/confidentialite`, t.popup.newTab), externalLink(o.source, SOURCE, t.popup.newTab), h('span', { text: o.version(chrome.runtime.getManifest().version) })))
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ('session' in changes || 'ended' in changes)) void load().then(render)
})

void load(true).then(render)
