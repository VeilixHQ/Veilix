import assert from 'node:assert/strict'
import { test } from 'node:test'
import { belongsTo, displaySite, hostFromInput, hostOf, normalizeHost } from '../../src/lib/sites.ts'
import { forSite, matchesQuery, sortAliases } from '../../src/lib/aliases.ts'
import type { Alias } from '../../src/lib/types.ts'

export const alias = (id: number, extra: Partial<Alias> = {}): Alias => ({ id, address: `a${id}@alias.veilix.fr`, destination: 'c•@exemple.fr', label: null, status: 'active', forwarded: 0, blocked: 0, leakAt: null, sites: [], createdAt: null, ...extra })

test('un sous-domaine appartient au site, un domaine voisin non', () => {
  assert.equal(belongsTo('compte.exemple.fr', 'exemple.fr'), true)
  assert.equal(belongsTo('exemple.fr', 'exemple.fr'), true)
  assert.equal(belongsTo('faux-exemple.fr', 'exemple.fr'), false)
  assert.equal(belongsTo('exemple.fr.pirate.com', 'exemple.fr'), false)
  assert.equal(belongsTo('exemple.fr', 'compte.exemple.fr'), false)
})

test('deux sites hébergés sous un même suffixe public restent distincts', () => {
  assert.equal(belongsTo('alice.github.io', 'bob.github.io'), false)
  assert.equal(belongsTo('boutique.co.uk', 'banque.co.uk'), false)
})

test('seules les pages web donnent un hôte', () => {
  assert.equal(hostOf('https://WWW.Exemple.fr:8443/chemin?secret=1#x'), 'www.exemple.fr')
  for (const url of ['chrome://extensions', 'file:///tmp/a.html', 'about:blank', 'http://localhost:3000', 'http://192.168.1.4/', 'http://[::1]/', '', null, undefined]) assert.equal(hostOf(url), null)
})

test('la saisie d’un site accepte un domaine ou une adresse complète', () => {
  assert.equal(hostFromInput(' exemple.fr '), 'exemple.fr')
  assert.equal(hostFromInput('https://compte.exemple.fr/inscription'), 'compte.exemple.fr')
  assert.equal(hostFromInput('café.fr'), 'xn--caf-dma.fr')
  for (const text of ['', 'exemple', 'javascript:alert(1)', 'a b.fr', '10.0.0.1']) assert.equal(hostFromInput(text), null)
  assert.equal(normalizeHost('exemple.fr.'), 'exemple.fr')
})

test('le nom affiché est celui du site associé', () => {
  assert.equal(displaySite('compte.exemple.fr', ['autre.fr', 'exemple.fr']), 'exemple.fr')
  assert.equal(displaySite('www.exemple.fr'), 'exemple.fr')
})

test('les alias du site sont classés par état puis du plus récent au plus ancien', () => {
  const list = [alias(1, { sites: ['exemple.fr'], status: 'disabled' }), alias(2, { sites: ['exemple.fr'] }), alias(3, { sites: ['autre.fr'] }), alias(4, { sites: ['exemple.fr'] })]
  assert.deepEqual(forSite(list, 'www.exemple.fr').map(item => item.id), [4, 2, 1])
  assert.deepEqual(forSite(list, null), [])
})

test('la recherche ignore accents et casse et couvre adresse, note et site', () => {
  const item = alias(1, { label: 'Épicerie', sites: ['marche.fr'] })
  for (const query of ['epicerie', 'A1@', 'MARCHE', '  ']) assert.equal(matchesQuery(item, query), true)
  assert.equal(matchesQuery(item, 'banque'), false)
})

test('le tri par utilisation suit l’historique local', () => {
  const list = [alias(1), alias(2), alias(3)]
  assert.deepEqual(sortAliases(list, 'used', [{ id: 1, at: 50, kind: 'used' }, { id: 2, at: 20, kind: 'created' }]).map(item => item.id), [1, 2, 3])
  assert.deepEqual(sortAliases(list, 'recent', []).map(item => item.id), [3, 2, 1])
})
