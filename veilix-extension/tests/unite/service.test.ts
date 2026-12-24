import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Service } from '../../src/background/service.ts'
import { Store, type Area } from '../../src/background/store.ts'

type Json = Record<string, unknown>

function area(): Area & { data: Json } {
  const data: Json = {}
  return {
    data,
    get: async key => (key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: async items => { Object.assign(data, structuredClone(items)) },
    remove: async keys => { for (const key of [keys].flat()) delete data[key] },
  }
}

let disk: ReturnType<typeof area>
let memory: ReturnType<typeof area>
let aliases: Json[]
let calls: string[]
let sent: Json[]
let now: number
let ended: number
let leaked: number
let intercept: (method: string, path: string) => Response | Error | 'lost' | null

const row = (id: number, extra: Json = {}): Json => ({ id, alias_email: `a${id}@alias.veilix.fr`, destination_email: 'c•@x.fr', label: null, status: 'active', forwarded_count: 0, blocked_count: 0, leak_detected_at: null, sites: [], created_at: null, ...extra })
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

async function send(url: string, init: RequestInit): Promise<Response> {
  const method = init.method ?? 'GET'
  const path = new URL(url).pathname
  calls.push(`${method} ${path}`)
  const planned = intercept(method, path)
  if (planned instanceof Error) throw planned
  if (planned instanceof Response) return planned
  await new Promise(resolve => { setTimeout(resolve, 1) })
  const body = init.body ? JSON.parse(String(init.body)) as Json : {}
  if (method === 'POST') sent.push(body)
  let reply: unknown = {}
  const id = Number(/^\/alias\/(\d+)/.exec(path)?.[1])
  if (path === '/key/me') reply = { plan: 'pro', aliases_used: aliases.filter(item => item.status !== 'disabled').length, alias_quota: 100 }
  else if (path === '/domains') reply = []
  else if (path === '/alias' && method === 'GET') reply = aliases
  else if (path === '/alias') {
    const created = row(100 + aliases.length, { sites: body.site ? [body.site] : [] })
    aliases = [...aliases, created]
    reply = created
  } else if (method === 'DELETE') aliases = aliases.filter(item => item.id !== id)
  else if (method === 'PUT') {
    aliases = aliases.map(item => (item.id === id ? { ...item, sites: body.sites } : item))
    reply = aliases.find(item => item.id === id)
  } else if (method === 'PATCH' && /\/(enable|disable)$/.test(path)) {
    aliases = aliases.map(item => (item.id === id ? { ...item, status: path.endsWith('/enable') ? 'active' : 'disabled' } : item))
    reply = aliases.find(item => item.id === id)
  }
  if (planned === 'lost') throw new TypeError('network')
  return json(reply)
}

const service = () => new Service(new Store(disk, memory), { ended: () => { ended++ }, leaked: () => { leaked++ }, changed: () => undefined }, send, () => now)
const count = (call: string) => calls.filter(item => item === call).length

beforeEach(() => {
  disk = area()
  memory = area()
  disk.data.session = { token: 'vlx_test', connectedAt: 0 }
  aliases = []
  calls = []
  sent = []
  now = 1_000_000
  ended = 0
  leaked = 0
  intercept = () => null
})

test('un double clic ne crée qu’un alias', async () => {
  const s = service()
  const [a, b, c] = await Promise.all([s.create('exemple.fr', false), s.create('exemple.fr', false), s.create('exemple.fr', true)])
  assert.equal(count('POST /alias'), 1)
  assert.equal(a.alias.id, b.alias.id)
  assert.equal(a.alias.id, c.alias.id)
})

test('le nombre d’alias suit chaque création, désactivation et suppression', async () => {
  aliases = [row(1), row(2, { status: 'disabled' })]
  const s = service()
  await s.sync()
  const used = async () => (await s.known())?.account?.used
  assert.equal(await used(), 1)
  const { alias } = await s.create('exemple.fr', true)
  assert.equal(await used(), 2)
  await s.setActive(alias.id, false)
  assert.equal(await used(), 1)
  await s.setActive(alias.id, true)
  assert.equal(await used(), 2)
  await s.remove(alias.id)
  assert.equal(await used(), 1)
  await s.remove(2)
  assert.equal(await used(), 1)
})

test('un alias actif du site est repris au lieu d’en créer un', async () => {
  aliases = [row(1, { sites: ['exemple.fr'] })]
  const reply = await service().create('www.exemple.fr', false)
  assert.deepEqual([reply.alias.id, reply.reused, reply.regenerable], [1, true, false])
  assert.equal(count('POST /alias'), 0)
})

test('un alias désactivé ne bloque pas une création', async () => {
  aliases = [row(1, { sites: ['exemple.fr'], status: 'disabled' })]
  assert.equal((await service().create('exemple.fr', false)).reused, false)
})

test('réponse perdue\u00a0: l’alias déjà créé est retrouvé, sans doublon', async () => {
  intercept = (method, path) => (method === 'POST' && path === '/alias' ? 'lost' : null)
  const reply = await service().create('exemple.fr', false)
  assert.equal(reply.alias.sites[0], 'exemple.fr')
  assert.equal(aliases.length, 1)
  assert.equal(count('POST /alias'), 1)
})

test('réponse perdue puis réseau coupé\u00a0: la reprise vérifie avant de créer, même après un redémarrage', async () => {
  let cut = false
  intercept = (method, path) => {
    if (cut) return new TypeError('network')
    if (method === 'POST' && path === '/alias') {
      queueMicrotask(() => { cut = true })
      return 'lost'
    }
    return null
  }
  await assert.rejects(service().create('exemple.fr', true), { code: 'uncertain' })
  await assert.rejects(service().create('exemple.fr', true), { code: 'uncertain' })
  intercept = () => null
  const reply = await service().create('exemple.fr', true)
  assert.equal(aliases.length, 1)
  assert.equal(reply.alias.id, aliases[0]?.id)
  assert.equal(count('POST /alias'), 1)
})

test('un refus du serveur n’est pas rejoué', async () => {
  intercept = (method, path) => (method === 'POST' && path === '/alias' ? json({ detail: 'LIMIT_REACHED_PRO' }, 403) : null)
  await assert.rejects(service().create('exemple.fr', false), { code: 'quota-pro' })
  assert.equal(count('POST /alias'), 1)
})

test('changer d’adresse crée puis supprime seulement un alias neuf et jamais servi', async () => {
  const s = service()
  const first = await s.create('exemple.fr', false)
  const second = await s.regenerate(first.alias.id, 'exemple.fr')
  assert.deepEqual(aliases.map(item => item.id), [second.alias.id])
  assert.equal(second.kept, false)
  aliases = [...aliases, row(7, { sites: ['exemple.fr'] })]
  await assert.rejects(s.regenerate(7, 'exemple.fr'), { code: 'late' })
  now += 31 * 60_000
  await assert.rejects(s.regenerate(second.alias.id, 'exemple.fr'), { code: 'late' })
  assert.equal(aliases.length, 2)
})

test('un alias qui a déjà transmis un message n’est jamais supprimé par un changement d’adresse', async () => {
  const s = service()
  const first = await s.create('exemple.fr', false)
  aliases = aliases.map(item => ({ ...item, forwarded_count: 1 }))
  assert.equal((await s.regenerate(first.alias.id, 'exemple.fr')).kept, true)
  assert.equal(aliases.length, 2)
})

test('trop de demandes en peu de temps ne passe pas pour la limite du jour', async () => {
  const s = service()
  intercept = () => new Response('{}', { status: 429, headers: { 'Retry-After': '40' } })
  await assert.rejects(s.create('exemple.fr', false), { code: 'busy' })
  intercept = () => new Response('{}', { status: 429, headers: { 'Retry-After': '50000' } })
  await assert.rejects(s.create('exemple.fr', false), { code: 'rate' })
})

test('utiliser un alias l’associe au site, revenir en arrière retire ce lien seulement', async () => {
  aliases = [row(1, { sites: ['autre.fr'] })]
  const s = service()
  assert.deepEqual((await s.used(1, 'exemple.fr')).sites, ['autre.fr', 'exemple.fr'])
  await s.undone(1)
  assert.deepEqual(aliases[0]?.sites, ['autre.fr'])
  await s.used(1, 'autre.fr')
  await s.undone(1)
  assert.deepEqual(aliases[0]?.sites, ['autre.fr'])
})

test('une session refusée efface le jeton et les données locales', async () => {
  aliases = [row(1)]
  const s = service()
  await s.sync()
  await s.used(1, null)
  intercept = () => json({ detail: 'x' }, 401)
  await assert.rejects(s.setActive(1, false), { code: 'expired' })
  assert.equal(await s.sessionState(), 'expired')
  assert.deepEqual(Object.keys(disk.data), ['ended'])
  assert.deepEqual(memory.data, {})
  assert.equal(ended, 1)
})

test('se déconnecter hors ligne efface quand même le jeton', async () => {
  intercept = () => new TypeError('network')
  const s = service()
  assert.equal(await s.disconnect(), false)
  assert.equal(await s.sessionState(), 'signed-out')
  assert.equal(disk.data.session, undefined)
})

test('la connexion n’est retenue qu’après une vraie réponse de l’API', async () => {
  delete disk.data.session
  const s = service()
  const hash = await s.offer()
  assert.equal(await s.offer(), hash)
  intercept = () => json({ detail: 'x' }, 401)
  await assert.rejects(s.confirmConnection(), { code: 'expired' })
  assert.equal(await s.sessionState(), 'pending')
  intercept = () => null
  await s.confirmConnection()
  assert.equal(await s.sessionState(), 'connected')
  assert.equal(disk.data.pending, undefined)
})

test('une demande de connexion oubliée expire', async () => {
  delete disk.data.session
  const s = service()
  const hash = await s.offer()
  now += 31 * 60_000
  assert.equal(await s.sessionState(), 'signed-out')
  assert.notEqual(await s.offer(), hash)
})

test('l’historique ne garde qu’un numéro, une date et une nature, et s’efface', async () => {
  aliases = [row(1)]
  const s = service()
  await s.used(1, 'exemple.fr')
  assert.deepEqual(disk.data.recents, [{ id: 1, at: now, kind: 'used' }])
  assert.doesNotMatch(JSON.stringify(disk.data), /exemple\.fr|alias\.veilix/)
  await s.saveSettings({ history: false })
  await s.used(1, 'exemple.fr')
  assert.deepEqual(disk.data.recents, [])
})

test('une fuite n’est signalée qu’à son apparition', async () => {
  aliases = [row(1)]
  const s = service()
  await s.sync()
  aliases = [row(1, { leak_detected_at: '2026-12-01T00:00:00' })]
  await s.sync()
  await s.sync()
  assert.equal(leaked, 1)
})

test('hors ligne, les alias déjà connus restent consultables', async () => {
  aliases = [row(1, { sites: ['exemple.fr'] })]
  const s = service()
  await s.sync()
  now += 10 * 60_000
  intercept = () => new TypeError('network')
  assert.equal((await s.refresh())?.aliases.length, 1)
  assert.equal((await s.overview('exemple.fr', true, true)).problem, 'unreachable')
})

test('un alias retrouvé après un doute n’est jamais supprimable, ni un alias créé bien plus tard', async () => {
  let cut = false
  intercept = (method, path) => {
    if (method === 'POST' && path === '/alias') cut = true
    return cut ? new TypeError('network') : null
  }
  const s = service()
  await assert.rejects(s.create(null, true), { code: 'uncertain' })
  aliases = [row(50, { created_at: new Date(now + 10 * 60_000).toISOString().replace('Z', '') })]
  intercept = () => null
  const reply = await s.create(null, true)
  assert.notEqual(reply.alias.id, 50)
  intercept = (method, path) => (method === 'POST' && path === '/alias' ? 'lost' : null)
  const found = await s.create(null, true)
  assert.equal(found.regenerable, false)
  await assert.rejects(s.regenerate(found.alias.id, null), { code: 'late' })
})

test('changer d’adresse garde un alias déjà utilisé sur un autre site', async () => {
  const s = service()
  const first = await s.create('exemple.fr', false)
  await s.used(first.alias.id, 'autre.fr')
  await s.regenerate(first.alias.id, 'exemple.fr')
  assert.equal(aliases.some(item => item.id === first.alias.id), true)
})

test('annuler pendant l’association retire quand même le site', async () => {
  aliases = [row(1)]
  const s = service()
  await Promise.all([s.used(1, 'exemple.fr'), s.undone(1)])
  assert.deepEqual(aliases[0]?.sites, [])
})

test('une synchronisation en cours ne réécrit rien après la déconnexion', async () => {
  aliases = [row(1)]
  const s = service()
  const running = assert.rejects(s.sync())
  await s.disconnect()
  await running
  assert.equal(memory.data.snapshot, undefined)
})

test('générer transmet les choix, et refuse un site illisible sans rien créer', async () => {
  const s = service()
  await assert.rejects(s.generate('pas un site', { label: '', short: false, domainId: null }), { code: 'site' })
  const { alias } = await s.generate('', { label: ' Papier ', short: true, domainId: 7 })
  assert.deepEqual(alias.sites, [])
  assert.deepEqual(sent, [{ label: 'Papier', short: true, domain_id: 7 }])
})

test('l’historique effacé se rétablit sans doublon', async () => {
  aliases = [row(1), row(2)]
  const s = service()
  await s.used(1, null)
  await s.used(2, null)
  const { recents } = await s.overview(null, false, true)
  await s.clearHistory()
  await s.used(2, null)
  await s.restoreHistory(recents)
  assert.deepEqual((await s.overview(null, false, true)).recents.map(item => item.id), [2, 1])
  await s.saveSettings({ history: false })
  await s.restoreHistory(recents)
  assert.deepEqual((await s.overview(null, false, true)).recents, [])
})

test('un domaine personnalisé disparu rend la main à l’adresse standard, et le dit une fois', async () => {
  const work = service()
  await work.saveSettings({ domainId: 9 })
  intercept = (_, path) => path === '/domains' ? new Response('{}', { status: 500 }) : null
  await work.sync()
  assert.equal((await work.settings()).domainId, 9)
  intercept = () => null
  await work.sync()
  assert.equal((await work.settings()).domainId, null)
  assert.equal((await work.overview(null, false, true)).domainLost, true)
  await work.saveSettings({ domainId: null })
  assert.equal((await work.overview(null, false, true)).domainLost, false)
})

test('un domaine refusé à la création est écarté, la reprise réussit', async () => {
  const work = service()
  await work.sync()
  await work.saveSettings({ domainId: 9 })
  intercept = (method, path) => method === 'POST' && path === '/alias' ? json({ detail: 'DOMAIN_NOT_VERIFIED' }, 403) : null
  await assert.rejects(work.create('site.fr', true))
  assert.equal((await work.settings()).domainId, null)
  intercept = () => null
  await work.create('site.fr', true)
  assert.equal(sent.at(-1)?.domain_id, undefined)
})

test('un remplacement reste à terminer jusqu’à la désactivation de l’ancien alias', async () => {
  aliases = [row(1, { sites: ['site.fr'] })]
  const work = service()
  await work.sync()
  const { alias } = await work.generate('site.fr', { label: '', short: false, domainId: null }, 1)
  const left = async () => (await work.overview(null, false, true)).swaps
  assert.deepEqual(await left(), [{ former: 1, fresh: alias.id }])
  await work.setActive(1, false)
  assert.deepEqual(await left(), [])
  await work.setActive(1, true)
  assert.equal((await left()).length, 1)
  await work.endSwap(1)
  assert.deepEqual(await left(), [])
})

test('seul un alias tout juste créé et jamais servi peut être supprimé depuis une page', async () => {
  aliases = [row(1, { sites: ['site.fr'] })]
  const work = service()
  await work.sync()
  assert.equal(await work.discard(1, 'site.fr'), false)
  const { alias } = await work.create('site.fr', true)
  assert.equal(await work.discard(alias.id, 'site.fr'), true)
  assert.deepEqual(aliases.map(item => item.id), [1])
  const other = await work.create('site.fr', true)
  aliases = aliases.map(item => item.id === other.alias.id ? { ...item, forwarded_count: 1 } : item)
  assert.equal(await work.discard(other.alias.id, 'site.fr'), false)
  assert.equal(aliases.length, 2)
})

test('un traitement groupé rend compte de son avancement et garde ce qui est fait en cas d’erreur', async () => {
  aliases = [row(1), row(2), row(3)]
  const s = service()
  await s.sync()
  intercept = (_method, path) => path.includes('/alias/2/') ? new TypeError('network') : null
  await s.batch('off', [1, 2, 3])
  const { batch, snapshot } = await s.overview(null, false, true)
  assert.deepEqual(batch, { gesture: 'off', ids: [1, 2, 3], done: [1], running: false, error: 'unreachable' })
  assert.equal(snapshot?.aliases.find(alias => alias.id === 1)?.status, 'disabled')
  await s.seen()
  assert.equal((await s.overview(null, false, true)).batch, null)
})
