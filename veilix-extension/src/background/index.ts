import { forSite } from '../lib/aliases.ts'
import { API_URL, CONNECT_URL, SITE_URL } from '../lib/config.ts'
import { VeilixError, codeOf } from '../lib/errors.ts'
import { resolveLang } from '../lib/lang.ts'
import { BRIDGE_CHECKS, PAGE_CHECKS, PANEL_CHECKS, accepts, askTab, type BridgeRequest, type PageRequest, type PanelRequest, type TabRequest } from '../lib/messages.ts'
import { belongsTo, displaySite, hostOf } from '../lib/sites.ts'
import { TEXTS } from '../lib/texts.ts'
import type { Result, SiteState, Snapshot } from '../lib/types.ts'
import { deviceName } from './device.ts'
import { Service } from './service.ts'
import { Store, type Area } from './store.ts'

const local = chrome.storage.local as typeof chrome.storage.local & { setAccessLevel?: typeof chrome.storage.session.setAccessLevel }
void local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => undefined)

const service = new Service(new Store(chrome.storage.local as Area, chrome.storage.session as Area), {
  ended: () => { void notify('ended') },
  leaked: () => { void notify('leaked') },
  changed: () => { void broadcast() },
})

async function notify(kind: 'ended' | 'leaked'): Promise<void> {
  const settings = await service.settings()
  if (!settings.notifications || !chrome.notifications) return
  const text = TEXTS[resolveLang(settings.lang)].notifications
  chrome.notifications.create(kind, { type: 'basic', iconUrl: chrome.runtime.getURL('icones/128.png'), title: 'Veilix', message: text[kind] })
}

async function broadcast(): Promise<void> {
  const tabs = await chrome.tabs.query({})
  await Promise.all(tabs.map(tab => (tab.id === undefined ? null : askTab(tab.id, { type: 'tab:changed' }))))
}

async function openConnection(): Promise<null> {
  await service.offer()
  await chrome.tabs.create({ url: CONNECT_URL })
  return null
}

function siteOf(sender: chrome.runtime.MessageSender): string {
  const host = hostOf(sender.url)
  if (!host) throw new VeilixError('site')
  return host
}

async function siteState(host: string | null, snapshot: Snapshot | null): Promise<SiteState> {
  const settings = await service.settings()
  const muted = host !== null && settings.mutedSites.some(site => belongsTo(host, site))
  const matches = forSite(snapshot?.aliases ?? [], host)
  return {
    session: await service.sessionState(),
    site: host ? displaySite(host, matches.flatMap(alias => alias.sites)) : null,
    known: snapshot !== null,
    others: snapshot === null || snapshot.aliases.some(alias => alias.status === 'active' && !matches.includes(alias)),
    matches,
    detect: settings.detect && !muted,
    suggest: settings.suggest && !muted,
    iconClick: settings.iconClick,
    insert: settings.insert,
    prefer: settings.prefer,
    theme: settings.theme,
    lang: resolveLang(settings.lang),
  }
}

async function font(name: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(chrome.runtime.getURL(`polices/${name}.woff2`))).arrayBuffer())
  let text = ''
  for (let start = 0; start < bytes.length; start += 8192) text += String.fromCharCode(...bytes.subarray(start, start + 8192))
  return btoa(text)
}

async function fromPage(message: PageRequest, sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (message.type) {
    case 'site:state': return siteState(hostOf(sender.url), await service.known())
    case 'site:refresh': return siteState(hostOf(sender.url), await service.refresh())
    case 'site:search': return service.search(message.query)
    case 'site:create': return service.create(siteOrNull(sender), message.another)
    case 'site:regenerate': return service.regenerate(message.id, siteOrNull(sender))
    case 'site:used': return service.used(message.id, siteOrNull(sender))
    case 'site:undone': await service.undone(message.id); return null
    case 'site:mute': await service.mute(siteOf(sender)); return null
    case 'site:fonts': return { sans: await font('instrument-sans'), mono: await font('plex-mono') }
    case 'open:connect': return openConnection()
    case 'open:settings': await chrome.runtime.openOptionsPage(); return null
  }
}

