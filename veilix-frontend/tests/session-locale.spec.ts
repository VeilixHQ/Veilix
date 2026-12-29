import type { Page } from '@playwright/test'
import { test, expect, settle, signIn, signInShared, storedKeyIds, API_ORIGIN, SAMPLE_ALIASES, SAMPLE_KEY_ID } from './fixtures'

const IDLE_LIMIT_MS = 15 * 60 * 1000
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const OTHER_KEY_ID = 'b'.repeat(32)
const SAVED_FILE = [{ id: 1, kind: 'file', label: null, created_at: '2026-11-10T09:00:00Z', last_used_at: null }]
const SHARED_SWITCH = 'Appareil partagé ou public'

async function serve(page: Page, path: string, body: unknown, status = 200) {
  await page.route(url => url.origin === API_ORIGIN && url.pathname === path, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }))
}

async function askLogout(page: Page) {
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
}

async function breakIndexedDb(page: Page, failures: number) {
  await page.evaluate(count => {
    let left = count
    const original = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<typeof original>) {
      if (left > 0) {
        left -= 1
        throw new DOMException('panne simulée', 'InvalidStateError')
      }
      return original.apply(this, args)
    } as typeof original
  }, failures)
}

async function muteIndexedDb(page: Page) {
  await page.evaluate(() => {
    IDBDatabase.prototype.transaction = function () {
      return { objectStore: () => ({ get: () => ({}), put: () => ({}), delete: () => ({}) }) } as unknown as IDBTransaction
    }
  })
}

async function switchAccount(page: Page, announced = true) {
  await page.evaluate(async ({ keyId, announced }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('veilix')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('identity', 'readwrite')
      tx.objectStore('identity').put({ keyId, createdAt: Date.now() }, 'current')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    if (!announced) return
    const channel = new BroadcastChannel('veilix-identity')
    channel.postMessage({ keyId, tab: 'autre-onglet' })
    channel.close()
  }, { keyId: OTHER_KEY_ID, announced })
}

async function serveRecovery(page: Page, methods: unknown[], delay: number) {
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/recovery', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await new Promise(resolve => setTimeout(resolve, delay))
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(methods) })
  })
}

async function openMethods(page: Page) {
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  const more = page.getByRole('button', { name: /Autres options/ })
  if (await more.isVisible()) await more.click()
}

async function showPhrase(page: Page, shared: boolean) {
  await page.goto('/access?mode=new')
  await settle(page)
  if (shared) await page.getByRole('switch', { name: SHARED_SWITCH }).check({ force: true })
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await openMethods(page)
  await page.getByRole('button', { name: /Phrase de 12 mots/ }).click()
  await page.locator('.seed__reveal').click()
  const words = await page.locator('.seed__text').allTextContents()
  expect(words).toHaveLength(12)
  return words
}

async function registerWithFile(page: Page) {
  await page.goto('/access?mode=new')
  await settle(page)
  await page.locator('#accept-cgu').check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await openMethods(page)
  await page.getByRole('button', { name: /Fichier de récupération/ }).click()
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Télécharger le fichier$/ }).click()])
  await page.getByRole('checkbox', { name: /J’ai rangé ce fichier en lieu sûr/ }).check()
  await page.getByRole('button', { name: 'Continuer' }).click()
}

test('l’inscription avec un code bêta propose l’appareil partagé et n’écrit pas la clé sur le disque', async ({ page, api }) => {
  void api
  await serve(page, '/key/check-code', { valid: true, phase: 'private', needs_contact: false })
  await page.goto('/access?mode=code')
  await settle(page)
  const shared = page.getByRole('switch', { name: SHARED_SWITCH })
  await expect(shared).not.toBeChecked()
  await shared.check({ force: true })
  await page.getByLabel('Code personnel').fill('VEILIX-PRIV-AAAAA-BBBBB')
  await page.locator('#accept-terms').check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await openMethods(page)
  await page.getByRole('button', { name: /Phrase de 12 mots/ }).click()
  await page.locator('.seed__reveal').click()
  const words = await page.locator('.seed__text').allTextContents()
  await page.getByRole('button', { name: /noté/ }).click()
  for (const input of await page.getByLabel(/^Mot n°/).all()) {
    const label = await input.evaluate(el => (el as HTMLInputElement).labels?.[0]?.textContent ?? '')
    await input.fill(words[Number(label.match(/\d+/)?.[0]) - 1])
  }
  await page.locator('.access-actions').getByRole('button').last().click()
  await expect(page).toHaveURL(/\/dashboard/)
  const stored = await storedKeyIds(page)
  expect(stored.indexedDb).toBeNull()
  expect(stored.tab).toMatch(/^[0-9a-f]{32,}$/)
})

test('sur un appareil déclaré partagé, la phrase de /access se masque après 15 minutes sans geste', async ({ page, api }) => {
  void api
  await page.clock.install()
  const words = await showPhrase(page, true)
  await page.clock.runFor(IDLE_LIMIT_MS - 60 * 1000)
  await expect(page.locator('.seed__reveal')).toHaveCount(0)
  await page.clock.runFor(2 * 60 * 1000)
  await expect(page.locator('.seed__reveal')).toBeVisible()
  expect(await page.locator('.seed__text').allTextContents()).toEqual(Array(12).fill('••••••'))
  await page.locator('.seed__reveal').click()
  expect(await page.locator('.seed__text').allTextContents()).toEqual(words)
})

