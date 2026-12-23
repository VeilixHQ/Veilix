import { test, expect, settle, signIn, SAMPLE_ALIASES } from './fixtures'
import type { Page } from '@playwright/test'

test.skip(!process.env.CI, 'captures comparées seulement dans l’image Playwright officielle : CI ou npm run test:visual')

const PAGES = [
  { name: 'accueil', path: '/', fullPage: true },
  { name: 'tarifs', path: '/pricing', fullPage: true },
  { name: 'securite', path: '/securite', fullPage: true },
  { name: 'acces', path: '/access', fullPage: false },
  { name: 'article', path: '/blog/arreter-le-spam', fullPage: false },
  { name: 'page-introuvable', path: '/page-inexistante', fullPage: false },
]

async function openDashboard(page: Page) {
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await settle(page)
}

async function loadImages(page: Page) {
  await page.evaluate(() => { for (const img of document.images) img.loading = 'eager' })
  await expect.poll(() => page.evaluate(() => [...document.images].filter(img => !img.complete).length)).toBe(0)
}

for (const { name, path, fullPage } of PAGES) {
  test(`page ${name}`, async ({ page, api }) => {
    void api
    await page.goto(path)
    await settle(page)
    if (fullPage) await loadImages(page)
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage })
  })
}

test.describe('espace connecté', () => {
  test.beforeEach(async ({ page, api }) => {
    void api
    await signIn(page)
  })

  test('tableau de bord', async ({ page }) => {
    await openDashboard(page)
    await expect(page).toHaveScreenshot('tableau-de-bord.png', { fullPage: true })
  })

  test('tableau de bord en anglais', async ({ page }) => {
    await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
    await openDashboard(page)
    await expect(page).toHaveScreenshot('tableau-de-bord-en.png')
  })

  test('confirmation de suppression', async ({ page }) => {
    await openDashboard(page)
    await page.getByRole('button', { name: 'Plus d’actions pour b3n8w5tr2f@alias.veilix.fr' }).click()
    await page.getByRole('menuitem', { name: /Supprimer/ }).click()
    await expect(page.getByRole('button', { name: 'Supprimer définitivement' })).toBeVisible()
    await expect(page).toHaveScreenshot('suppression-alias.png')
  })

  test('palette de commandes', async ({ page, isMobile }) => {
    test.skip(isMobile, 'palette réservée aux claviers physiques')
    await openDashboard(page)
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('combobox', { name: 'Rechercher un alias ou une action' })).toBeFocused()
    await expect(page).toHaveScreenshot('palette.png')
  })

  test('paramètres', async ({ page }) => {
    await page.goto('/settings')
    await expect(page.getByRole('tab', { name: 'Boîtes de réception' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
    await expect(page.getByRole('contentinfo').getByText('Tout fonctionne')).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 0))
    await settle(page)
    await expect(page).toHaveScreenshot('parametres.png', { fullPage: true })
  })
})
