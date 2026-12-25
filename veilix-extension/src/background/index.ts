import { forSite, fullness, needsCheck, waits } from '../lib/aliases.ts'
import { API_URL, CONNECT_URL, SITE_URL } from '../lib/config.ts'
import { VeilixError, codeOf } from '../lib/errors.ts'
import { resolveLang } from '../lib/lang.ts'
import { BRIDGE_CHECKS, PAGE_CHECKS, PANEL_CHECKS, accepts, askTab, type BridgeRequest, type PageRequest, type PanelRequest, type TabRequest } from '../lib/messages.ts'
import { belongsTo, displaySite, hostOf } from '../lib/sites.ts'
import { TEXTS } from '../lib/texts.ts'
import type { Hint, Overview, Result, SiteState, Snapshot } from '../lib/types.ts'
import { deviceName } from './device.ts'
import { Service } from './service.ts'
import { Store, type Area } from './store.ts'

const local = chrome.storage.local as typeof chrome.storage.local & { setAccessLevel?: typeof chrome.storage.session.setAccessLevel }
void local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => undefined)

const BADGE = '#8a5a00'
let hint: Hint | null = null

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

async function follow(kind: string): Promise<void> {
  chrome.notifications.clear(kind)
  if (kind === 'ended') await openConnection()
  else await chrome.tabs.create({ url: chrome.runtime.getURL('options.html#protection') })
}

const followed = (kind: string): void => { void follow(kind) }

async function mark(raw: Snapshot | null): Promise<void> {
  const snapshot = await service.calm(raw)
  const leaks = snapshot?.aliases.filter(needsCheck).length ?? 0
  const pending = snapshot?.aliases.filter(waits).length ?? 0
  const count = leaks + pending
  const { popup } = TEXTS[resolveLang((await service.settings()).lang)]
  await chrome.action.setBadgeBackgroundColor({ color: BADGE })
  await chrome.action.setBadgeText({ text: count ? String(count) : '' })
  await chrome.action.setTitle({ title: count ? `Veilix, ${popup.alerts(leaks, pending)}` : 'Veilix' })
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.snapshot) void mark((changes.snapshot.newValue as Snapshot | undefined) ?? null)
  if (area === 'local' && changes.recognised) void service.known().then(mark)
})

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

async function siteState(host: string | null, raw: Snapshot | null): Promise<SiteState> {
  const snapshot = await service.calm(raw)
  const settings = await service.settings()
  const muted = host !== null && settings.mutedSites.some(site => belongsTo(host, site))
  const matches = forSite(snapshot?.aliases ?? [], host)
  return {
    session: await service.sessionState(),
    site: host ? displaySite(host, matches.flatMap(alias => alias.sites)) : null,
    known: snapshot !== null,
    others: snapshot === null || snapshot.aliases.some(alias => alias.status === 'active' && !matches.includes(alias)),
    full: fullness(snapshot?.account),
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
    case 'site:search': return service.search(message.query, message.all)
    case 'site:create': return service.create(siteOrNull(sender), message.another)
    case 'site:regenerate': return service.renew(message.id, siteOrNull(sender))
    case 'site:used': return service.used(message.id, siteOrNull(sender))
    case 'site:undone': await service.undone(message.id); return null
    case 'site:discard': return service.discard(message.id, siteOrNull(sender))
    case 'site:mute': await service.mute(siteOf(sender)); return null
    case 'site:unmute': await service.unmute(siteOf(sender)); return null
    case 'site:fonts': return { sans: await font('instrument-sans'), mono: await font('plex-mono') }
    case 'open:connect': return openConnection()
    case 'open:settings': await chrome.runtime.openOptionsPage(); return null
    case 'open:aliases': await chrome.tabs.create({ url: chrome.runtime.getURL('options.html#aliases') }); return null
  }
}

function siteOrNull(sender: chrome.runtime.MessageSender): string | null {
  return hostOf(sender.url)
}