test('sur un appareil déclaré partagé, les mots de contrôle disparaissent aussi et « Retour » ne rouvre pas la phrase', async ({ page, api }) => {
  void api
  await page.clock.install()
  await showPhrase(page, true)
  await page.getByRole('button', { name: /noté/ }).click()
  await page.getByLabel(/^Mot n°/).first().fill('secret')
  await page.clock.runFor(IDLE_LIMIT_MS + 60 * 1000)
  await expect(page.getByLabel(/^Mot n°/)).toHaveCount(0)
  await expect(page.locator('.seed__reveal')).toBeVisible()
  await page.locator('.seed__reveal').click()
  await page.getByRole('button', { name: /noté/ }).click()
  await expect(page.getByLabel(/^Mot n°/).first()).toHaveValue('')
})

test('sur un appareil déclaré partagé, les mots saisis pour restaurer sont vidés après 15 minutes', async ({ page, api }) => {
  void api
  await page.clock.install()
  await page.goto('/access?mode=restore')
  await settle(page)
  await page.getByRole('switch', { name: SHARED_SWITCH }).check({ force: true })
  await page.locator('#restore-word-0').fill('abandon')
  await page.locator('#restore-word-11').fill('about')
  await page.clock.runFor(IDLE_LIMIT_MS + 60 * 1000)
  await expect(page.locator('#restore-word-0')).toHaveValue('')
  await expect(page.locator('#restore-word-11')).toHaveValue('')
  await page.locator('#restore-word-0').click()
  await page.keyboard.type('zebra', { delay: 40 })
  await expect(page.locator('#restore-word-0')).toHaveValue('zebra')
  await page.clock.runFor(IDLE_LIMIT_MS + 60 * 1000)
  await expect(page.locator('#restore-word-0')).toHaveValue('')
})

test('sur un appareil personnel, la phrase et les mots saisis restent en place', async ({ page, api }) => {
  void api
  await page.clock.install()
  await page.goto('/access?mode=restore')
  await settle(page)
  await page.locator('#restore-word-0').fill('abandon')
  await page.clock.runFor(IDLE_LIMIT_MS + 60 * 1000)
  await expect(page.locator('#restore-word-0')).toHaveValue('abandon')
})

test.describe('presse-papiers', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())

  async function copyKey(page: Page) {
    await page.goto('/settings?onglet=securite')
    await page.getByRole('button', { name: 'Afficher ma clé' }).click()
    await page.getByRole('button', { name: 'Copier la clé' }).click()
    await expect.poll(() => clipboard(page)).toBe(SAMPLE_KEY_ID)
  }

  for (const keys of ['Control+C', 'Control+X']) {
    test(`${keys} sans sélection n’annule pas l’effacement de la clé copiée`, async ({ page, api }) => {
      void api
      await page.clock.install()
      await signIn(page)
      await copyKey(page)
      await page.keyboard.press(keys)
      expect(await clipboard(page)).toBe(SAMPLE_KEY_ID)
      await page.clock.runFor(61 * 1000)
      await expect.poll(() => clipboard(page)).toBe('')
    })
  }

  test('Control+X sur un texte non modifiable n’annule pas l’effacement de la clé copiée', async ({ page, api }) => {
    void api
    await page.clock.install()
    await signIn(page)
    await copyKey(page)
    await page.locator('dialog h2').selectText()
    await page.keyboard.press('Control+X')
    expect(await clipboard(page)).toBe(SAMPLE_KEY_ID)
    await page.clock.runFor(61 * 1000)
    await expect.poll(() => clipboard(page)).toBe('')
  })

  test('Control+C sans sélection, puis une déconnexion, vide le presse-papiers', async ({ page, api }) => {
    void api
    await signIn(page)
    await copyKey(page)
    await page.keyboard.press('Control+C')
    await page.getByRole('button', { name: 'Fermer' }).click()
    await askLogout(page)
    await page.getByRole('button', { name: /me déconnecter/ }).click()
    await expect(page).toHaveURL(/\/$/)
    expect(await clipboard(page)).toBe('')
  })

  test('un texte choisi puis copié après la clé n’est pas effacé', async ({ page, api }) => {
    void api
    await page.clock.install()
    await signIn(page)
    await copyKey(page)
    await page.locator('dialog h2').selectText()
    await page.keyboard.press('Control+C')
    await expect.poll(() => clipboard(page)).toContain('Votre clé d’accès')
    await page.clock.runFor(61 * 1000)
    expect(await clipboard(page)).toContain('Votre clé d’accès')
  })

  test('un texte copié depuis un champ après la clé n’est pas effacé', async ({ page, api }) => {
    api.plan = 'pack'
    await serve(page, '/api-tokens', [])
    await page.clock.install()
    await signIn(page)
    await copyKey(page)
    await page.getByRole('button', { name: 'Fermer' }).click()
    const field = page.getByRole('textbox', { name: 'Nom de la clé' })
    await field.fill('Mon script')
    await field.selectText()
    await page.keyboard.press('Control+X')
    await expect.poll(() => clipboard(page)).toBe('Mon script')
    await page.clock.runFor(61 * 1000)
    expect(await clipboard(page)).toBe('Mon script')
  })
})

