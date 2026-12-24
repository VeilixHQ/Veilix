import { test as base, expect, type BrowserContext, type Page } from '@playwright/test'

export const API_ORIGIN = 'http://127.0.0.1:8000'

export type Alias = {
  id: number
  alias_email: string
  destination_email: string
  label: string | null
  status: 'active' | 'disabled' | 'pending'
  forwarded_count: number
  blocked_count: number
  undelivered_count?: number
  created_at?: string
  last_forwarded_at?: string | null
  sites?: string[]
}

export const SAMPLE_ALIASES: Alias[] = [
  { id: 1, alias_email: 'x7k2m9pl4q@alias.veilix.fr', destination_email: 'camille@exemple.fr', label: 'Boutique en ligne', status: 'active', forwarded_count: 38, blocked_count: 112, created_at: '2026-11-02T09:00:00Z' },
  { id: 2, alias_email: 'b3n8w5tr2f@alias.veilix.fr', destination_email: 'camille@exemple.fr', label: 'Banque', status: 'active', forwarded_count: 12, blocked_count: 0, created_at: '2026-11-04T09:00:00Z' },
  { id: 3, alias_email: 'm6p1s4yz8b@alias.veilix.fr', destination_email: 'camille@exemple.fr', label: 'Lettre d’information', status: 'disabled', forwarded_count: 61, blocked_count: 0, created_at: '2026-11-06T09:00:00Z' },
  { id: 4, alias_email: 'q9d4h2vc7k@alias.veilix.fr', destination_email: 'travail@exemple.fr', label: 'Travail', status: 'pending', forwarded_count: 0, blocked_count: 0, created_at: '2026-11-08T09:00:00Z' },
]

export type ApiCall = { method: string; path: string; body: unknown }

export const SAMPLE_STATUS = {
  state: 'operational',
  checkedAt: '2026-12-04T09:30:00.000Z',
  services: [
    { name: 'Site web', state: 'operational', availability: 1, days: Array.from({ length: 10 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 25 + i)).toISOString().slice(0, 10), state: 'operational' })) },
    { name: 'Application et relais des e-mails', state: 'operational', availability: 1, days: Array.from({ length: 10 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, 25 + i)).toISOString().slice(0, 10), state: 'operational' })) },
  ],
}

export type Device = { id: number; name: string; created_at: string; last_used_on: string | null }

export type ApiState = {
  devices: Device[]
  aliases: Alias[]
  plan: string
  calls: ApiCall[]
  failures: Map<string, number>
}

