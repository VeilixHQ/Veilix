import { SITE_URL } from '../lib/config.ts'
import { button, chooser, h } from '../lib/dom.ts'
import { ask } from '../lib/messages.ts'
import type { Settings } from '../lib/types.ts'
import { announce, externalLink } from '../lib/window.ts'
import type { App, View } from './state.ts'

const SOURCE = 'https://github.com/VeilixHQ/Veilix'
const REDRAWN: (keyof Settings)[] = ['lang', 'mutedSites', 'notifications']
type Flag = 'detect' | 'suggest' | 'history'

function block(title: string, ...content: (Node | null)[]): HTMLElement {
  return h('section', { class: 'section' }, h('h2', { class: 'section__titre', text: title }), h('div', { class: 'carte bloc' }, ...content))
}

function reset(app: App): HTMLElement {
  const { t } = app
  const zone = h('div', { class: 'rangee' })
  const idle = () => zone.replaceChildren(button({ label: t.options.reset, act: confirm }))
  const confirm = () => {
    zone.replaceChildren(h('p', { text: `${t.options.resetTitle} ${t.options.resetHelp}` }), h('div', { class: 'groupe' },
      button({ label: t.cancel, act: idle }),
      button({ label: t.options.reset, kind: 'primary', act: async () => {
        await ask({ type: 'settings:reset' })
        await app.load()
        app.draw('.tete h1')
        announce(app.t.options.resetDone)
      } })))
    zone.querySelector('button')?.focus()
  }
  idle()
  return zone
}