async function overview(host: string | null, sync: boolean): Promise<Overview> {
  const told = hint
  hint = null
  const seen = await service.overview(host, sync, await chrome.permissions.contains({ origins: [`${API_URL.replace(/:\d+$/, '')}/*`] }))
  return { ...seen, hint: told, device: await deviceName(resolveLang(seen.settings.lang)) }
}

async function fromPanel(message: PanelRequest): Promise<unknown> {
  switch (message.type) {
    case 'overview': return overview(message.host, message.sync)
    case 'create': return service.create(message.host, message.another)
    case 'generate': return service.generate(message.site, message.choice, message.former)
    case 'swap:end': await service.endSwap(message.id); return null
    case 'swap:start': await service.startSwap(message.id, message.fresh); return null
    case 'alert:judge': await service.judge(message.id, message.known); return null
    case 'regenerate': return service.regenerate(message.id, message.host, message.choice ?? undefined)
    case 'used': return service.used(message.id, message.host)
    case 'alias:active': return service.setActive(message.id, message.active)
    case 'alias:label': return service.setLabel(message.id, message.label)
    case 'alias:sites': return service.setSites(message.id, message.sites)
    case 'alias:remove': await service.remove(message.id); return null
    case 'batch:start': await service.batch(message.gesture, message.ids); return null
    case 'batch:halt': service.halt(); return null
    case 'batch:seen': await service.seen(); return null
    case 'settings:save': return service.saveSettings(message.changes)
    case 'settings:reset': return service.resetSettings()
    case 'history:clear': await service.clearHistory(); return null
    case 'history:restore': await service.restoreHistory(message.recents); return null
    case 'draft:save': await service.saveDraft(message.draft); return null
    case 'jotted:save': await service.saveJotted(message.jotted); return null
    case 'connect': return openConnection()
    case 'connect:cancel': await service.withdraw(); return null
    case 'disconnect': return service.disconnect()
  }
}

async function pinned(): Promise<boolean | null> {
  const action = chrome.action as { getUserSettings?: () => Promise<{ isOnToolbar?: boolean }> }
  const settings = await action.getUserSettings?.().catch(() => null)
  return settings?.isOnToolbar ?? null
}

async function fromBridge(message: BridgeRequest): Promise<unknown> {
  if (message.type === 'bridge:pinned') return pinned()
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

async function openPopup(reason: Hint | null): Promise<void> {
  hint = reason
  const action = chrome.action as { openPopup?: () => Promise<void> }
  await action.openPopup?.().catch(() => undefined)
}

chrome.commands.onCommand.addListener((command, tab) => {
  void runCommand(command, tab?.id)
})

async function runCommand(command: string, tabId: number | undefined): Promise<void> {
  let copied: number | null = null
  const requests: Record<string, () => Promise<TabRequest | null>> = {
    'nouvel-alias': async () => ({ type: 'tab:panel', view: 'new' }),
    'alias-existants': async () => ({ type: 'tab:panel', view: 'existing' }),
    'copier-alias-recent': async () => {
      const alias = await service.latest()
      copied = alias?.id ?? null
      return alias && { type: 'tab:copy', address: alias.address, name: alias.label ?? alias.sites[0] ?? null }
    },
  }
  const request = await requests[command]?.()
  const done = request && tabId !== undefined ? await askTab<boolean>(tabId, request) : false
  if (done && copied !== null) await service.used(copied, null)
  if (!done) await openPopup(!request || await service.sessionState() !== 'connected' ? null : copied === null ? 'noField' : 'notCopied')
}

chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'install') void openConnection()
  else void service.refresh()
})

chrome.permissions.onAdded.addListener(({ permissions }) => {
  if (!permissions?.includes('notifications')) return
  chrome.notifications.onClicked.addListener(followed)
  void service.saveSettings({ notifications: true })
})
chrome.notifications?.onClicked.addListener(followed)

chrome.runtime.onStartup.addListener(() => { void service.refresh() })
