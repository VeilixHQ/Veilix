import { test, expect, settle, signIn, API_ORIGIN } from './fixtures'

test('effacer dans un mot vide revient au mot précédent comme sur Android', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/access?mode=restore')
  await settle(page)
  await page.locator('#restore-word-3').focus()
  await page.locator('#restore-word-3').evaluate(input => {
    input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }))
  })
  await expect(page.locator('#restore-word-2')).toBeFocused()
  expect(pageErrors).toEqual([])
})

test('le formulaire de contact reste affiché si aucune messagerie ne s’ouvre', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/contact')
  await page.getByLabel('Sujet').fill('Question')
  await page.getByLabel('Message').fill('Bonjour, une question sur les alias.')
  await page.getByRole('button', { name: /Envoyer/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Ouverture de votre messagerie' })).toBeVisible()
  await expect(page.getByText('contact@veilix.fr, votre texte reste ci-dessous')).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveValue('Bonjour, une question sur les alias.')
  expect(pageErrors).toEqual([])
})

test('le texte saisi avant la fin du chargement de la page de contact est conservé', async ({ page, api, pageErrors }) => {
  void api
  let liberer = () => {}
  const attente = new Promise<void>(resoudre => { liberer = resoudre })
  await page.route('**/_next/static/**/*.js*', async route => {
    await attente
    await route.continue()
  })
  await page.goto('/contact', { waitUntil: 'commit' })
  await page.getByLabel('Sujet').fill('Question')
  await page.getByLabel('Message').fill('Bonjour, une question sur les alias.')
  liberer()
  await settle(page)
  await expect(page.getByLabel('Sujet')).toHaveValue('Question')
  await page.getByRole('button', { name: /Envoyer/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Ouverture de votre messagerie' })).toBeVisible()
  await expect(page.getByLabel('Message')).toHaveValue('Bonjour, une question sur les alias.')
  expect(pageErrors).toEqual([])
})

test('la démo de l’accueil n’affiche pas « Copié » si la copie échoue', async ({ page, api, pageErrors }) => {
  void api
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('refus')) } })
  })
  await page.goto('/')
  const showcase = page.locator('.showcase')
  await showcase.scrollIntoViewIfNeeded()
  await showcase.locator('.ui-copy').first().click()
  await page.waitForTimeout(300)
  await expect(showcase.locator('.ui-copy[data-copied="true"]')).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('le compte se recharge après une coupure réseau', async ({ page, api, pageErrors }) => {
  void api
  let cut = 1
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/account', route => {
    if (cut > 0) {
      cut -= 1
      return route.abort('internetdisconnected')
    }
    return route.fallback()
  })
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.locator('.quota--loading')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.locator('.quota--loading')).toHaveCount(0)
  expect(pageErrors.filter(message => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|internetdisconnected/i.test(message))).toEqual([])
})

test('un changement de compte dans un autre onglet recharge le tableau de bord', async ({ page, context, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-list')).toBeVisible()
  const reloaded = page.waitForEvent('framenavigated')
  const other = await context.newPage()
  await other.goto('/contact')
  await other.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('veilix')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('identity', 'readwrite')
      tx.objectStore('identity').put({ keyId: 'b'.repeat(32), createdAt: Date.now() }, 'current')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    const channel = new BroadcastChannel('veilix-identity')
    channel.postMessage({ keyId: 'b'.repeat(32), tab: 'autre-onglet' })
    channel.close()
  })
  await reloaded
  expect(pageErrors).toEqual([])
})

test.describe('navigateur intégré à une application', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0' })

  test('explique comment utiliser une passkey', async ({ page, api, pageErrors }) => {
    void api
    await page.addInitScript(() => { Reflect.deleteProperty(window, 'PublicKeyCredential') })
    await page.goto('/access?mode=new')
    await settle(page)
    await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
    await page.getByRole('button', { name: 'Créer ma clé' }).click()
    await expect(page.getByText('Indisponible dans le navigateur de cette application. Ouvrez veilix.fr dans Safari ou Chrome pour utiliser une passkey.')).toBeVisible()
    expect(pageErrors).toEqual([])
  })
})

test('les compteurs se mettent à jour au retour sur l’onglet', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.getByText('38 transférés, 112 bloqués')).toBeVisible()
  await page.waitForTimeout(2100)
  api.aliases[0].blocked_count = 115
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('38 transférés, 115 bloqués')).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('une erreur pendant la mise à jour discrète n’affiche pas de message', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.getByText('x7k2m9pl4q@alias.veilix.fr')).toBeVisible()
  await page.waitForTimeout(2100)
  api.failures.set('/alias', 1)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(() => api.calls.filter(call => call.method === 'GET' && call.path === '/alias').length).toBeGreaterThan(1)
  await page.waitForTimeout(300)
  await expect(page.getByText('Impossible de charger vos alias')).toHaveCount(0)
  await expect(page.getByText('x7k2m9pl4q@alias.veilix.fr')).toBeVisible()
  expect(pageErrors).toEqual([])
})