const LOAD_FAILED = 'Impossible de charger ces informations. Vérifiez votre connexion et réessayez.'

test('des préférences non chargées affichent une erreur, sans interrupteur, puis se rechargent', async ({ page, api }) => {
  api.failures.set('/preferences', 50)
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const panel = page.getByRole('region', { name: 'Notifications' })
  await expect(panel.getByText(LOAD_FAILED)).toBeVisible()
  await expect(panel.getByRole('switch')).toHaveCount(0)
  api.failures.set('/preferences', 0)
  await panel.getByRole('button', { name: 'Réessayer' }).click()
  await expect(panel.getByRole('switch')).toHaveCount(3)
  await expect(panel.getByText(LOAD_FAILED)).toHaveCount(0)
})

test('changer une préférence n’envoie que cette préférence', async ({ page, api }) => {
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const digest = page.getByRole('switch', { name: /chaque semaine/ })
  await digest.check({ force: true })
  await expect.poll(() => api.calls.find(call => call.method === 'PATCH' && call.path === '/preferences')?.body).toEqual({ weekly_digest: true })
  await expect(digest).toBeChecked()
})

test('des boîtes de réception non chargées ne s’affichent pas comme absentes', async ({ page, api }) => {
  api.failures.set('/destinations', 50)
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const panel = page.getByRole('region', { name: 'Boîtes de réception' })
  await expect(panel.getByText(LOAD_FAILED)).toBeVisible()
  await expect(panel.getByText('Aucune boîte', { exact: false })).toHaveCount(0)
  await expect(panel.getByRole('textbox')).toHaveCount(0)
  api.failures.set('/destinations', 0)
  await panel.getByRole('button', { name: 'Réessayer' }).click()
  await expect(panel.getByText('camille@exemple.fr')).toBeVisible()
})

test('des domaines et une clé PGP non chargés ne s’affichent pas comme absents', async ({ page, api }) => {
  api.plan = 'pack'
  await serve(page, '/key/me', { plan: 'pack', status: 'active', credits: 0, aliases_used: 4, alias_quota: 100, destinations_used: 2, destination_limit: 3, created_at: '2026-11-01', badges: [], custom_domains_available: true })
  api.failures.set('/domains', 50)
  api.failures.set('/pgp', 50)
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  await expect(page.getByText(LOAD_FAILED)).toHaveCount(2)
  await expect(page.getByText('Aucun domaine pour le moment.')).toHaveCount(0)
  await expect(page.locator('textarea')).toHaveCount(0)
  api.failures.set('/domains', 0)
  api.failures.set('/pgp', 0)
  await page.getByRole('button', { name: 'Réessayer' }).first().click()
  await page.getByRole('button', { name: 'Réessayer' }).first().click()
  await expect(page.getByText('Aucun domaine pour le moment.')).toBeVisible()
  await expect(page.locator('textarea')).toBeVisible()
  await expect(page.getByText(LOAD_FAILED)).toHaveCount(0)
})

test('sur un appareil partagé, l’export des données demande confirmation avant tout appel', async ({ page, api }) => {
  await signInShared(page)
  await page.goto('/settings?onglet=donnees')
  const exportCalls = () => api.calls.filter(call => call.path === '/account/export').length
  await page.getByRole('button', { name: 'Télécharger mes données (JSON)' }).click()
  const dialog = page.getByRole('dialog', { name: /Télécharger vos données sur cet appareil partagé/ })
  await expect(dialog).toContainText('adresses réelles')
  expect(exportCalls()).toBe(0)
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog).toHaveCount(0)
  expect(exportCalls()).toBe(0)
  await page.getByRole('button', { name: 'Télécharger mes données (JSON)' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Télécharger mes données' }).click()])
  expect(download.suggestedFilename()).toMatch(/^veilix-export-/)
  expect(exportCalls()).toBe(1)
})

test('sur un appareil personnel, l’export part sans confirmation', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/settings?onglet=donnees')
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Télécharger mes données (JSON)' }).click()])
})

test('se déconnecter répond tout de suite, même si l’API ne répond pas', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/recovery', () => {})
  await askLogout(page)
  await page.getByRole('button', { name: 'Se déconnecter maintenant' }).click({ timeout: 2000 })
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('une vérification sans réponse le dit après trois secondes, sans annoncer un motif faux', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/recovery', () => {})
  await askLogout(page)
  await expect(page.getByRole('heading', { name: 'Impossible de vérifier vos moyens de récupération' })).toBeVisible({ timeout: 5000 })
  await expect(page.getByText('Aucune passkey ni aucun fichier')).toHaveCount(0)
  expect((await storedKeyIds(page)).indexedDb).toBe(SAMPLE_KEY_ID)
})

test('une erreur de l’API à la déconnexion n’annonce pas l’absence de moyen de récupération', async ({ page, api }) => {
  api.failures.set('/recovery', 1)
  await signIn(page)
  await page.goto('/dashboard')
  await askLogout(page)
  await expect(page.getByRole('heading', { name: 'Impossible de vérifier vos moyens de récupération' })).toBeVisible()
  await expect(page.getByText('Aucune passkey ni aucun fichier')).toHaveCount(0)
})

