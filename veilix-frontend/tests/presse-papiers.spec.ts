import { test, expect, signIn, signInShared, SAMPLE_KEY_ID } from './fixtures'

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

async function clipboard(page: import('@playwright/test').Page) {
  return page.evaluate(() => navigator.clipboard.readText())
}

test('la clé copiée quitte le presse-papiers après une minute', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await page.getByRole('button', { name: 'Copier la clé' }).click()
  await expect.poll(() => clipboard(page)).toBe(SAMPLE_KEY_ID)
  await page.clock.runFor(61 * 1000)
  await expect.poll(() => clipboard(page)).toBe('')
})

test('si l’effacement échoue sans le focus, il est repris au retour sur l’onglet', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await page.getByRole('button', { name: 'Copier la clé' }).click()
  await expect.poll(() => clipboard(page)).toBe(SAMPLE_KEY_ID)
  await page.evaluate(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard)
    const state = { failures: 0 }
    Object.assign(window, { clipboardState: state, clipboardRestore: () => { navigator.clipboard.writeText = write } })
    navigator.clipboard.writeText = async () => {
      state.failures += 1
      throw new DOMException('Document is not focused.', 'NotAllowedError')
    }
  })
  await page.clock.runFor(61 * 1000)
  await expect.poll(() => page.evaluate(() => (window as unknown as { clipboardState: { failures: number } }).clipboardState.failures)).toBe(1)
  expect(await clipboard(page)).toBe(SAMPLE_KEY_ID)
  await page.evaluate(() => {
    (window as unknown as { clipboardRestore: () => void }).clipboardRestore()
    window.dispatchEvent(new Event('focus'))
  })
  await expect.poll(() => clipboard(page)).toBe('')
})

test('se déconnecter vide le presse-papiers de la clé copiée', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await page.getByRole('button', { name: 'Copier la clé' }).click()
  await expect.poll(() => clipboard(page)).toBe(SAMPLE_KEY_ID)
  await page.getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await clipboard(page)).toBe('')
})

test('sur un appareil partagé, la clé ne se copie pas dans le presse-papiers', async ({ page, api }) => {
  void api
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copier la clé' })).toHaveCount(0)
  await expect(page.getByText('Sur un appareil partagé, la copie est désactivée')).toBeVisible()
})

test('le jeton d’API copié quitte le presse-papiers après une minute', async ({ page, api }) => {
  api.plan = 'pack'
  await page.route(url => url.pathname === '/api-tokens', route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
    contentType: 'application/json',
    body: JSON.stringify(route.request().method() === 'POST'
      ? { id: 2, name: 'Script', prefix: 'vlx_nouveau1', created_at: '2026-12-14T09:00:00Z', expires_at: '2027-12-14T09:00:00Z', last_used_on: null, token: 'vlx_secret_copie' }
      : []),
  }))
  await page.clock.install()
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('textbox', { name: 'Nom de la clé' }).fill('Script')
  await page.getByRole('button', { name: 'Créer une clé' }).click()
  await page.locator('.set-secret').getByRole('button', { name: /Copier/ }).click()
  await expect.poll(() => clipboard(page)).toBe('vlx_secret_copie')
  await page.clock.runFor(61 * 1000)
  await expect.poll(() => clipboard(page)).toBe('')
})

test('une déconnexion dans un autre onglet vide le presse-papiers de la clé copiée', async ({ page, context, api }) => {
  void api
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await page.getByRole('button', { name: 'Copier la clé' }).click()
  await expect.poll(() => clipboard(page)).toBe(SAMPLE_KEY_ID)
  const other = await context.newPage()
  await other.goto('/dashboard')
  await other.getByRole('button', { name: 'Mon compte' }).click()
  await other.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await other.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page.getByRole('heading', { name: 'Vous êtes déconnecté' })).toBeVisible()
  await expect.poll(() => clipboard(page)).toBe('')
})
