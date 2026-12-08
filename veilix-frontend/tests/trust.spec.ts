import { test, expect, settle, horizontalOverflow } from './fixtures'

test('la page Sécurité affiche l’état réel du service et les schémas', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/securite')
  await settle(page)
  await expect(page.locator('.sec-status__title')).toHaveText('Tous les services fonctionnent')
  await expect(page.locator('.sec-status__service')).toHaveCount(2)
  await expect(page.locator('.sec-status__bars').first().locator('span')).toHaveCount(10)
  await expect(page.locator('.sec-flow__step')).toHaveCount(4)
  await expect(page.locator('.sec-keys__layer')).toHaveCount(3)
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  expect(pageErrors).toEqual([])
})

test('sans réponse de la page d’état, rien n’est affirmé', async ({ page, api }) => {
  void api
  await page.route('**/api/status', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: null }) }))
  await page.goto('/securite')
  await settle(page)
  await expect(page.locator('.sec-status__title')).toHaveText('L’état en direct n’a pas pu être chargé')
  await expect(page.locator('.sec-status__service')).toHaveCount(0)
  await expect(page.locator('.sec-status')).toHaveAttribute('data-state', 'unknown')
})

test('le pied de page renvoie vers la page d’état', async ({ page, api }) => {
  void api
  await page.goto('/a-propos')
  await settle(page)
  const link = page.locator('.site-footer .status-link')
  await link.scrollIntoViewIfNeeded()
  await expect(link).toHaveAttribute('href', 'https://status.veilix.fr')
  await expect(link).toContainText('Tous les services fonctionnent')
})

test('l’encart d’état réserve sa place pendant le chargement', async ({ page, api }) => {
  void api
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/status', async route => {
    await gate
    await route.fallback()
  })
  await page.goto('/securite')
  const panel = page.locator('.sec-status')
  await expect(panel).toHaveAttribute('aria-busy', 'true')
  await expect(panel.locator('.sec-status__skeleton-bars')).toHaveCount(2)
  release()
  await expect(panel).toHaveAttribute('aria-busy', 'false')
  await expect(panel.locator('.sec-status__skeleton-bars')).toHaveCount(0)
  await expect(panel.locator('.sec-status__service')).toHaveCount(2)
})

test('la transparence décrit la garantie de continuité', async ({ page }) => {
  await page.goto('/transparence#continuite')
  const section = page.locator('#continuite')
  await expect(section).toBeVisible()
  await expect(page.getByText('60 jours', { exact: false }).first()).toBeVisible()
  await expect(page.getByText('pas une clause des conditions d’utilisation', { exact: false })).toBeVisible()
})