test('avec un moyen de récupération enregistré, la déconnexion se fait sans autre clic', async ({ page, api }) => {
  void api
  await serve(page, '/recovery', [{ id: 1, kind: 'file', label: null, created_at: '2026-11-10T09:00:00Z', last_used_at: null }])
  await signIn(page)
  await page.goto('/dashboard')
  await askLogout(page)
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('« Annuler » pendant la vérification annule la déconnexion', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  let answer = () => {}
  const held = new Promise<void>(resolve => { answer = resolve })
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/recovery', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await held
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify([{ id: 1, kind: 'file', label: null, created_at: '2026-11-10T09:00:00Z', last_used_at: null }]) })
  })
  await askLogout(page)
  await page.getByRole('button', { name: 'Annuler' }).click()
  const response = page.waitForResponse(res => res.url().endsWith('/recovery') && res.request().method() === 'GET')
  answer()
  await response
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(/\/dashboard/)
  expect((await storedKeyIds(page)).indexedDb).toBe(SAMPLE_KEY_ID)
})

test('une erreur passagère d’IndexedDB n’empêche pas la déconnexion d’effacer la clé', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await askLogout(page)
  const leave = page.getByRole('button', { name: /me déconnecter/ })
  await expect(leave).toBeVisible()
  await breakIndexedDb(page, 1)
  await leave.click()
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('si la clé ne peut pas être effacée, la déconnexion le dit et propose de réessayer', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await askLogout(page)
  const leave = page.getByRole('button', { name: /me déconnecter/ })
  await expect(leave).toBeVisible()
  await breakIndexedDb(page, 2)
  await leave.click()
  await expect(page.getByRole('heading', { name: 'La clé est encore dans ce navigateur' })).toBeVisible()
  await expect(page).toHaveURL(/\/dashboard/)
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil partagé, une panne d’IndexedDB ne retient pas la déconnexion', async ({ page, api }) => {
  void api
  await signInShared(page)
  await page.goto('/dashboard')
  await askLogout(page)
  const leave = page.getByRole('button', { name: /me déconnecter/ })
  await expect(leave).toBeVisible()
  await breakIndexedDb(page, 2)
  await leave.click()
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

for (const path of ['/dashboard', '/settings?onglet=securite']) {
  test(`une panne d’IndexedDB n’empêche pas ${path} de se fermer à l’expiration`, async ({ page, api }) => {
    void api
    await page.clock.install()
    await signInShared(page)
    await page.goto(path)
    if (path === '/dashboard') await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    else {
      await page.getByRole('button', { name: 'Afficher ma clé' }).click()
      await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()
    }
    await breakIndexedDb(page, 100000)
    await page.clock.runFor(IDLE_LIMIT_MS + 31 * 1000)
    await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
    const content = await page.content()
    expect(content).not.toContain(SAMPLE_KEY_ID)
    expect(content).not.toContain(SAMPLE_ALIASES[0].alias_email)
  })
}

async function loseRegisterResponse(page: Page, api: { calls: { method: string; path: string }[] }) {
  await serve(page, '/key/register', { detail: 'panne' }, 500)
  await serve(page, '/key/verify', { exists: true, plan: 'pro', status: 'pending_payment' })
  return api
}

test('une inscription interrompue sans moyen de récupération enregistré impose la phrase', async ({ page, api }) => {
  await loseRegisterResponse(page, api)
  await registerWithFile(page)
  await expect(page.locator('.ui-notice--warn').filter({ hasText: 'le moyen de récupération n’a pas été enregistré' })).toBeVisible()
  await expect(page.locator('.seed__reveal')).toBeVisible()
  await expect(page).toHaveURL(/\/access/)
})

test('une inscription interrompue dont les moyens ne se relisent pas impose aussi la phrase', async ({ page, api }) => {
  await loseRegisterResponse(page, api)
  await serve(page, '/recovery', { detail: 'panne' }, 503)
  await registerWithFile(page)
  await expect(page.locator('.ui-notice--warn').filter({ hasText: 'le moyen de récupération n’a pas été enregistré' })).toBeVisible()
})

test('une inscription dont seule la réponse se perd continue si le moyen est bien enregistré', async ({ page, api }) => {
  await loseRegisterResponse(page, api)
  await serve(page, '/recovery', [{ id: 1, kind: 'file', label: null, created_at: '2026-12-01T09:00:00Z', last_used_at: null }])
  await registerWithFile(page)
  await expect(page).toHaveURL(/\/paiement/)
})

test('passer en appareil partagé dans un onglet applique la minuterie au tableau de bord déjà ouvert', async ({ page, context, api }) => {
  void api
  await page.clock.install()
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  const other = await context.newPage()
  await other.goto('/settings?onglet=securite')
  await other.getByRole('radio', { name: /Appareil partagé ou public/ }).click()
  await expect.poll(() => storedKeyIds(other)).toEqual({ indexedDb: null, tab: SAMPLE_KEY_ID })
  await other.close()
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.clock.runFor(IDLE_LIMIT_MS + 60 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.locator('.alias-row')).toHaveCount(0)
})

test('l’administration n’affiche plus les testeurs après l’expiration d’un appareil partagé', async ({ page, api }) => {
  void api
  await serve(page, '/admin/beta', {
    testers: [{ code_id: 7, phase: 'private', code_status: 'used', created_at: '2026-11-01T09:00:00Z', expires_at: '2026-12-01T09:00:00Z', used_at: null, contact: 'testeur@exemple.fr', key_id: 3, key_status: 'active', suspension_reason: null, feedback_due_at: null, reminded_at: null, feedback_count: 1, aliases: 0 }],
  })
  await serve(page, '/admin/beta/feedback', [{ id: 1, key_id: 3, submitted_at: '2026-11-10T09:00:00Z', is_final: true, answers: { problem: 'retour confidentiel' } }])
  await page.clock.install()
  await signInShared(page)
  await page.goto('/admin')
  await expect(page.getByText('testeur@exemple.fr')).toBeVisible()
  await page.clock.runFor(IDLE_LIMIT_MS)
  await expect(page.getByRole('heading', { name: 'Session inactive' })).toBeVisible()
  await page.clock.runFor(31 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  const content = await page.content()
  expect(content).not.toContain('testeur@exemple.fr')
  expect(content).not.toContain('retour confidentiel')
})

test('un changement de compte dans un autre onglet recharge les paramètres avant toute suppression', async ({ page, context, api }) => {
  await signIn(page)
  await page.goto('/settings?onglet=donnees')
  await expect(page.getByRole('button', { name: 'Télécharger mes données (JSON)' })).toBeVisible()
  await page.getByRole('button', { name: /^Supprimer/ }).click()
  await expect(page.locator('.leave-confirm')).toBeVisible()
  const reloaded = page.waitForEvent('framenavigated')
  const other = await context.newPage()
  await other.goto('/contact')
  await switchAccount(other)
  await reloaded
  await expect(page.getByRole('button', { name: 'Télécharger mes données (JSON)' })).toBeVisible()
  await expect(page.locator('.leave-confirm')).toHaveCount(0)
  expect(api.calls.filter(call => call.method === 'DELETE')).toEqual([])
})

test('sur un appareil personnel, le texte cherché n’entre jamais dans l’adresse', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.evaluate(() => {
    const written: string[] = []
    Object.assign(window, { written })
    const original = history.replaceState.bind(history)
    history.replaceState = (state, unused, url) => { written.push(String(url)); original(state, unused, url) }
  })
  await page.getByRole('searchbox', { name: /Filtrer/ }).fill('banque')
  await expect(page.locator('.alias-row')).toHaveCount(1)
  await page.getByRole('group', { name: 'Statut des alias' }).getByRole('button', { name: /Actifs/ }).click()
  await expect(page).toHaveURL(/\/dashboard\?statut=active$/)
  expect(await page.evaluate(() => (window as unknown as { written: string[] }).written.filter(url => /[?&]q=/.test(url)))).toEqual([])
})

for (const pause of [40, 150]) {
  test(`un double-clic (${pause} ms) sur « Se déconnecter » déconnecte`, async ({ page, api }) => {
    void api
    await serveRecovery(page, SAVED_FILE, 800)
    await signIn(page)
    await page.goto('/dashboard')
    await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    await page.getByRole('button', { name: 'Mon compte' }).click()
    const box = await page.getByRole('menuitem', { name: 'Se déconnecter' }).boundingBox()
    if (!box) throw new Error('entrée de menu absente')
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await page.mouse.click(x, y)
    await page.waitForTimeout(pause)
    await page.mouse.click(x, y)
    await expect(page).toHaveURL(/\/$/)
    expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  })
}

test('un double-clic sur « Se déconnecter » ne referme pas l’avertissement sans moyen de récupération', async ({ page, api }) => {
  void api
  await serveRecovery(page, [], 0)
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.getByRole('button', { name: 'Mon compte' }).click()
  const box = await page.getByRole('menuitem', { name: 'Se déconnecter' }).boundingBox()
  if (!box) throw new Error('entrée de menu absente')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(150)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(500)
  await expect(page.getByRole('heading', { name: 'Aucun moyen de récupération enregistré' })).toBeVisible()
  await page.mouse.click(10, 500)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('Entrée appuyée deux fois sur « Se déconnecter » déconnecte', async ({ page, api }) => {
  void api
  await serveRecovery(page, SAVED_FILE, 800)
  await signIn(page)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await expect(page.getByRole('menuitem').first()).toBeFocused()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog[open]')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('Entrée appuyée deux fois ne déconnecte pas un compte sans moyen de récupération', async ({ page, api }) => {
  void api
  await serveRecovery(page, [], 800)
  await signIn(page)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await expect(page.getByRole('menuitem').first()).toBeFocused()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog[open]')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Aucun moyen de récupération enregistré' })).toBeVisible()
  expect((await storedKeyIds(page)).indexedDb).toBe(SAMPLE_KEY_ID)
})

test('un clic hors de la fenêtre ou Échap pendant la vérification n’annule pas la déconnexion', async ({ page, api }) => {
  void api
  await serveRecovery(page, SAVED_FILE, 1500)
  await signIn(page)
  await page.goto('/dashboard')
  await askLogout(page)
  await expect(page.locator('dialog[open]')).toBeVisible()
  await page.mouse.click(10, 500)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('un retour arrière pendant la vérification n’annule pas la déconnexion', async ({ page, api }) => {
  void api
  await serveRecovery(page, SAVED_FILE, 1500)
  await signIn(page)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Paramètres' }).click()
  await expect(page).toHaveURL(/\/settings/)
  await askLogout(page)
  await expect(page.locator('dialog[open]')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

for (const lang of ['fr', 'en']) {
  test(`pendant la vérification, le risque de perdre l’accès est annoncé (${lang})`, async ({ page, api }) => {
    void api
    await serveRecovery(page, [], 1500)
    await signIn(page)
    await page.evaluate(value => window.localStorage.setItem('veilix_lang', value), lang)
    await page.goto('/dashboard')
    await page.locator('.user-menu__trigger').click()
    await page.locator('.ui-menu-item--danger').click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog.getByRole('button', { name: lang === 'fr' ? 'Se déconnecter maintenant' : 'Sign out now' })).toBeVisible()
    await expect(dialog).toContainText(lang === 'fr'
      ? 'Sans passkey, fichier de récupération ou phrase de 12 mots, l’accès à ce compte sera définitivement perdu.'
      : 'Without a passkey, recovery file or 12-word phrase, access to this account will be lost for good.')
  })
}

test('une base IndexedDB muette ne retient pas les alias à l’expiration', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await muteIndexedDb(page)
  await page.clock.runFor(IDLE_LIMIT_MS + 31 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.locator('.alias-row')).toHaveCount(0)
})

test('une base IndexedDB muette ne bloque pas la fenêtre de déconnexion', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await askLogout(page)
  const leave = page.getByRole('button', { name: /me déconnecter/ })
  await expect(leave).toBeVisible()
  await muteIndexedDb(page)
  await leave.click()
  await expect(page.getByRole('heading', { name: 'La clé est encore dans ce navigateur' })).toBeVisible()
  await page.getByRole('button', { name: 'Fermer' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('deux comptes partagés : si l’un repasse en personnel, l’autre onglet ne peut pas supprimer son compte', async ({ page, context, api }) => {
  await signInShared(page)
  await page.goto('/settings?onglet=donnees')
  await expect(page.getByRole('button', { name: 'Télécharger mes données (JSON)' })).toBeVisible()
  await page.getByRole('button', { name: /^Supprimer/ }).click()
  await expect(page.locator('.leave-confirm')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/robots.txt')
  await other.evaluate(keyId => window.sessionStorage.setItem('veilix_identity', JSON.stringify({ keyId, createdAt: Date.now(), savedAt: Date.now() })), OTHER_KEY_ID)
  await other.goto('/settings?onglet=securite')
  const reloaded = page.waitForEvent('framenavigated', { timeout: 8000 })
  await other.getByRole('radio', { name: /personnel/i }).click()
  await reloaded
  await expect(page.getByRole('button', { name: 'Télécharger mes données (JSON)' })).toBeVisible()
  await expect(page.locator('.leave-confirm')).toHaveCount(0)
  expect((await storedKeyIds(page)).indexedDb).toBe(OTHER_KEY_ID)
  expect(api.calls.filter(call => call.method === 'DELETE')).toEqual([])
})

test.describe('changement de compte et presse-papiers', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })
  const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())

  async function copyKey(page: Page) {
    await signIn(page)
    await page.goto('/settings?onglet=securite')
    await page.getByRole('button', { name: 'Afficher ma clé' }).click()
    await page.getByRole('button', { name: 'Copier la clé' }).click()
    await expect.poll(() => clipboard(page)).toBe(SAMPLE_KEY_ID)
  }

  test('le rechargement après un changement de compte vide la clé copiée', async ({ page, context, api }) => {
    void api
    await copyKey(page)
    const other = await context.newPage()
    await other.goto('/contact')
    const reloaded = page.waitForEvent('framenavigated')
    await switchAccount(other)
    await reloaded
    await expect(page.getByRole('button', { name: 'Afficher ma clé' })).toBeVisible()
    expect(await clipboard(page)).toBe('')
  })

  test('sans le focus, la clé est masquée et le rechargement attend que le presse-papiers soit vidé', async ({ page, context, api }) => {
    void api
    await copyKey(page)
    await page.evaluate(() => {
      const write = navigator.clipboard.writeText.bind(navigator.clipboard)
      let focused = false
      document.hasFocus = () => focused
      navigator.clipboard.writeText = async text => {
        if (!focused) throw new DOMException('Document is not focused.', 'NotAllowedError')
        return write(text)
      }
      Object.assign(window, { regainFocus: () => { focused = true; window.dispatchEvent(new Event('focus')) } })
    })
    let navigations = 0
    page.on('framenavigated', () => { navigations += 1 })
    const other = await context.newPage()
    await other.goto('/contact')
    await switchAccount(other)
    await expect(page.getByText(SAMPLE_KEY_ID)).toHaveCount(0)
    await expect(page.getByRole('tablist')).toHaveCount(0)
    await page.waitForTimeout(500)
    expect(navigations).toBe(0)
    expect(await clipboard(page)).toBe(SAMPLE_KEY_ID)
    await page.evaluate(() => (window as unknown as { regainFocus: () => void }).regainFocus())
    await expect(page.getByRole('button', { name: 'Afficher ma clé' })).toBeVisible()
    expect(navigations).toBeGreaterThan(0)
    expect(await clipboard(page)).toBe('')
  })
})

test('un changement de compte ailleurs n’efface pas la nouvelle phrase d’un renouvellement en cours', async ({ page, context, api }) => {
  void api
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /12 mots/ }).click()
  const words = await dialog.locator('.seed__text').allTextContents()
  const other = await context.newPage()
  await other.goto('/contact')
  await switchAccount(other)
  await page.waitForTimeout(1500)
  expect(await dialog.locator('.seed__text').allTextContents()).toEqual(words)
  const reloaded = page.waitForEvent('framenavigated')
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button', { name: /Terminer|noté|Continuer/ }).click()
  await reloaded
  await expect(page.getByRole('button', { name: 'Afficher ma clé' })).toBeVisible()
})

test('des clés API et des moyens de récupération non chargés ne s’affichent pas comme absents', async ({ page, api }) => {
  api.plan = 'pack'
  let down = true
  for (const path of ['/recovery', '/api-tokens']) {
    await page.route(url => url.origin === API_ORIGIN && url.pathname === path, route => route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: CORS })
      : route.fulfill({ status: down ? 500 : 200, headers: CORS, contentType: 'application/json', body: down ? '{}' : '[]' }))
  }
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await expect(page.getByText(LOAD_FAILED)).toHaveCount(2)
  await expect(page.getByText('Aucune clé API.')).toHaveCount(0)
  await expect(page.getByText('Aucune passkey ni fichier de récupération', { exact: false })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Créer une clé' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Nouveau fichier de récupération' })).toHaveCount(0)
  down = false
  await page.getByRole('button', { name: 'Réessayer' }).first().click()
  await page.getByRole('button', { name: 'Réessayer' }).first().click()
  await expect(page.getByText('Aucune clé API.')).toBeVisible()
  await expect(page.getByText('Aucune passkey ni fichier de récupération', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Créer une clé' })).toBeVisible()
})

