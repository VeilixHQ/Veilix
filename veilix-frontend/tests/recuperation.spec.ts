import { createHash, randomBytes, verify } from 'node:crypto'
import type { Page } from '@playwright/test'
import { test, expect, signIn, signInShared, storedKeyIds, API_ORIGIN, SAMPLE_KEY_ID } from './fixtures'

const FULL_KEY_ID = 'b7e4c1d9a2f8e3b6c5d4a7f9e2b1c8d3a6f5e4b7c2d9a8f1e6b3c4d5a2f7e8b9'

type StoredPasskey = { lookup_id: string; sealed_secret: string; public_key: string; public_key_alg: number; label?: string }

function fromB64(value: string): Buffer {
  return Buffer.from(value, 'base64url')
}

async function addAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  })
}

async function setIdentity(page: Page, keyId: string | null) {
  await page.evaluate(id => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('veilix', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('identity')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const tx = request.result.transaction('identity', 'readwrite')
      if (id) tx.objectStore('identity').put({ keyId: id, createdAt: Date.now() }, 'current')
      else tx.objectStore('identity').delete('current')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    }
  }), keyId)
}

async function closeReview(page: Page) {
  const review = page.getByRole('dialog', { name: 'Vérifiez ce qui reste rattaché à votre compte' })
  await expect(review).toBeVisible()
  await review.getByRole('button', { name: 'J’ai vérifié' }).click()
  await expect(review).toBeHidden()
}

function verifyAssertion(stored: StoredPasskey, body: Record<string, string>, challenges: Set<string>, origin: string): string | null {
  const clientDataRaw = fromB64(body.client_data_json ?? '')
  const clientData = JSON.parse(clientDataRaw.toString('utf8') || '{}')
  if (clientData.type !== 'webauthn.get') return 'type'
  if (!challenges.delete(clientData.challenge)) return 'challenge'
  if (clientData.origin !== origin) return 'origin'
  const authData = fromB64(body.authenticator_data ?? '')
  if (!authData.subarray(0, 32).equals(createHash('sha256').update(new URL(origin).hostname).digest())) return 'rpId'
  if ((authData[32] & 0x05) !== 0x05) return 'flags'
  const signed = Buffer.concat([authData, createHash('sha256').update(clientDataRaw).digest()])
  const key = { key: fromB64(stored.public_key), format: 'der' as const, type: 'spki' as const }
  const valid = verify(stored.public_key_alg === -8 ? null : 'sha256', signed, key, fromB64(body.signature ?? ''))
  return valid ? null : 'signature'
}

test('renouveler la clé remplace la clé du navigateur et impose un nouveau moyen de récupération', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()

  const confirm = page.getByRole('alertdialog', { name: /^Renouveler votre clé d’accès/ })
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText('vos clés d’API sont révoquées')
  await expect(confirm).toContainText('le catch-all de vos domaines est désactivé')
  await expect(confirm).toContainText('un avis est envoyé à votre adresse de contact et à vos boîtes confirmées')
  await confirm.getByRole('button', { name: 'Renouveler', exact: true }).click()

  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await expect(recovery).toBeVisible()
  const rotation = api.calls.find(call => call.method === 'POST' && call.path === '/key/rotate')
  const newKeyId = (rotation?.body as { key_id: string }).key_id
  expect(newKeyId).toMatch(/^[0-9a-f]{64}$/)
  expect(newKeyId).not.toBe(SAMPLE_KEY_ID)
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: newKeyId, tab: null })

  await expect(recovery.getByRole('button', { name: 'Fermer' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(recovery).toBeVisible()

  await recovery.getByRole('button', { name: 'Afficher ma nouvelle phrase de 12 mots' }).click()
  await expect(recovery.getByRole('listitem')).toHaveCount(12)
  const finish = recovery.getByRole('button', { name: 'Terminer' })
  await expect(finish).toBeDisabled()
  await recovery.getByText('J’ai noté ces 12 mots en lieu sûr.').click()
  await finish.click()
  await expect(recovery).toBeHidden()
  await closeReview(page)

  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(newKeyId)).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('après renouvellement, le fichier de récupération est créé avec la nouvelle clé', async ({ page, api, pageErrors }) => {
  await signIn(page)
  const headers: string[] = []
  page.on('request', request => {
    if (request.url().endsWith('/recovery') && request.method() === 'POST') headers.push(request.headers()['x-veilix-key-id'] ?? '')
  })
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  const download = page.waitForEvent('download')
  await recovery.getByRole('button', { name: 'Télécharger un fichier de récupération' }).click()
  await download
  await expect(recovery).toBeHidden()

  const newKeyId = (api.calls.find(call => call.path === '/key/rotate')?.body as { key_id: string }).key_id
  expect(headers).toEqual([newKeyId])
  expect(pageErrors).toEqual([])
})

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function serveVerify(page: Page, answer: (keyId: string, rotatedTo: string | null) => unknown, rotated: { to: string | null }) {
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/verify', route => {
    const keyId = (JSON.parse(route.request().postData() ?? '{}') as { key_id?: string }).key_id ?? ''
    const body = answer(keyId, rotated.to)
    if (body === 'abort') return route.abort('connectionreset')
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) })
  })
}

