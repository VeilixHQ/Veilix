import { test, expect, settle, horizontalOverflow } from './fixtures'

const PUBLIC_PAGES = [
  '/',
  '/pricing',
  '/securite',
  '/transparence',
  '/faq',
  '/a-propos',
  '/contact',
  '/feuille-de-route',
  '/comparatif/meilleurs-alias-email',
  '/comparatif/alternative-simplelogin',
  '/beta',
  '/pas-encore-decide',
  '/kit-media',
  '/blog',
  '/en/blog',
  '/mentions-legales',
  '/retractation',
  '/resiliation',
  '/confidentialite',
  '/access',
  '/en',
  '/en/pricing',
  '/en/security',
  '/en/faq',
  '/en/about',
  '/en/contact',
  '/en/beta',
  '/en/not-decided-yet',
  '/en/comparison/simplelogin-alternative',
  '/en/privacy',
  '/en/terms',
  '/en/legal-notice',
  '/en/withdrawal',
  '/en/cancellation',
]

for (const path of PUBLIC_PAGES) {
  test(`la page ${path} s’affiche sans erreur ni débordement`, async ({ page, api, pageErrors }) => {
    void api
    const response = await page.goto(path)
    expect(response?.status()).toBeLessThan(400)
    await settle(page)
    await expect(page.locator('h1').first()).toBeVisible()
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    expect(pageErrors).toEqual([])
  })
}

test('chaque page a un seul titre principal et une langue déclarée', async ({ page, api }) => {
  void api
  for (const path of ['/', '/pricing', '/securite', '/transparence']) {
    await page.goto(path)
    await expect(page.locator('h1')).toHaveCount(1)
    await expect(page.locator('html')).toHaveAttribute('lang', /fr|en/)
  }
})

test('les pages anglaises déclarent l’anglais dès le HTML serveur', async ({ page, api }) => {
  void api
  const response = await page.goto('/en/blog')
  expect(await response?.text()).toMatch(/<html[^>]*lang="en"/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('.skip-link')).toHaveText('Skip to content')
  await page.goto('/blog')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.locator('.skip-link')).toHaveText('Aller au contenu')
})

test('le site impose le thème clair, même quand le navigateur assombrit les pages', async ({ page, api, pageErrors }) => {
  void api
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const path of ['/', '/kit-media', '/en', '/dashboard']) {
    await page.goto(path)
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'only light')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toMatch(/^(only light|light only)$/)
  }
  expect(pageErrors).toEqual([])
})