test('« Réessayer » au clavier garde le focus dans les réglages', async ({ page, api }) => {
  api.failures.set('/destinations', 50)
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const retry = page.getByRole('button', { name: 'Réessayer' })
  await retry.focus()
  api.failures.set('/destinations', 0)
  await page.keyboard.press('Enter')
  await expect(page.getByText('camille@exemple.fr')).toBeVisible()
  expect(await page.evaluate(() => document.activeElement?.closest('main')?.id)).toBe('contenu')
})

test('si la clé ne s’efface pas au passage en partagé, l’écran suit le mode enregistré et le dit', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  const shared = page.getByRole('radio', { name: /Appareil partagé ou public/ })
  await expect(shared).toBeVisible()
  await page.evaluate(() => { IDBObjectStore.prototype.delete = () => { throw new DOMException('panne simulée', 'InvalidStateError') } })
  await shared.click()
  await expect(page.getByText('Votre navigateur a refusé l’accès à son stockage', { exact: false })).toBeVisible()
  await expect(shared).toBeChecked()
  await page.clock.runFor(IDLE_LIMIT_MS + 31 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
})

test('une inscription dont la réponse et la vérification se perdent se termine au second essai', async ({ page, api }) => {
  void api
  let tries = 0
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/register', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    tries += 1
    return route.fulfill({ status: tries === 1 ? 500 : 409, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'Cette clé est déjà enregistrée.' }) })
  })
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/verify', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: tries === 1 ? 503 : 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ exists: true, plan: 'pro', status: 'pending_payment' }) }))
  await serve(page, '/recovery', SAVED_FILE)
  await registerWithFile(page)
  await expect(page.getByText('Serveur inaccessible', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page).toHaveURL(/\/paiement/)
})