test('un refus explicite du renouvellement garde la clé actuelle sans vérification', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/rotate', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 409, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'KEY_TAKEN' }) })
    : route.fallback())
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  await expect(page.getByText('Renouvellement impossible, votre clé actuelle reste valable. Réessayez.')).toBeVisible()
  expect(api.calls.filter(call => call.path === '/key/verify')).toEqual([])
  expect(await storedKeyIds(page)).toEqual({ indexedDb: SAMPLE_KEY_ID, tab: null })
  expect(pageErrors.filter(message => !/409/.test(message))).toEqual([])
})

test('une erreur 502 après un renouvellement validé garde la nouvelle clé', async ({ page, api }) => {
  void api
  await signIn(page)
  const rotated = { to: null as string | null }
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/rotate', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    rotated.to = (JSON.parse(route.request().postData() ?? '{}') as { key_id: string }).key_id
    return route.fulfill({ status: 502, headers: CORS, contentType: 'text/plain', body: 'Bad Gateway' })
  })
  await serveVerify(page, (keyId, to) => ({ exists: keyId === to }), rotated)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })).toBeVisible()
  await expect(page.getByText('Renouvellement impossible, votre clé actuelle reste valable. Réessayez.')).toHaveCount(0)
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: rotated.to, tab: null })
})

test('si l’issue du renouvellement reste inconnue, la nouvelle phrase reste affichée jusqu’à la confirmation', async ({ page, api }) => {
  void api
  await signIn(page)
  const rotated = { to: null as string | null }
  let verifies = 0
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/rotate', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    rotated.to = (JSON.parse(route.request().postData() ?? '{}') as { key_id: string }).key_id
    return route.abort('connectionreset')
  })
  await serveVerify(page, (keyId, to) => {
    if (keyId !== to) return { exists: false }
    verifies += 1
    return verifies <= 2 ? 'abort' : { exists: true, plan: 'pro', status: 'active' }
  }, rotated)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const checking = page.getByRole('dialog', { name: 'Renouvellement en cours de vérification' })
  await expect(checking).toBeVisible()
  await expect(checking.getByRole('listitem')).toHaveCount(12)
  await expect(page.getByText('Renouvellement impossible, votre clé actuelle reste valable. Réessayez.')).toHaveCount(0)
  await checking.getByRole('button', { name: 'Vérifier maintenant' }).click()
  await expect(page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })).toBeVisible()
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: rotated.to, tab: null })
})

