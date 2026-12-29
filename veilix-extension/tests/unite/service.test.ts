import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { Service } from '../../src/background/service.ts'
import { Store, type Area } from '../../src/background/store.ts'
import { Vault } from '../../src/background/vault.ts'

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
let intercept: (method: string, path: string) => Response | Promise<Response> | Error | 'lost' | null

const row = (id: number, extra: Json = {}): Json => ({ id, alias_email: `a${id}@alias.veilix.fr`, destination_email: 'c•@x.fr', label: null, status: 'active', forwarded_count: 0, blocked_count: 0, leak_detected_at: null, sites: [], created_at: null, ...extra })
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

async function send(url: string, init: RequestInit): Promise<Response> {
  const method = init.method ?? 'GET'
  const path = new URL(url).pathname
  calls.push(`${method} ${path}`)
  const planned = intercept(method, path)
  if (planned instanceof Error) throw planned
  if (planned instanceof Response || planned instanceof Promise) return planned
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

const service = (secret = false) => new Service(new Store(disk, memory), { ended: () => { ended++ }, leaked: () => { leaked++ }, changed: () => undefined }, send, () => now, secret)
const count = (call: string) => calls.filter(item => item === call).length

async function freed(s: Service): Promise<void> {
  for (let tries = 0; tries < 200 && await s.owing(); tries++) await new Promise(resolve => { setTimeout(resolve, 2) })
  assert.equal(await s.owing(), false)
}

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

test('deux adresses copiées en même temps sont toutes les deux conservées', async () => {
  const s = service()
  const first = await s.create('exemple.fr', false)
  const second = await s.create('exemple.fr', true)
  await Promise.all([s.take([first.alias.id]), s.take([second.alias.id])])
  assert.equal(await s.discard(first.alias.id, 'exemple.fr'), false)
  assert.equal(await s.discard(second.alias.id, 'exemple.fr'), false)
  assert.equal(aliases.length, 2)
})

test('une adresse copiée pendant la création d’une autre est conservée', async () => {
  const s = service()
  const first = await s.create('exemple.fr', false)
  const created = s.create('exemple.fr', true)
  while (aliases.length < 2) await new Promise(resolve => { setImmediate(resolve) })
  await Promise.all([s.take([first.alias.id]), created])
  assert.equal(await s.discard(first.alias.id, 'exemple.fr'), false)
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

test('deux demandes de connexion simultanées donnent la même empreinte', async () => {
  delete disk.data.session
  const s = service()
  const [first, second] = await Promise.all([s.offer(), s.offer()])
  assert.equal(first, second)
  assert.equal((disk.data.pending as Json).hash, first)
})

test('une connexion annulée puis confirmée sur la page est refusée et l’appareil libéré', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  await s.withdraw()
  await freed(s)
  assert.equal(await s.sessionState(), 'signed-out')
  assert.equal(count('DELETE /extension/session'), 1)
  calls = []
  await assert.rejects(s.confirmConnection(), { code: 'signed-out' })
  await freed(s)
  assert.equal(await s.sessionState(), 'signed-out')
  assert.equal(count('DELETE /extension/session'), 1)
  assert.equal(count('GET /key/me'), 0)
  assert.equal(disk.data.pending, undefined)
})

test('annuler pendant la vérification l’emporte sur la confirmation', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  intercept = (method, path) => (path === '/key/me' && method === 'GET' ? s.withdraw().then(() => json({ plan: 'pro', aliases_used: 0 })) : null)
  await assert.rejects(s.confirmConnection(), { code: 'signed-out' })
  await freed(s)
  assert.equal(disk.data.session, undefined)
  assert.equal(calls.at(-1), 'DELETE /extension/session')
})

test('une demande de plus de 30 minutes n’est plus confirmée, et l’appareil est libéré', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  now += 31 * 60_000
  await assert.rejects(s.confirmConnection(), { code: 'signed-out' })
  await freed(s)
  assert.equal(disk.data.session, undefined)
  assert.equal(count('DELETE /extension/session'), 1)
})

test('deux confirmations qui se chevauchent ne ferment pas la connexion ouverte', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  let answers = 0
  intercept = (method, path) => (path === '/key/me' && method === 'GET' && answers++ < 2 ? new Promise(resolve => { setTimeout(() => resolve(json({ plan: 'pro', aliases_used: 0 })), answers * 15) }) : null)
  await Promise.all([s.confirmConnection(), s.confirmConnection()])
  assert.equal(await s.sessionState(), 'connected')
  await s.confirmConnection()
  assert.equal(await s.sessionState(), 'connected')
  assert.equal(count('DELETE /extension/session'), 0)
  assert.equal(ended, 0)
})

