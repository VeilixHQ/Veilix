import { test, expect, signIn, signInShared, storedKeyIds, SAMPLE_KEY_ID } from './fixtures'

const IDLE_LIMIT_MS = 15 * 60 * 1000

test('sur un appareil partagé, la clé n’est pas écrite sur le disque du navigateur', async ({ page, context, api }) => {
  void api
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  const shared = page.getByRole('radio', { name: /Appareil partagé ou public/ })
  await shared.click()
  await expect(shared).toBeChecked()
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: null, tab: SAMPLE_KEY_ID })
  await page.close()

  const next = await context.newPage()
  await next.goto('/transparence')
  expect(await storedKeyIds(next)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil partagé, la page Paramètres oublie la clé après 15 minutes d’inactivité', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()

  await page.clock.runFor(IDLE_LIMIT_MS)
  await expect(page.getByRole('heading', { name: 'Session inactive' })).toBeVisible()
  await page.clock.runFor(31 * 1000)

  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.getByText(SAMPLE_KEY_ID)).toHaveCount(0)
  expect(await page.content()).not.toContain(SAMPLE_KEY_ID)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('une déconnexion dans un autre onglet ferme la page Paramètres', async ({ page, context, api }) => {
  void api
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()

  const other = await context.newPage()
  await signInShared(other)
  await other.goto('/settings')
  await other.getByRole('button', { name: 'Mon compte' }).click()
  await other.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await other.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(other).toHaveURL(/\/$/)

  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  expect(await page.content()).not.toContain(SAMPLE_KEY_ID)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('un onglet partagé rouvert après 15 minutes d’inactivité n’est plus connecté', async ({ page, api }) => {
  void api
  await signInShared(page, { idleFor: IDLE_LIMIT_MS + 60 * 1000 })
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/access\?mode=restore/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil personnel, la connexion survit à la fermeture de l’onglet', async ({ page, context, api }) => {
  void api
  await signIn(page)
  await page.close()
  const next = await context.newPage()
  await next.goto('/settings?onglet=securite')
  await next.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(next.getByText(SAMPLE_KEY_ID)).toBeVisible()
})