test('sur un appareil partagé, l’inactivité ne fait pas perdre la nouvelle clé pendant le choix du moyen de récupération', async ({ page, api }) => {
  await page.clock.install()
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await expect(recovery).toBeVisible()
  const newKeyId = (api.calls.find(call => call.path === '/key/rotate')?.body as { key_id: string }).key_id
  await page.clock.runFor(20 * 60 * 1000)
  await expect(recovery).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toHaveCount(0)
  expect((await storedKeyIds(page)).tab).toBe(newKeyId)
  await recovery.getByRole('button', { name: 'Télécharger un fichier de récupération' }).click()
  const shared = page.getByRole('dialog', { name: /appareil partagé/ })
  await expect(shared).toBeVisible()
  const download = page.waitForEvent('download')
  await shared.getByRole('button', { name: 'Télécharger le fichier' }).click()
  await download
  await expect(recovery).toBeHidden()
  expect((await storedKeyIds(page)).tab).toBe(newKeyId)
})

test('sur un appareil partagé, la phrase se masque après 15 minutes sans geste et la session finit par se fermer', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await expect(recovery).toContainText('sans aucun geste pendant une heure, la session se ferme')
  await recovery.getByRole('button', { name: 'Afficher ma nouvelle phrase de 12 mots' }).click()
  await expect(recovery.getByRole('listitem')).toHaveCount(12)
  await page.clock.runFor(16 * 60 * 1000)
  const reveal = recovery.getByRole('button', { name: 'Cliquez pour afficher les 12 mots' })
  await expect(reveal).toBeVisible()
  await expect(recovery.getByRole('listitem')).toHaveCount(0)
  await reveal.click()
  await expect(recovery.getByRole('listitem')).toHaveCount(12)
  await page.clock.runFor(50 * 60 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toHaveCount(0)
  await page.clock.runFor(12 * 60 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.locator('.seed__word')).toHaveCount(0)
  expect((await storedKeyIds(page)).tab).toBeNull()
})

test('après un renouvellement, les boîtes et la clé PGP rattachées se vérifient et se retirent', async ({ page, api, pageErrors }) => {
  void api
  let mailboxes = [
    { id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: 2, created_at: null },
    { id: 'd2', email: 'inconnue@exemple.fr', verified: true, is_default: false, aliases: 0, created_at: null },
  ]
  let pgp = { configured: true, enabled: true, protect_headers: true, fingerprint: 'abcd1234abcd1234', user_ids: ['Inconnu <inconnu@exemple.fr>'], expires_at: null as string | null }
  await page.route(url => url.origin === API_ORIGIN && /^\/(destinations|pgp)/.test(url.pathname), route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const path = new URL(request.url()).pathname
    if (request.method() === 'DELETE' && path === '/destinations/d2') mailboxes = mailboxes.filter(item => item.id !== 'd2')
    if (request.method() === 'DELETE' && path === '/pgp') pgp = { ...pgp, configured: false, fingerprint: null as unknown as string, user_ids: [] }
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(path === '/pgp' ? pgp : mailboxes) })
  })
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await recovery.getByRole('button', { name: 'Afficher ma nouvelle phrase de 12 mots' }).click()
  await recovery.getByText('J’ai noté ces 12 mots en lieu sûr.').click()
  await recovery.getByRole('button', { name: 'Terminer' }).click()

  const review = page.getByRole('dialog', { name: 'Vérifiez ce qui reste rattaché à votre compte' })
  const used = review.getByRole('listitem').filter({ hasText: 'camille@exemple.fr' })
  await expect(used).toContainText(/Utilisée par 2 alias/)
  await expect(used.getByRole('link', { name: 'Voir mes alias' })).toHaveAttribute('href', '/dashboard')
  await expect(used.getByRole('button', { name: 'Retirer' })).toHaveCount(0)
  await review.getByRole('listitem').filter({ hasText: 'inconnue@exemple.fr' }).getByRole('button', { name: 'Retirer' }).click()
  await page.getByRole('alertdialog', { name: /^Retirer cette boîte de réception/ }).getByRole('button', { name: 'Retirer la boîte' }).click()
  await expect(review.getByText('inconnue@exemple.fr')).toHaveCount(0)
  await expect(review).toContainText('Inconnu <inconnu@exemple.fr>')
  await review.getByRole('button', { name: 'Retirer la clé' }).click()
  await page.getByRole('alertdialog', { name: /^Retirer la clé PGP/ }).getByRole('button', { name: 'Retirer la clé' }).click()
  await expect(review.getByText('Aucune clé PGP.')).toBeVisible()
  await closeReview(page)
  expect(pageErrors).toEqual([])
})