test('un refus 409 sans compte existant garde son message', async ({ page, api }) => {
  void api
  await serve(page, '/key/register', { detail: 'Inscription impossible : clé déjà utilisée.' }, 409)
  await serve(page, '/key/verify', { exists: false })
  await registerWithFile(page)
  await expect(page.getByText('Inscription impossible : clé déjà utilisée.')).toBeVisible()
  await expect(page).toHaveURL(/\/access/)
})

test('/admin sans session sur un appareil partagé inactif reste introuvable', async ({ page, api }) => {
  void api
  await signInShared(page, { idleFor: 60 * 60 * 1000 })
  await page.evaluate(() => window.sessionStorage.clear())
  await page.goto('/admin')
  await expect(page.locator('.admin__denied-title')).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toHaveCount(0)
})

test('/admin expire aussi quand la réponse n’est pas encore arrivée, et l’ignore ensuite', async ({ page, api }) => {
  void api
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/admin/beta', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await gate
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '{}' })
  })
  await serve(page, '/admin/beta/feedback', [{ id: 1, key_id: 3, submitted_at: '2026-11-10T09:00:00Z', is_final: true, answers: { problem: 'retour confidentiel' } }])
  await page.clock.install()
  await signInShared(page)
  const asked = page.waitForRequest(request => request.url().endsWith('/admin/beta') && request.method() === 'GET')
  await page.goto('/admin')
  await asked
  await page.clock.runFor(IDLE_LIMIT_MS + 31 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  release()
  await page.waitForTimeout(500)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.getByText('retour confidentiel')).toHaveCount(0)
})