export const settings: View = app => {
  const { t, data } = app
  const o = t.options
  const { settings: current, snapshot } = data
  const connected = data.session === 'connected'
  const domains = snapshot?.domains ?? []

  const save = async (changes: Partial<Settings>) => {
    const reply = await ask({ type: 'settings:save', changes })
    await app.load()
    if (!reply.ok || REDRAWN.some(name => name in changes)) app.draw()
    announce(reply.ok ? app.t.options.saved : app.t.errors[reply.error])
  }
  const toggle = (id: string, label: string, help: string, checked: boolean, change: (checked: boolean) => void) => {
    const box = h('input', { 'type': 'checkbox', 'role': 'switch', 'class': 'bascule', id, 'checked': checked, 'aria-describedby': `${id}-aide`, 'on': { change: () => change(box.checked) } })
    return h('div', { class: 'reglage reglage--bascule' }, h('div', {}, h('label', { for: id, text: label }), h('p', { id: `${id}-aide`, text: help })), box)
  }
  const flag = (name: Flag, label: string, help: string) => toggle(name, label, help, current[name], checked => { void save({ [name]: checked }) })
  const choice = (id: string, label: string, value: string, options: [string, string][], change: (value: string) => void) => {
    const select = h('select', { id, class: 'saisie', on: { change: () => change(select.value) } }, ...options.map(([key, text]) => h('option', { value: key, text })))
    select.value = value
    return h('div', { class: 'reglage' }, h('label', { for: id, text: label }), chooser(select))
  }
  const disconnect = async () => {
    const reply = await ask({ type: 'disconnect' })
    app.made = null
    await app.load()
    app.draw('.tete h1')
    announce(!reply.ok ? app.t.errors[reply.error] : reply.value ? app.t.options.disconnected : app.t.options.disconnectedOffline)
  }
  const notify = async (wanted: boolean) => {
    if (wanted && !await chrome.permissions.request({ permissions: ['notifications'] })) {
      app.draw()
      return announce(o.notificationsDenied)
    }
    if (!wanted) await chrome.permissions.remove({ permissions: ['notifications'] })
    await save({ notifications: wanted })
  }
  const firefox = chrome.runtime.getURL('').startsWith('moz-extension:')
  const api = chrome.commands as { openShortcutSettings?: () => Promise<void> }

  return [
    block(o.connection,
      h('div', { class: 'rangee connexion' },
        h('p', { class: 'second' }, h('span', { class: `etat etat--${connected ? 'connected' : 'disabled'}` }), connected ? o.connectedHelp : o.signedOutHelp),
        connected ? button({ label: o.disconnect, kind: 'danger', act: disconnect }) : button({ label: t.panel.connect, kind: 'primary', act: () => ask({ type: 'connect' }) })),
      h('div', { class: 'rangee connexion__liens' },
        externalLink(t.popup.dashboard, `${SITE_URL}/dashboard`, t.popup.newTab),
        externalLink(o.devices, `${SITE_URL}/settings?onglet=securite`, t.popup.newTab))),
    block(o.fields,
      flag('detect', o.detect, o.detectHelp),
      flag('suggest', o.suggest, o.suggestHelp),
      choice('icone', o.iconClick, current.iconClick, [['panel', o.iconPanel], ['direct', o.iconDirect]], value => { void save({ iconClick: value as Settings['iconClick'] }) }),
      choice('preference', o.prefer, current.prefer, [['existing', o.preferExisting], ['new', o.preferNew]], value => { void save({ prefer: value as Settings['prefer'] }) }),
      choice('insertion', o.insert, current.insert, [['direct', o.insertDirect], ['ask', o.insertAsk]], value => { void save({ insert: value as Settings['insert'] }) }),
      h('div', { class: 'pile' }, h('span', { text: o.muted }), current.mutedSites.length
        ? h('ul', {}, ...current.mutedSites.map(site => h('li', {}, h('span', { text: site }), button({ label: o.unmute(site), kind: 'ghost', symbol: 'close', iconOnly: true, act: () => save({ mutedSites: current.mutedSites.filter(item => item !== site) }) }))))
        : h('p', { class: 'discret', text: o.mutedEmpty }))),
    block(o.generation,
      choice('longueur', o.length, current.short ? 'short' : 'long', [['long', o.long], ['short', o.short]], value => { void save({ short: value === 'short' }) }),
      domains.length ? choice('domaine', o.domain, String(current.domainId ?? ''), [['', o.veilixDomain], ...domains.map((domain): [string, string] => [String(domain.id), domain.name])], value => { void save({ domainId: value ? Number(value) : null }) }) : null),
    block(o.appearance,
      choice('theme', o.theme, current.theme, (['system', 'light', 'dark'] as const).map(value => [value, o.themes[value]]), value => { void save({ theme: value as Settings['theme'] }) }),
      choice('langue', o.lang, current.lang, (['auto', 'fr', 'en'] as const).map(value => [value, o.langs[value]]), value => { void save({ lang: value as Settings['lang'] }) })),
    block(o.shortcuts,
      h('ul', { class: 'pile' }, ...app.commands.map(command => h('li', {}, h('span', { text: t.commands[command.name ?? ''] ?? command.description ?? '' }), command.shortcut ? h('span', { class: 'touches' }, ...command.shortcut.split('+').map(key => h('kbd', { text: key }))) : h('span', { class: 'discret', text: o.shortcutNone })))),
      h('div', { class: 'rangee' }, firefox && !api.openShortcutSettings
        ? h('p', { class: 'discret', text: o.shortcutsManual })
        : button({ label: o.shortcutsEdit, act: () => (firefox ? api.openShortcutSettings?.() : chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })) }))),
    block(o.privacy,
      flag('history', o.history, o.historyHelp),
      toggle('notifications', o.notifications, o.notificationsHelp, app.notified, checked => { void notify(checked) }),
      h('div', { class: 'rangee' }, button({ label: o.clearHistory, disabled: !data.recents.length, act: async () => {
        await ask({ type: 'history:clear' })
        await app.load()
        app.draw('#notifications')
        announce(o.cleared)
      } }))),
    reset(app),
    h('footer', { class: 'liens' }, externalLink(o.policy, `${SITE_URL}/confidentialite`, t.popup.newTab), externalLink(o.source, SOURCE, t.popup.newTab), h('span', { text: o.version(chrome.runtime.getManifest().version) })),
  ]
}