test('après un renouvellement, une panne de chargement propose de réessayer', async ({ page, api }) => {
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await recovery.getByRole('button', { name: 'Afficher ma nouvelle phrase de 12 mots' }).click()
  await recovery.getByText('J’ai noté ces 12 mots en lieu sûr.').click()
  api.failures.set('/destinations', 1)
  await recovery.getByRole('button', { name: 'Terminer' }).click()
  const review = page.getByRole('dialog', { name: 'Vérifiez ce qui reste rattaché à votre compte' })
  await expect(review.getByRole('alert')).toContainText('Impossible de charger')
  await review.getByRole('button', { name: 'Réessayer' }).click()
  await expect(review.getByText('camille@exemple.fr')).toBeVisible()
})

test('un échec du renouvellement garde la clé actuelle', async ({ page, api, pageErrors }) => {
  await signIn(page)
  api.failures.set('/key/rotate', 1)
  await serveVerify(page, keyId => ({ exists: keyId === SAMPLE_KEY_ID }), { to: null })
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  await expect(page.getByText('Renouvellement impossible, votre clé actuelle reste valable. Réessayez.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })).toHaveCount(0)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: SAMPLE_KEY_ID, tab: null })
  expect(pageErrors).toEqual([])
})

async function leavingIsGuarded(page: Page) {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
}

test('quitter la page pendant le renouvellement demande confirmation, jusqu’au nouveau moyen de récupération', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/rotate', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    await held
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify({ recovery_methods_removed: 1, api_tokens_revoked: 0 }) })
  })
  await page.goto('/settings?onglet=securite')
  expect(await leavingIsGuarded(page)).toBe(false)
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  await expect.poll(() => leavingIsGuarded(page)).toBe(true)
  release()

  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await expect(recovery).toBeVisible()
  expect(await leavingIsGuarded(page)).toBe(true)
  await recovery.getByRole('button', { name: 'Afficher ma nouvelle phrase de 12 mots' }).click()
  await recovery.getByText('J’ai noté ces 12 mots en lieu sûr.').click()
  await recovery.getByRole('button', { name: 'Terminer' }).click()
  await expect(recovery).toBeHidden()
  await closeReview(page)
  expect(await leavingIsGuarded(page)).toBe(false)
  expect(pageErrors).toEqual([])
})

test('un renouvellement accepté par le serveur mais dont la réponse se perd garde la nouvelle clé', async ({ page, api }) => {
  await signIn(page)
  let rotatedTo: string | null = null
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/rotate', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    rotatedTo = (JSON.parse(route.request().postData() ?? '{}') as { key_id: string }).key_id
    return route.abort('connectionreset')
  })
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/verify', route => {
    const keyId = (JSON.parse(route.request().postData() ?? '{}') as { key_id?: string }).key_id
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify(keyId && keyId === rotatedTo ? { exists: true, plan: 'pro', status: 'active' } : { exists: keyId === SAMPLE_KEY_ID && rotatedTo === null }) })
  })
  void api
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })).toBeVisible()
  expect(rotatedTo).toMatch(/^[0-9a-f]{64}$/)
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: rotatedTo, tab: null })
})

