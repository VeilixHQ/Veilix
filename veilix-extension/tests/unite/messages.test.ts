import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PAGE_CHECKS, PANEL_CHECKS, accepts } from '../../src/lib/messages.ts'
import { DEFAULTS, readSettings } from '../../src/lib/settings.ts'
import { createToken, fingerprint } from '../../src/lib/token.ts'
import { codeFromResponse } from '../../src/lib/errors.ts'
import { parseAccount, parseAlias, parseDomains } from '../../src/lib/api.ts'
import { TEXTS } from '../../src/lib/texts.ts'
import { browserName } from '../../src/background/device.ts'

test('une page ne peut demander que les actions du champ', () => {
  assert.equal(accepts(PAGE_CHECKS, { type: 'site:create', another: false }), true)
  for (const message of [null, 'site:state', {}, { type: 'alias:remove', id: 1 }, { type: 'overview', host: null, sync: true }, { type: 'constructor' }, { type: '__proto__' }, { type: 'site:create' }, { type: 'site:used', id: '1' }, { type: 'site:used', id: -1 }, { type: 'site:search', query: 'a'.repeat(101) }]) assert.equal(accepts(PAGE_CHECKS, message), false, JSON.stringify(message))
})

test('les messages de l’interface sont contrôlés champ par champ', () => {
  assert.equal(accepts(PANEL_CHECKS, { type: 'alias:sites', id: 3, sites: ['exemple.fr'] }), true)
  assert.equal(accepts(PANEL_CHECKS, { type: 'generate', site: '', choice: { label: '', short: true, domainId: null }, former: null }), true)
  assert.equal(accepts(PANEL_CHECKS, { type: 'generate', site: '', choice: { label: '', short: true, domainId: null }, former: 'a' }), false)
  assert.equal(accepts(PANEL_CHECKS, { type: 'draft:save', draft: { site: 'a', label: 'b', short: true, domainId: null, host: null, at: 5, former: 7 } }), true)
  assert.equal(accepts(PANEL_CHECKS, { type: 'draft:save', draft: null }), true)
  assert.equal(accepts(PANEL_CHECKS, { type: 'history:restore', recents: [{ id: 3, at: 5, kind: 'used' }] }), true)
  for (const message of [{ type: 'history:restore', recents: [{ id: 3, at: 5, kind: 'autre' }] }, { type: 'history:restore', recents: null }, { type: 'draft:save', draft: { site: 'a' } }, { type: 'draft:save', draft: { site: 'a'.repeat(254), label: '', short: true, domainId: null, host: null, at: 5 } }, { type: 'generate', site: 'a.fr' }, { type: 'generate', site: 'a.fr', choice: { label: 'a'.repeat(65), short: true, domainId: null } }, { type: 'generate', site: 'a.fr', choice: { label: '', short: true, domainId: '7' } }, { type: 'regenerate', id: 3, host: null }, { type: 'alias:sites', id: 3, sites: [1] }, { type: 'alias:sites', id: 3, sites: Array(11).fill('a.fr') }, { type: 'alias:label', id: 3, label: 'a'.repeat(65) }, { type: 'settings:save', changes: [] }, { type: 'create', host: 4, another: true }]) assert.equal(accepts(PANEL_CHECKS, message), false)
})

test('des réglages abîmés reprennent les valeurs d’origine', () => {
  assert.deepEqual(readSettings(null), DEFAULTS)
  assert.deepEqual(readSettings({ theme: 'rose', sort: 'taille', detect: 'oui', domainId: 1.5, mutedSites: ['a.fr', 'a.fr', 3, 'PAS VALIDE'], inconnu: 1 }), { ...DEFAULTS, mutedSites: ['a.fr'] })
})

test('le jeton porte 256 bits et seule son empreinte est transmise', async () => {
  const token = createToken()
  assert.match(token, /^vlx_[A-Za-z0-9_-]{43}$/)
  assert.notEqual(token, createToken())
  assert.equal(await fingerprint('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})

test('chaque refus du serveur a son message', () => {
  assert.equal(codeFromResponse(403, 'DEVICE_LIMIT', '/alias'), 'device-limit')
  assert.equal(codeFromResponse(403, 'LIMIT_REACHED_PRO', '/alias'), 'quota-pro')
  assert.equal(codeFromResponse(401, 'x', '/alias'), 'expired')
  assert.equal(codeFromResponse(402, null, '/alias'), 'payment')
  assert.equal(codeFromResponse(429, null, '/alias'), 'rate')
  assert.equal(codeFromResponse(503, null, '/alias'), 'server')
  assert.equal(codeFromResponse(404, null, '/alias/4'), 'gone')
})

const raw = { id: 1, alias_email: 'a@alias.veilix.fr', destination_email: 'c•@x.fr', label: null, status: 'active', sites: ['x.fr'] }

test('une réponse inattendue est refusée', () => {
  assert.equal(parseAlias(raw).address, 'a@alias.veilix.fr')
  for (const change of [{ id: '1' }, { alias_email: '<img src=x>' }, { status: 'autre' }, { sites: [1] }, { label: {} }]) assert.throws(() => parseAlias({ ...raw, ...change }), { code: 'invalid' })
  assert.throws(() => parseAlias(null), { code: 'invalid' })
  assert.throws(() => parseAccount({ plan: 'pro' }), { code: 'invalid' })
  assert.deepEqual(parseDomains([{ id: 1, domain: 'a.fr', verified: true }, { id: 2, domain: 'b.fr', verified: false }]), [{ id: 1, name: 'a.fr' }])
})

test('les deux langues couvrent les mêmes textes', () => {
  const keys = (value: object, prefix = ''): string[] => Object.entries(value).flatMap(([key, item]) => (typeof item === 'object' ? keys(item as object, `${prefix}${key}.`) : [`${prefix}${key}`]))
  assert.deepEqual(keys(TEXTS.en).sort(), keys(TEXTS.fr).sort())
  assert.doesNotMatch(JSON.stringify(TEXTS.fr), /'| [:;?!]/)
})

test('le nom d’appareil reste général', () => {
  assert.equal(browserName('Mozilla/5.0 Chrome/140 Safari', ['Chromium', 'Google Chrome']), 'Chrome')
  assert.equal(browserName('Mozilla/5.0 Chrome/140 Safari', ['Chromium', 'Microsoft Edge']), 'Edge')
  assert.equal(browserName('Mozilla/5.0 Chrome/140 Safari', ['Chromium', 'Brave']), 'Brave')
  assert.equal(browserName('Mozilla/5.0 Firefox/145.0', []), 'Firefox')
})