function parse(body: string | null): unknown {
  if (!body) return null
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

function respond(state: ApiState, method: string, path: string, body: unknown): unknown {
  if (path.startsWith('/key/me')) {
    return { plan: state.plan, status: 'active', credits: 0, aliases_used: state.aliases.length, alias_quota: state.plan === 'free' ? 5 : 100, destinations_used: 2, destination_limit: 3, created_at: '2026-11-01', badges: [] }
  }
  if (path === '/alias' && method === 'GET') return state.aliases
  if (path === '/alias' && method === 'POST') {
    const id = Math.max(0, ...state.aliases.map(a => a.id)) + 1
    const label = (body as { label?: string | null } | null)?.label ?? null
    const alias: Alias = { id, alias_email: `n${id}v4r7c2k9@alias.veilix.fr`, destination_email: 'camille@exemple.fr', label, status: 'active', forwarded_count: 0, blocked_count: 0, created_at: '2026-12-01T09:00:00Z' }
    state.aliases = [alias, ...state.aliases]
    return alias
  }
  const toggle = path.match(/^\/alias\/(\d+)\/(disable|enable)$/)
  if (toggle) {
    const alias = state.aliases.find(a => a.id === Number(toggle[1]))
    if (alias) alias.status = toggle[2] === 'disable' ? 'disabled' : 'active'
    return alias ?? {}
  }
  const remove = path.match(/^\/alias\/(\d+)$/)
  if (remove && method === 'DELETE') {
    state.aliases = state.aliases.filter(a => a.id !== Number(remove[1]))
    return { ok: true }
  }
  if (path.startsWith('/beta/status')) return { signup_open: true, phase: 'public', spots_left: null }
  if (path.startsWith('/beta/me')) return { phase: 'public', feedback_due_at: null, overdue: false }
  if (path.startsWith('/destinations')) return [{ id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: 3, created_at: null }, { id: 'd2', email: 'travail@exemple.fr', verified: true, is_default: false, aliases: 1, created_at: null }]
  if (path.startsWith('/preferences')) return method === 'GET' ? { leak_alerts: true, weekly_digest: false, receive_suspected_spam: false, digest_sent_at: null } : body
  if (path.startsWith('/billing/status')) return { open: true, subscription_status: null, period_end: null, can_manage: false, publishable_key: 'pk_test_veilix' }
  if (path === '/billing/offres') return { open: true, custom_domains: false, pack: { total: 100, taken: 37, remaining: 63 }, offers: [{ id: 'pro-mensuel', plan: 'pro', interval: 'monthly', amount: 450, currency: 'eur' }, { id: 'pro-annuel', plan: 'pro', interval: 'yearly', amount: 3600, currency: 'eur' }, { id: 'pack', plan: 'pack', interval: 'yearly', amount: 4900, currency: 'eur' }] }
  if (path === '/billing/changement') return { current: null, target: null, scheduled: false, blocked: null, price: 0, credit: 0, due: 0, currency: 'eur', effective_on: null, next_charge_on: null, ends_trial: false, resumes: false, seat: null }
  if (path === '/billing/retractation') return method === 'GET'
    ? { eligible: true, reason: null, offer: 'pro-annuel', subscribed_on: '2027-01-05', last_day: '2027-02-02', refundable: 3600, currency: 'eur' }
    : { status: 'done', submitted_at: '2027-01-20T09:30:00Z', refunded: 3600, currency: 'eur', receipt_sent: true }
  if (path === '/billing/resiliation/demande') return { status: 'received' }
  if (path.startsWith('/billing/resiliation')) return { state: path.endsWith('/apercu') ? 'active' : 'ending', reference: 'sub_1TestVeilix', offer: 'pro-annuel', ends_on: '2028-01-10', payment_pending: false }
  if (path === '/billing/retractation/demande') return { status: 'received', submitted_at: '2027-01-20T09:30:00Z', refunded: 0, currency: 'eur', receipt_sent: true }
  if (path.startsWith('/billing/session/')) return { status: 'complete', access: true, subscription_status: 'trialing' }
  if (path === '/billing/checkout') {
    const demande = (body ?? {}) as { plan?: string; interval?: string }
    return { client_secret: `cs_test_${state.calls.filter(c => c.path === '/billing/checkout').length}_${demande.plan ?? 'pro'}_${demande.interval ?? 'yearly'}_secret_veilix`, publishable_key: 'pk_test_veilix' }
  }
  if (path.startsWith('/domains')) return []
  if (path.startsWith('/pgp')) return { configured: false, enabled: false, fingerprint: null, user_ids: [], expires_at: null }
  if (path === '/extension/devices' && method === 'GET') return { limit: 3, devices: state.devices }
  if (path === '/extension/devices') {
    const device = { id: 90 + state.devices.length, name: (body as { name: string }).name, created_at: '2026-12-23T09:00:00Z', last_used_on: null }
    state.devices = [...state.devices, device]
    return device
  }
  const device = path.match(/^\/extension\/devices\/(\d+)$/)
  if (device) {
    state.devices = state.devices.filter(item => item.id !== Number(device[1]))
    return { ok: true }
  }
  if (path.startsWith('/recovery')) return []
  if (path.startsWith('/tokens')) return []
  return {}
}

export async function installApi(context: BrowserContext, state: ApiState) {
  await context.route(url => url.origin === API_ORIGIN, async route => {
    const request = route.request()
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const path = new URL(request.url()).pathname
    const body = parse(request.postData())
    state.calls.push({ method: request.method(), path, body })
    const pending = state.failures.get(path) ?? 0
    if (pending > 0) {
      state.failures.set(path, pending - 1)
      return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: JSON.stringify({ detail: 'Service momentanément indisponible' }) })
    }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(respond(state, request.method(), path, body)) })
  })
  await context.route('**/api/github-stars', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ stars: 4 }) }))
  await context.route('**/api/status', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: SAMPLE_STATUS }) }))
}

export async function signIn(page: Page) {
  await page.goto('/robots.txt')
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('veilix', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('identity')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const tx = request.result.transaction('identity', 'readwrite')
      tx.objectStore('identity').put({ keyId: 'a3f9c2d1e8b7461c9d0e5f2a7b3c1c2d', createdAt: Date.now() }, 'current')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    }
  }))
}

export const SAMPLE_KEY_ID = 'a3f9c2d1e8b7461c9d0e5f2a7b3c1c2d'

export async function signInShared(page: Page, { idleFor = 0 }: { idleFor?: number } = {}) {
  await signIn(page)
  await page.evaluate(({ keyId, idleFor }) => {
    const now = Date.now()
    window.localStorage.setItem('veilix_device', 'shared')
    window.localStorage.setItem('veilix_activity', String(now - idleFor))
    window.sessionStorage.setItem('veilix_session', '1')
    window.sessionStorage.setItem('veilix_identity', JSON.stringify({ keyId, createdAt: now - idleFor, savedAt: now - idleFor }))
  }, { keyId: SAMPLE_KEY_ID, idleFor })
}

export async function storedKeyIds(page: Page) {
  return page.evaluate(() => new Promise<{ indexedDb: string | null; tab: string | null }>((resolve, reject) => {
    const tab = window.sessionStorage.getItem('veilix_identity')
    const request = indexedDB.open('veilix', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('identity')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const read = request.result.transaction('identity', 'readonly').objectStore('identity').get('current')
      read.onsuccess = () => resolve({ indexedDb: read.result?.keyId ?? null, tab: tab ? JSON.parse(tab).keyId : null })
      read.onerror = () => reject(read.error)
    }
  }))
}

export async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
}

export async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
}

type Fixtures = { api: ApiState; pageErrors: string[] }

export const test = base.extend<Fixtures>({
  api: async ({ context }, provide) => {
    const state: ApiState = { aliases: structuredClone(SAMPLE_ALIASES), plan: 'pro', devices: [], calls: [], failures: new Map() }
    await installApi(context, state)
    await provide(state)
  },
  pageErrors: async ({ page }, provide) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() === 'error' && !/Failed to load resource|Download the React DevTools|Viewport argument key "interactive-widget"|CORS request did not succeed|downloadable font: download failed .* status=2152398850 /.test(message.text())) errors.push(message.text())
    })
    await provide(errors)
  },
})

export { expect }