test('une coupure pendant un renouvellement refusé garde la clé actuelle', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await serveVerify(page, keyId => ({ exists: keyId === SAMPLE_KEY_ID }), { to: null })
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/rotate', route => route.request().method() === 'POST' ? route.abort('connectionreset') : route.fallback())
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  await expect(page.getByText('Renouvellement impossible, votre clé actuelle reste valable. Réessayez.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })).toHaveCount(0)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: SAMPLE_KEY_ID, tab: null })
  expect(await leavingIsGuarded(page)).toBe(false)
  expect(pageErrors.filter(message => !/ERR_CONNECTION_RESET|Failed to fetch/.test(message))).toEqual([])
})

test('le renouvellement de clé est traduit en anglais', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renew my key' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Renew your access key?' })).toBeVisible()
  await expect(page.getByRole('alertdialog', { name: 'Renew your access key?' })).toContainText('a notice is sent to your contact address and your confirmed inboxes')
  await page.getByRole('button', { name: 'Renew', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Create a new recovery method' })).toBeVisible()
  expect(pageErrors).toEqual([])
})

async function passkeyRoundTrip(page: Page, pageErrors: string[], baseURL: string | undefined) {
  await addAuthenticator(page)
  await signIn(page)
  await setIdentity(page, FULL_KEY_ID)
  const origin = new URL(baseURL ?? 'http://localhost').origin
  let stored: StoredPasskey | null = null
  const challenges = new Set<string>()
  const refusals: string[] = []
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await page.route(`${API_ORIGIN}/**`, async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    if (path === '/recovery' && request.method() === 'POST') {
      stored = request.postDataJSON()
      return json(201, { id: 1, kind: 'passkey', label: 'Veilix', created_at: '2026-12-01T09:00:00', last_used_at: null, needs_renewal: false })
    }
    if (path === '/recovery/challenge') {
      const challenge = randomBytes(32).toString('base64url')
      challenges.add(challenge)
      return json(200, { challenge, expires_in: 120 })
    }
    if (path === '/recovery/unlock') {
      const body = request.postDataJSON()
      const refusal = stored ? verifyAssertion(stored, body, challenges, origin) : 'unknown'
      if (refusal || !stored || body.lookup_id !== stored.lookup_id) {
        refusals.push(refusal ?? 'lookup')
        return json(401, { detail: 'PASSKEY_SIGNATURE' })
      }
      return json(200, { kind: 'passkey', sealed_secret: stored.sealed_secret })
    }
    if (path === '/key/verify') return json(200, { exists: true, plan: 'pro', status: 'active' })
    return route.fallback()
  })

  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Ajouter une passkey' }).click()
  await expect(page.getByText('Passkey ajoutée')).toBeVisible()
  const saved = stored as StoredPasskey | null
  expect(saved?.public_key).toMatch(/^[A-Za-z0-9_-]{40,}$/)
  expect([-7, -8, -257]).toContain(saved?.public_key_alg)

  await setIdentity(page, null)
  await page.goto('/access?mode=restore')
  await page.getByRole('button', { name: 'Avec ma passkey' }).click()
  await expect(page).toHaveURL(/\/dashboard/)
  expect(refusals).toEqual([])
  expect(challenges.size).toBe(0)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: FULL_KEY_ID, tab: null })
  expect(pageErrors).toEqual([])
}

test('une passkey enregistrée envoie sa clé publique, puis déverrouille avec une assertion signée sur un challenge du serveur', async ({ page, api, pageErrors, baseURL }) => {
  void api
  await passkeyRoundTrip(page, pageErrors, baseURL)
})

test('sans getPublicKey, la clé publique est lue dans les données d’attestation et la passkey fonctionne', async ({ page, api, pageErrors, baseURL }) => {
  void api
  await page.addInitScript(() => {
    Object.defineProperty(AuthenticatorAttestationResponse.prototype, 'getPublicKey', { value: () => null, configurable: true })
    Object.defineProperty(AuthenticatorAttestationResponse.prototype, 'getPublicKeyAlgorithm', { value: () => null, configurable: true })
  })
  await passkeyRoundTrip(page, pageErrors, baseURL)
})