for (const pauses of [[80, 80], [100, 1000]]) {
  test(`deux appuis sur Échap (${pauses.join(' puis ')} ms) ne bloquent pas la déconnexion suivante`, async ({ page, api }) => {
    void api
    await serveRecovery(page, [], 0)
    await signIn(page)
    await page.goto('/dashboard')
    await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    await askLogout(page)
    const warning = page.getByRole('heading', { name: 'Aucun moyen de récupération enregistré' })
    await expect(warning).toBeVisible()
    for (const pause of pauses) {
      await page.waitForTimeout(pause)
      await page.keyboard.press('Escape')
    }
    await page.waitForTimeout(700)
    if (await page.locator('dialog[open]').count()) {
      await page.keyboard.press('Escape')
      await expect(page.locator('dialog')).toHaveCount(0)
    }
    await askLogout(page)
    await expect(warning).toBeVisible()
    await page.getByRole('button', { name: /me déconnecter/ }).click()
    await expect(page).toHaveURL(/\/$/)
    expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  })
}

test.describe('presse-papiers refusé', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('quitter les paramètres pendant l’attente du presse-papiers ne recharge pas la page suivante', async ({ page, context, api }) => {
    void api
    await signIn(page)
    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Mon compte' }).click()
    await page.getByRole('menuitem', { name: 'Paramètres' }).click()
    await page.getByRole('tab', { name: 'Sécurité et accès' }).click()
    await page.getByRole('button', { name: 'Afficher ma clé' }).click()
    await page.getByRole('button', { name: 'Copier la clé' }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(SAMPLE_KEY_ID)
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new DOMException('refus simulé', 'NotAllowedError') }
      Object.assign(window, { memePage: true })
    })
    const other = await context.newPage()
    await other.goto('/contact')
    await switchAccount(other)
    await expect(page.getByRole('tablist')).toHaveCount(0)
    await page.bringToFront()
    await page.goBack()
    await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
    await page.mouse.click(5, 300)
    await page.keyboard.press('Shift')
    await page.waitForTimeout(1000)
    expect(await page.evaluate(() => 'memePage' in window)).toBe(true)
  })
})