function siteOrNull(sender: chrome.runtime.MessageSender): string | null {
  return hostOf(sender.url)
}

async function fromPanel(message: PanelRequest): Promise<unknown> {
  switch (message.type) {
    case 'overview': return service.overview(message.host, message.sync, await chrome.permissions.contains({ origins: [`${API_URL.replace(/:\d+$/, '')}/*`] }))
    case 'create': return service.create(message.host, message.another)
    case 'generate': return service.generate(message.site, message.choice)
    case 'regenerate': return service.regenerate(message.id, message.host, message.choice ?? undefined)
    case 'used': return service.used(message.id, message.host)
    case 'alias:active': return service.setActive(message.id, message.active)
    case 'alias:label': return service.setLabel(message.id, message.label)
    case 'alias:sites': return service.setSites(message.id, message.sites)
    case 'alias:remove': await service.remove(message.id); return null
    case 'settings:save': return service.saveSettings(message.changes)
    case 'settings:reset': return service.resetSettings()
    case 'history:clear': await service.clearHistory(); return null
    case 'connect': return openConnection()
    case 'disconnect': return service.disconnect()
  }
}

async function fromBridge(message: BridgeRequest): Promise<unknown> {
  const connected = await service.sessionState() === 'connected'
  switch (message.type) {
    case 'bridge:present': return connected
    case 'bridge:offer': return connected ? { connected } : { connected, hash: await service.offer(), name: await deviceName(resolveLang((await service.settings()).lang)) }
    case 'bridge:connected': await service.confirmConnection(); return null
  }
}

function route(message: unknown, sender: chrome.runtime.MessageSender): Promise<unknown> | null {
  if (sender.id !== chrome.runtime.id || !sender.url) return null
  if (sender.url.startsWith(chrome.runtime.getURL(''))) return accepts<PanelRequest>(PANEL_CHECKS, message) ? fromPanel(message) : null
  if (!sender.tab || sender.frameId !== 0) return null
  const url = new URL(sender.url)
  if (url.origin === SITE_URL && url.pathname.startsWith('/extension') && accepts<BridgeRequest>(BRIDGE_CHECKS, message)) {
    return fromBridge(message)
  }
  return accepts<PageRequest>(PAGE_CHECKS, message) ? fromPage(message, sender) : null
}

chrome.runtime.onMessage.addListener((message: unknown, sender, reply: (result: Result<unknown>) => void) => {
  const work = route(message, sender)
  if (!work) return false
  work.then(value => reply({ ok: true, value }), error => reply({ ok: false, error: codeOf(error) }))
  return true
})

async function openPopup(): Promise<void> {
  const action = chrome.action as { openPopup?: () => Promise<void> }
  await action.openPopup?.().catch(() => undefined)
}

chrome.commands.onCommand.addListener((command, tab) => {
  void runCommand(command, tab?.id)
})

async function runCommand(command: string, tabId: number | undefined): Promise<void> {
  const requests: Record<string, () => Promise<TabRequest | null>> = {
    'nouvel-alias': async () => ({ type: 'tab:panel', view: 'new' }),
    'alias-existants': async () => ({ type: 'tab:panel', view: 'existing' }),
    'copier-alias-recent': async () => {
      const alias = await service.latest()
      return alias && { type: 'tab:copy', address: alias.address }
    },
  }
  const request = await requests[command]?.()
  const done = request && tabId !== undefined ? await askTab<boolean>(tabId, request) : false
  if (!done) await openPopup()
}

chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install') void openConnection()
  else void service.refresh()
})

chrome.permissions.onAdded.addListener(({ permissions }) => {
  if (permissions?.includes('notifications')) void service.saveSettings({ notifications: true })
})

chrome.runtime.onStartup.addListener(() => { void service.refresh() })