test('une passkey refusée par le serveur affiche un message clair sans connecter', async ({ page, api, pageErrors }) => {
  void api
  await addAuthenticator(page)
  await signIn(page)
  await setIdentity(page, FULL_KEY_ID)
  await page.route(`${API_ORIGIN}/recovery`, route => route.request().method() === 'POST'
    ? route.fulfill({
      status: 201,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ id: 1, kind: 'passkey', label: 'Veilix', created_at: '2026-12-01T09:00:00', last_used_at: null, needs_renewal: false }),
    })
    : route.fallback())
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Ajouter une passkey' }).click()
  await expect(page.getByText('Passkey ajoutée')).toBeVisible()
  await page.route(`${API_ORIGIN}/recovery/unlock`, route => route.fulfill({
    status: 401,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ detail: 'PASSKEY_ORIGIN' }),
  }))
  await page.route(`${API_ORIGIN}/recovery/challenge`, route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ challenge: randomBytes(32).toString('base64url'), expires_in: 120 }),
  }))
  await setIdentity(page, null)
  await page.goto('/access?mode=restore')
  await page.getByRole('button', { name: 'Avec ma passkey' }).click()
  await expect(page.getByText('Veilix n’a pas pu vérifier cette passkey. Réessayez, ou utilisez votre fichier de récupération ou votre phrase de 12 mots.')).toBeVisible()
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  expect(pageErrors).toEqual([])
})

test('une ancienne passkey expirée affiche comment retrouver l’accès sans connecter', async ({ page, api, pageErrors }) => {
  void api
  await addAuthenticator(page)
  await signIn(page)
  await setIdentity(page, FULL_KEY_ID)
  await page.route(`${API_ORIGIN}/recovery`, route => route.request().method() === 'POST'
    ? route.fulfill({
      status: 201,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ id: 1, kind: 'passkey', label: 'Veilix', created_at: '2026-12-01T09:00:00', last_used_at: null, needs_renewal: false }),
    })
    : route.fallback())
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Ajouter une passkey' }).click()
  await expect(page.getByText('Passkey ajoutée')).toBeVisible()
  await page.route(`${API_ORIGIN}/recovery/unlock`, route => route.fulfill({
    status: 410,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ detail: 'PASSKEY_RENEWAL_EXPIRED' }),
  }))
  await page.route(`${API_ORIGIN}/recovery/challenge`, route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ challenge: randomBytes(32).toString('base64url'), expires_in: 120 }),
  }))
  await setIdentity(page, null)
  await page.goto('/access?mode=restore')
  await page.getByRole('button', { name: 'Avec ma passkey' }).click()
  await expect(page.getByText('Cette passkey a expiré : elle date d’avant la vérification par le serveur et n’ouvre plus votre compte. Utilisez votre fichier de récupération ou votre phrase de 12 mots, puis ajoutez une nouvelle passkey.')).toBeVisible()
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  expect(pageErrors).toEqual([])
})

test('une ancienne passkey sans clé publique est signalée à renouveler', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.route(`${API_ORIGIN}/recovery`, route => route.request().method() === 'GET'
    ? route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify([{ id: 7, kind: 'passkey', label: 'Ancienne', created_at: '2026-11-01T09:00:00', last_used_at: null, needs_renewal: true, renewal_deadline: '2027-01-31T23:00:00' }]),
    })
    : route.fallback())
  await page.goto('/settings?onglet=securite')
  await expect(page.getByText(/^À renouveler avant le 1er février 2027\u00a0: passkey ajoutée avant la vérification par le serveur/)).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('à l’inscription, un fichier téléchargé puis une passkey créée restent valables tous les deux', async ({ page, api, pageErrors }) => {
  await addAuthenticator(page)
  await page.route(`${API_ORIGIN}/billing/checkout`, route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ url: '/dashboard' }),
  }))
  await page.goto('/access?mode=new')
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  await page.getByRole('button', { name: /Autres options/ }).click()
  await page.getByRole('button', { name: /Fichier de récupération/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le fichier' }).click()
  const file = JSON.parse(await (await download).createReadStream().then(async stream => {
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks).toString('utf8')
  }))
  await page.getByRole('button', { name: 'Retour' }).click()
  await page.getByRole('button', { name: /^Passkey/ }).click()
  await expect(page.getByText('Le fichier de récupération déjà téléchargé reste valable : il sera enregistré avec la passkey.')).toBeVisible()
  await page.getByRole('button', { name: 'Créer la passkey' }).click()
  await expect.poll(() => api.calls.some(call => call.path === '/key/register')).toBe(true)

  const body = api.calls.find(call => call.path === '/key/register')?.body as { recovery: { kind: string }; additional_recovery?: { kind: string; lookup_id: string } }
  expect(body.recovery.kind).toBe('passkey')
  expect(body.additional_recovery?.kind).toBe('file')
  expect(body.additional_recovery?.lookup_id).toBe(file.id)
  expect(pageErrors).toEqual([])
})