test('annuler juste après la connexion ne ferme pas la session ouverte', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  const { set } = disk
  let cancelled: Promise<void> | undefined
  disk.set = async items => {
    if ('session' in items) cancelled = s.withdraw()
    await set(items)
  }
  await s.confirmConnection()
  await cancelled
  assert.equal(await s.owing(), false)
  assert.equal(await s.sessionState(), 'connected')
  assert.equal(count('DELETE /extension/session'), 0)
})

test('une libération refusée est gardée puis refaite, jusqu’à ce que le serveur réponde', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  const { token } = disk.data.pending as { token: string }
  intercept = method => (method === 'DELETE' ? json({ detail: 'x' }, 503) : null)
  await s.withdraw()
  await s.settle()
  assert.deepEqual((disk.data.closing as { token: string }[]).map(item => item.token), [token])
  assert.equal(await s.owing(), true)
  await s.offer()
  intercept = method => (method === 'DELETE' ? json({ detail: 'x' }, 429) : null)
  await s.settle()
  assert.deepEqual((disk.data.closing as { token: string }[]).map(item => item.token), [token])
  intercept = () => null
  await service().settle()
  assert.equal(await s.owing(), false)
  calls = []
  await s.settle()
  assert.deepEqual(calls, [])
})

test('deux passages simultanés ne libèrent chaque appareil qu’une fois', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  intercept = method => (method === 'DELETE' ? json({ detail: 'x' }, 503) : null)
  await s.withdraw()
  await s.settle()
  intercept = () => null
  calls = []
  await Promise.all([s.settle(), s.settle(), s.settle()])
  assert.equal(count('DELETE /extension/session'), 1)
  assert.equal(await s.owing(), false)
})

test('un jeton refusé n’est jamais gardé plus de 30 jours', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  intercept = method => (method === 'DELETE' ? json({ detail: 'x' }, 503) : null)
  await s.withdraw()
  now += 29 * 86_400_000
  await s.settle()
  assert.equal(await s.owing(), true)
  now += 2 * 86_400_000
  await s.settle()
  assert.equal(await s.owing(), false)
  assert.equal(disk.data.closing, undefined)
})

test('six demandes annulées pendant une panne sont toutes révoquées ensuite', async () => {
  delete disk.data.session
  const s = service()
  intercept = method => (method === 'DELETE' ? json({ detail: 'x' }, 503) : null)
  for (let turn = 0; turn < 6; turn++) {
    await s.offer()
    await s.withdraw()
  }
  await s.settle()
  intercept = () => null
  calls = []
  await s.settle()
  assert.equal(count('DELETE /extension/session'), 6)
  assert.equal(await s.owing(), false)
})

test('se déconnecter révoque aussi les appareils refusés en attente', async () => {
  const s = service()
  await s.offer()
  intercept = method => (method === 'DELETE' ? json({ detail: 'x' }, 503) : null)
  await s.withdraw()
  await s.settle()
  intercept = () => null
  calls = []
  assert.equal(await s.disconnect(), true)
  await freed(s)
  assert.equal(count('DELETE /extension/session'), 2)
  assert.deepEqual(Object.keys(disk.data), ['ended'])
})

test('un appareil que le serveur ne connaît plus n’est pas libéré sans fin', async () => {
  delete disk.data.session
  const s = service()
  await s.offer()
  intercept = method => (method === 'DELETE' ? json({ detail: 'x' }, 401) : null)
  await s.withdraw()
  await freed(s)
})