test('un onglet dont le mode partagé est périmé n’efface pas la clé enregistrée par un autre onglet', async ({ page, context, api }) => {
  void api
  await signInShared(page)
  await page.goto('/settings?onglet=donnees')
  await expect(page.getByRole('button', { name: 'Télécharger mes données (JSON)' })).toBeVisible()
  await page.evaluate(() => {
    let stale = true
    const read = Storage.prototype.getItem
    Storage.prototype.getItem = function (key: string) {
      return stale && key === 'veilix_device' ? 'shared' : read.call(this, key)
    }
    new BroadcastChannel('veilix-identity').onmessage = () => { setTimeout(() => { stale = false }, 200) }
  })
  const other = await context.newPage()
  await other.goto('/robots.txt')
  await other.evaluate(keyId => window.sessionStorage.setItem('veilix_identity', JSON.stringify({ keyId, createdAt: Date.now(), savedAt: Date.now() })), OTHER_KEY_ID)
  await other.goto('/settings?onglet=securite')
  const reloaded = page.waitForEvent('framenavigated', { timeout: 8000 }).then(() => true, () => false)
  await other.getByRole('radio', { name: /personnel/i }).click()
  expect(await reloaded).toBe(true)
  expect((await storedKeyIds(other)).indexedDb).toBe(OTHER_KEY_ID)
})

for (const lang of ['fr', 'en']) {
  test(`supprimer son compte n’envoie rien si la clé a changé depuis l’ouverture (${lang})`, async ({ page, api }) => {
    await page.route(url => url.pathname === '/billing/retractation', route => route.fulfill({ json: { eligible: false, reason: 'none' }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }))
    await signIn(page)
    await page.evaluate(value => window.localStorage.setItem('veilix_lang', value), lang)
    await page.goto('/settings?onglet=donnees')
    await page.getByRole('button', { name: /^(Supprimer|Delete)/ }).click()
    const confirmation = page.locator('.leave-confirm')
    await expect(confirmation).toBeVisible()
    await switchAccount(page, false)
    const reloaded = page.waitForEvent('framenavigated', { timeout: 10000 })
    await confirmation.getByRole('button', { name: /^(Supprimer|Delete)/ }).click()
    await expect(page.getByText(lang === 'fr'
      ? 'Le compte ouvert dans ce navigateur a changé dans un autre onglet. Rien n’a été supprimé, la page va se recharger.'
      : 'The account open in this browser was changed in another tab. Nothing was deleted, and the page will reload.')).toBeVisible()
    await reloaded
    await expect(confirmation).toHaveCount(0)
    expect(api.calls.filter(call => call.method === 'DELETE')).toEqual([])
  })
}

test('supprimer son compte reste possible quand la clé n’a pas changé', async ({ page, api }) => {
  await page.route(url => url.pathname === '/billing/retractation', route => route.fulfill({ json: { eligible: false, reason: 'none' }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }))
  await signIn(page)
  await page.goto('/settings?onglet=donnees')
  await page.getByRole('button', { name: /^Supprimer/ }).click()
  await page.locator('.leave-confirm').getByRole('button', { name: /^Supprimer/ }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(api.calls.filter(call => call.method === 'DELETE').map(call => call.path)).toEqual(['/key/me'])
})