async function servePasskeys(page: Page, unlockStatus = 200, unlockDetail = 'RECOVERY_UNKNOWN') {
  const state: { stored: StoredPasskey | null; challenges: number } = { stored: null, challenges: 0 }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await page.route(`${API_ORIGIN}/**`, async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const json = (status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    if (path === '/recovery' && request.method() === 'POST') {
      state.stored = request.postDataJSON()
      return json(201, { id: 1, kind: 'passkey', label: 'Veilix', created_at: '2026-12-01T09:00:00', last_used_at: null, needs_renewal: false })
    }
    if (path === '/recovery/challenge') {
      state.challenges += 1
      return json(200, { challenge: randomBytes(32).toString('base64url'), expires_in: 300 })
    }
    if (path === '/recovery/unlock') return unlockStatus === 200 ? json(200, { kind: 'passkey', sealed_secret: state.stored?.sealed_secret }) : json(unlockStatus, { detail: unlockDetail })
    if (path === '/key/verify') return json(200, { exists: true, plan: 'pro', status: 'active' })
    return route.fallback()
  })
  return state
}

test('si la seconde demande de passkey est refusée, un bouton permet de la finaliser', async ({ page, api, pageErrors }) => {
  void api
  await page.addInitScript(() => {
    const originalResults = PublicKeyCredential.prototype.getClientExtensionResults
    PublicKeyCredential.prototype.getClientExtensionResults = function () {
      const results = originalResults.call(this) as AuthenticationExtensionsClientOutputs & { prf?: unknown }
      return this.response instanceof AuthenticatorAttestationResponse ? { ...results, prf: { enabled: true } } : results
    }
    const originalGet = navigator.credentials.get.bind(navigator.credentials)
    const seen: unknown[] = []
    Object.assign(window, { passkeyRequests: seen })
    let refused = false
    navigator.credentials.get = async options => {
      seen.push((options?.publicKey?.allowCredentials ?? []).length)
      if (!refused) {
        refused = true
        throw new DOMException('refusé', 'NotAllowedError')
      }
      return originalGet(options)
    }
  })
  await addAuthenticator(page)
  await signIn(page)
  await setIdentity(page, FULL_KEY_ID)
  const state = await servePasskeys(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Ajouter une passkey' }).click()
  await expect(page.getByText(/Appuyez sur «\u00a0Finaliser la passkey\u00a0»/)).toBeVisible()
  expect(state.stored).toBeNull()
  await page.getByRole('button', { name: 'Finaliser la passkey' }).click()
  await expect(page.getByText('Passkey ajoutée')).toBeVisible()
  expect(state.stored?.sealed_secret).toMatch(/^vrk1:/)
  expect(await page.evaluate(() => (window as unknown as { passkeyRequests: number[] }).passkeyRequests)).toEqual([1, 1])
  await expect(page.getByRole('button', { name: 'Ajouter une passkey' })).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('un navigateur qui annonce ne pas gérer PRF ne propose pas de passkey', async ({ page, api, pageErrors }) => {
  void api
  await page.addInitScript(() => {
    Object.defineProperty(PublicKeyCredential, 'getClientCapabilities', { value: async () => ({ 'extension:prf': false }), configurable: true })
    const create = navigator.credentials.create.bind(navigator.credentials)
    Object.assign(window, { passkeyCreations: 0 })
    navigator.credentials.create = async options => {
      Object.assign(window, { passkeyCreations: (window as unknown as { passkeyCreations: number }).passkeyCreations + 1 })
      return create(options)
    }
  })
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await expect(page.getByRole('button', { name: 'Ajouter une passkey' })).toBeDisabled()
  await page.goto('/access?mode=restore')
  await expect(page.getByRole('button', { name: 'Avec mon fichier de récupération' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Avec ma passkey' })).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { passkeyCreations: number }).passkeyCreations)).toBe(0)
  expect(pageErrors).toEqual([])
})

test('la restauration prépare le challenge dès l’affichage et signale une passkey inconnue au gestionnaire', async ({ page, api, pageErrors }) => {
  void api
  await page.addInitScript(() => {
    const signals: { rpId: string; credentialId: string }[] = []
    Object.assign(window, { passkeySignals: signals })
    Object.defineProperty(PublicKeyCredential, 'signalUnknownCredential', { value: async (options: { rpId: string; credentialId: string }) => { signals.push(options) }, configurable: true })
  })
  await addAuthenticator(page)
  await signIn(page)
  await setIdentity(page, FULL_KEY_ID)
  const state = await servePasskeys(page, 404)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Ajouter une passkey' }).click()
  await expect(page.getByText('Passkey ajoutée')).toBeVisible()
  expect(state.stored?.label).toMatch(/^Veilix · \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
  await setIdentity(page, null)
  await page.goto('/access?mode=restore')
  await expect.poll(() => state.challenges).toBe(1)
  await page.getByRole('button', { name: 'Avec ma passkey' }).click()
  await expect(page.getByText('Aucun compte Veilix associé à ce moyen de récupération, ou il a été révoqué.')).toBeVisible()
  const signals = await page.evaluate(() => (window as unknown as { passkeySignals: { rpId: string; credentialId: string }[] }).passkeySignals)
  expect(signals.map(signal => signal.credentialId)).toEqual([state.stored?.lookup_id])
  await expect.poll(() => state.challenges).toBe(2)
  expect(pageErrors.filter(message => !/404/.test(message))).toEqual([])
})

for (const cas of [
  { nom: 'le navigateur ne transmet pas le secret PRF', sansPrf: true, statut: 200, message: 'Ce navigateur ne transmet pas le secret de chiffrement de la passkey' },
  { nom: 'une erreur 404 ne vient pas du compte', sansPrf: false, statut: 404, message: 'Serveur inaccessible' },
]) {
  test(`une passkey valable n’est pas signalée comme inconnue quand ${cas.nom}`, async ({ page, api }) => {
    void api
    await page.addInitScript(() => {
      const signals: unknown[] = []
      Object.assign(window, { passkeySignals: signals })
      Object.defineProperty(PublicKeyCredential, 'signalUnknownCredential', { value: async (options: unknown) => { signals.push(options) }, configurable: true })
    })
    await addAuthenticator(page)
    await signIn(page)
    await setIdentity(page, FULL_KEY_ID)
    await servePasskeys(page, cas.statut, 'Not Found')
    await page.goto('/settings?onglet=securite')
    await page.getByRole('button', { name: 'Ajouter une passkey' }).click()
    await expect(page.getByText('Passkey ajoutée')).toBeVisible()
    await setIdentity(page, null)
    if (cas.sansPrf) await page.addInitScript(() => { PublicKeyCredential.prototype.getClientExtensionResults = () => ({}) })
    await page.goto('/access?mode=restore')
    await page.getByRole('button', { name: 'Avec ma passkey' }).click()
    await expect(page.getByText(cas.message)).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { passkeySignals: unknown[] }).passkeySignals)).toEqual([])
  })
}