test('après une annulation, une nouvelle demande utilise un autre jeton', async () => {
  delete disk.data.session
  const s = service()
  const hash = await s.offer()
  await s.withdraw()
  assert.notEqual(await s.offer(), hash)
  await s.confirmConnection()
  assert.equal(await s.sessionState(), 'connected')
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

test('un serveur qui termine après la première vérification ne donne pas de doublon', async () => {
  intercept = (method, path) => (method === 'POST' && path === '/alias' ? new TypeError('network') : null)
  const s = service()
  await assert.rejects(s.create('exemple.fr', true))
  aliases = [row(60, { sites: ['exemple.fr'] })]
  intercept = () => null
  now += 20_000
  const reply = await s.create('exemple.fr', true)
  assert.equal(reply.alias.id, 60)
  assert.equal(aliases.length, 1)
})

test('la vérification après un doute n’utilise pas une lecture commencée avant la création', async () => {
  const s = service()
  await s.sync()
  let release = (): void => undefined
  const held = new Promise<void>(resolve => { release = resolve })
  let reads = 0
  intercept = (method, path) => {
    if (method === 'GET' && path === '/alias' && reads++ === 0) return held.then(() => json([]))
    if (method === 'POST' && path === '/alias') {
      setTimeout(release, 20)
      return 'lost'
    }
    return null
  }
  const reading = s.sync()
  const reply = await s.create('exemple.fr', true)
  await reading
  assert.equal(reply.alias.id, aliases[0]?.id)
  assert.equal(aliases.length, 1)
})

test('après une reprise réussie, une nouvelle demande crée bien un second alias', async () => {
  intercept = (method, path) => (method === 'POST' && path === '/alias' ? new TypeError('network') : null)
  const s = service()
  await assert.rejects(s.create('exemple.fr', true))
  intercept = () => null
  const first = await s.create('exemple.fr', true)
  const second = await s.create('exemple.fr', true)
  assert.notEqual(second.alias.id, first.alias.id)
  assert.equal(aliases.length, 2)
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

test('une adresse copiée n’est plus supprimée par un remplacement, d’où qu’il vienne', async () => {
  const work = service()
  const first = await work.create('site.fr', true)
  await work.take([first.alias.id])
  const second = await work.regenerate(first.alias.id, 'site.fr')
  assert.equal(second.kept, true)
  await work.take([second.alias.id])
  assert.equal(await work.discard(second.alias.id, 'site.fr'), false)
  assert.deepEqual(aliases.map(item => item.id), [first.alias.id, second.alias.id])
  const third = await work.create('site.fr', true)
  assert.equal((await work.regenerate(third.alias.id, 'site.fr')).kept, false)
})

test('une adresse copiée pendant son remplacement est conservée', async () => {
  const work = service()
  const { alias } = await work.create('site.fr', true)
  let copied = false
  intercept = (method, path) => {
    if (method === 'POST' && path === '/alias' && !copied) {
      copied = true
      void work.take([alias.id])
    }
    return null
  }
  assert.equal((await work.regenerate(alias.id, 'site.fr')).kept, true)
  assert.ok(aliases.some(item => item.id === alias.id))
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

test('une adresse inhabituelle est acceptée et un alias illisible n’empêche pas les autres de s’afficher', async () => {
  aliases = [row(1, { alias_email: 'o\'neil&co=x@exemple.fr' }), row(2, { alias_email: 'pas une adresse' }), row(3)]
  const { aliases: read } = (await service().sync())!
  assert.deepEqual(read.map(alias => alias.id), [1, 3])
  aliases = [row(2, { alias_email: '<b>x</b>@exemple.fr' })]
  await assert.rejects(service().sync(), { code: 'invalid' })
})

test('une fuite apparue navigateur fermé est signalée une seule fois', async () => {
  aliases = [row(1)]
  await service().sync()
  memory = area()
  aliases = [row(1, { leak_detected_at: '2026-12-01T00:00:00' })]
  await service().sync()
  memory = area()
  await service().sync()
  assert.equal(leaked, 1)
})

test('une création incertaine n’est reprise que pour la même demande', async () => {
  intercept = (method, path) => (method === 'POST' && path === '/alias' ? 'lost' : null)
  const s = service()
  let cut = true
  intercept = (method, path) => {
    if (method === 'POST' && path === '/alias') return cut ? 'lost' : null
    return cut && count('POST /alias') ? new TypeError('network') : null
  }
  await assert.rejects(s.create(null, true, { label: 'Banque', short: false, domainId: null }), { code: 'uncertain' })
  cut = false
  const other = await s.create(null, true, { label: 'Journal', short: false, domainId: null })
  assert.equal(other.reused, false)
  assert.equal(count('POST /alias'), 2)
  const same = await s.create(null, true, { label: 'Banque', short: false, domainId: null })
  assert.equal(count('POST /alias'), 2)
  assert.notEqual(same.alias.id, other.alias.id)
})

test('un alias en attente du site est repris au lieu d’en créer un second', async () => {
  aliases = [row(1, { status: 'pending', sites: ['exemple.fr'] })]
  const reply = await service().create('exemple.fr', false)
  assert.equal(reply.alias.id, 1)
  assert.equal(count('POST /alias'), 0)
})

test('en navigation privée, ni historique ni site masqué ne sont écrits sur le disque', async () => {
  aliases = [row(1)]
  const s = service(true)
  await s.sync()
  await s.used(1, 'exemple.fr')
  await s.mute('www.secret.fr')
  assert.doesNotMatch(JSON.stringify(disk.data), /secret\.fr|exemple\.fr/)
  assert.deepEqual(disk.data.recents ?? [], [])
  assert.equal(await s.muted('www.secret.fr'), true)
  await s.unmute('www.secret.fr')
  assert.equal(await s.muted('www.secret.fr'), false)
})

test('la fenêtre normale ne montre rien de ce qui a été commencé en navigation privée', async () => {
  const s = service()
  const draft = { label: 'secret', short: false, domainId: null, site: 'secret.fr', host: 'secret.fr', at: now, former: null }
  await s.saveDraft(draft, true)
  await s.saveJotted({ 'note:1': 'secret' }, true)
  await s.mute('secret.fr', true)
  assert.doesNotMatch(JSON.stringify([disk.data, memory.data.draft, memory.data.jotted]), /secret/)
  const seen = await s.overview(null, false, true)
  assert.deepEqual([seen.draft, seen.jotted], [null, {}])
  assert.equal(await s.muted('secret.fr'), false)
  assert.equal(await s.muted('secret.fr', true), true)
})

test('une fenêtre privée ne montre ni n’efface le brouillon de la fenêtre normale', async () => {
  const s = service()
  const draft = { label: 'travail', short: false, domainId: null, site: '', host: null, at: now, former: null }
  await s.saveDraft(draft)
  await s.saveJotted({ 'note:1': 'travail' })
  const seen = await s.overview(null, false, true, true)
  assert.deepEqual([seen.draft, seen.jotted], [null, {}])
  await s.saveDraft(null, true)
  await s.saveJotted({}, true)
  const kept = await s.overview(null, false, true)
  assert.deepEqual([kept.draft?.label, kept.jotted], ['travail', { 'note:1': 'travail' }])
})

test('associer un site garde ceux ajoutés entre-temps sur un autre appareil', async () => {
  aliases = [row(1, { sites: ['un.fr'] })]
  const s = service()
  await s.sync()
  aliases = [row(1, { sites: ['un.fr', 'deux.fr'] })]
  await s.used(1, 'trois.fr')
  assert.deepEqual(aliases[0]!.sites, ['un.fr', 'deux.fr', 'trois.fr'])
})

test('un alias supprimé ailleurs disparaît de la liste dès qu’on tente de le modifier', async () => {
  aliases = [row(1), row(2)]
  const s = service()
  await s.sync()
  aliases = [row(2)]
  intercept = (method, path) => (method === 'PATCH' && path.startsWith('/alias/1/') ? json({ detail: 'x' }, 404) : null)
  await assert.rejects(s.setActive(1, false), { code: 'gone' })
  assert.deepEqual((await s.refresh())!.aliases.map(alias => alias.id), [2])
})

test('la déconnexion oublie le domaine choisi', async () => {
  disk.data.settings = { domainId: 7 }
  await service().disconnect()
  assert.equal((disk.data.settings as Json).domainId, null)
})

test('avec un coffre à part, le jeton n’est jamais écrit dans le stockage commun', async () => {
  delete disk.data.session
  const vault = area()
  const store = new Store(disk, memory, vault)
  await store.setPending({ token: 'vlx_secret', hash: 'h', createdAt: 1 })
  await store.setSession({ token: 'vlx_secret', connectedAt: 2 })
  assert.doesNotMatch(JSON.stringify([disk.data, memory.data]), /vlx_secret/)
  assert.equal((await store.session())?.token, 'vlx_secret')
  assert.equal((await store.pending())?.token, 'vlx_secret')
  await store.forget(false)
  assert.deepEqual(vault.data, {})
})

test('quand le navigateur refuse le coffre, la connexion passe par le stockage habituel', async () => {
  delete disk.data.session
  const store = new Store(disk, memory, new Vault(disk))
  await store.setSession({ token: 'vlx_secret', connectedAt: 2 })
  assert.equal((await store.session())?.token, 'vlx_secret')
  await store.forget(false)
  assert.equal(await store.session(), null)
  assert.doesNotMatch(JSON.stringify(disk.data), /vlx_secret/)
})
