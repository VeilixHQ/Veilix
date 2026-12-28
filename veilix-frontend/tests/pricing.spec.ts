import { test, expect, settle, signIn } from './fixtures'
import type { Page } from '@playwright/test'

async function mockPacks(page: Page, taken: number) {
  await page.route('http://127.0.0.1:8000/pack/availability', route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ total: 100, taken, remaining: 100 - taken }),
  }))
}

async function mockSignup(page: Page, open: boolean) {
  await page.route('http://127.0.0.1:8000/beta/status', route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ signup_open: open, phase: open ? 'public' : 'closed', spots_left: null }),
  }))
}

test('le prix annuel annonce l’économie sans prix barré et dit ce qui sera débité', async ({ page, api, pageErrors }) => {
  void api
  await mockPacks(page, 2)
  await page.goto('/pricing')
  await settle(page)
  const pro = page.locator('.plan').first()
  await expect(pro.locator('s')).toHaveCount(0)
  await expect(pro.getByText('soit 3 € / mois, 18 € de moins qu’en mensuel')).toBeVisible()
  await expect(pro.locator('.plan__reassure strong')).toHaveText('14\u00a0jours d’essai gratuit')
  await expect(pro.locator('.plan__reassure')).toHaveText('14\u00a0jours d’essai gratuit, puis 36 € par an')
  await expect(pro.getByRole('link', { name: 'Essayer Pro 14 jours' })).toBeVisible()
  await pro.getByRole('button', { name: 'Mensuel' }).click()
  await expect(pro.locator('.plan__reassure')).toHaveText('14\u00a0jours d’essai gratuit, puis 4,50 € par mois')
  await expect(pro.getByText('18 € économisés')).toBeVisible()
  await expect(page.locator('.plan[data-highlight] .plan__reassure')).toHaveText('Remboursable pendant 14\u00a0jours, payé dès l’abonnement')
  await expect(page.locator('.plan[data-highlight]')).not.toContainText(/essai/i)
  await expect(page.locator('.safety')).toContainText('Avec le plan Pro, aucun débit avant la fin de l’essai.')
  await expect(page.locator('.safety')).toContainText('14 jours à partir de l’abonnement, sans justification, en ligne.')
  await expect(page.getByText(/prélèvement/)).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('tant que l’inscription est fermée, aucun débit n’est annoncé sous les boutons', async ({ page, api, pageErrors }) => {
  void api
  await mockPacks(page, 2)
  await mockSignup(page, false)
  await page.goto('/pricing')
  await settle(page)
  const pro = page.locator('.plan').first()
  await expect(pro.getByRole('link', { name: /Me prévenir le 5.janvier/ })).toBeVisible()
  await expect(page.locator('.plan__reassure').first()).toHaveText('Ouverture le 5\u00a0janvier 2027, avec 14\u00a0jours d’essai gratuit')
  await expect(page.locator('.plan[data-highlight] .plan__reassure')).toHaveText('Ouverture le 5\u00a0janvier 2027, remboursable pendant 14\u00a0jours')
  await expect(page.locator('.plan__reassure', { hasText: /puis|payé/ })).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('le pack compare son prix au Pro et montre le compteur dès le premier pack', async ({ page, api, pageErrors }) => {
  void api
  await mockPacks(page, 2)
  await page.goto('/pricing')
  await settle(page)
  const pack = page.locator('.plan[data-highlight]')
  await expect(pack.getByText('soit 4,08 € / mois', { exact: true })).toBeVisible()
  await expect(pack.getByText('98 packs restants sur 100')).toBeVisible()
  await expect(pack.getByRole('progressbar', { name: 'Packs de lancement déjà réservés' })).toHaveAttribute('aria-valuenow', '2')
  expect(pageErrors).toEqual([])
})

test('les deux cartes alignent leurs blocs sur bureau', async ({ page, api, pageErrors }) => {
  void api
  test.skip((page.viewportSize()?.width ?? 0) < 861, 'cartes empilées sur mobile')
  await mockPacks(page, 2)
  await page.goto('/pricing')
  await settle(page)
  for (const selector of ['.plan__billing', '.plan__price', '.plan__cta', '.plan__features']) {
    const [pro, pack] = await page.locator(selector).evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)))
    expect(pack, selector).toBe(pro)
  }
  expect(pageErrors).toEqual([])
})

test('le compteur de packs apparaît dès que la demande est visible', async ({ page, api, pageErrors }) => {
  void api
  await mockPacks(page, 37)
  await page.goto('/pricing')
  await settle(page)
  const pack = page.locator('.plan[data-highlight]')
  await expect(pack.getByText('63 packs restants sur 100')).toBeVisible()
  await expect(pack.getByRole('progressbar', { name: 'Packs de lancement déjà réservés' })).toHaveAttribute('aria-valuenow', '37')
  expect(pageErrors).toEqual([])
})

test('un pack complet n’annonce plus de prélèvement', async ({ page, api, pageErrors }) => {
  void api
  await mockPacks(page, 100)
  await page.goto('/pricing')
  await settle(page)
  const pack = page.locator('.plan[data-highlight]')
  await expect(pack.getByRole('button', { name: 'Complet' })).toBeDisabled()
  await expect(pack.locator('.plan__reassure')).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('la page tarifs reste courte : offres, garanties, prix TTC et huit questions', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await settle(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('36\u00a0€ par an, soit 3\u00a0€ par mois')
  const safety = page.getByRole('region', { name: 'Vos garanties' })
  await expect(safety.getByText('Droit de rétractation')).toBeVisible()
  await expect(safety.getByText('Veilix ne conserve ni votre carte ni votre e-mail de facturation.')).toBeVisible()
  await expect(safety.getByText('Prix TTC. TVA non applicable, article 293\u00a0B du CGI.')).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Pourquoi Veilix est payant' })).toHaveCount(0)
  await expect(page.locator('main h2')).toHaveText(['Pro', 'Pack de lancement', 'Questions sur les tarifs', 'Pas encore décidé\u00a0?'])
  const faq = page.locator('.pricing-faq')
  await expect(faq.getByRole('button')).toHaveCount(8)
  await faq.getByRole('button', { name: 'Pourquoi payer alors qu’il existe des services gratuits' }).click()
  await expect(faq.getByText(/ni publicité, ni revente de données/)).toBeVisible()
  await expect(faq.getByRole('link', { name: 'support@veilix.fr' })).toHaveAttribute('href', 'mailto:support@veilix.fr')
  expect(pageErrors).toEqual([])
})

test('la page tarifs s’affiche en anglais', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.reload()
  await settle(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('€36 a year, that is €3 a month')
  await expect(page.locator('.plan').first().getByText('that is €3 / month, €18 less than monthly')).toBeVisible()
  await expect(page.locator('.plan__reassure').first()).toHaveText('14-day free trial, then €36 per year')
  await expect(page.locator('.plan[data-highlight] .plan__reassure')).toHaveText('Refundable for 14\u00a0days, paid when you subscribe')
  await expect(page.getByText('All prices include taxes. VAT not applicable, article 293 B of the French Tax Code.')).toBeVisible()
  await expect(page.locator('.pricing-faq').getByRole('button')).toHaveCount(8)
  expect(pageErrors).toEqual([])
})

test('connecté, les boutons des cartes mènent à la page de paiement de l’offre', async ({ page, api, pageErrors }) => {
  await mockPacks(page, 12)
  await signIn(page)
  await page.goto('/pricing')
  await settle(page)
  const pack = page.locator('.plan[data-highlight]')
  await pack.getByRole('link', { name: 'Prendre un des 100 packs' }).click()
  await expect(page).toHaveURL(/\/paiement\?offre=pack$/)
  expect(await page.evaluate(() => performance.getEntriesByType('navigation')[0].name)).toMatch(/\/paiement\?offre=pack$/)
  await page.goto('/pricing')
  await settle(page)
  const pro = page.locator('.plan:not([data-highlight])')
  await pro.getByRole('button', { name: /^Annuel/ }).click()
  await pro.getByRole('link', { name: 'Essayer Pro 14 jours' }).click()
  await expect(page).toHaveURL(/\/paiement\?offre=pro-annuel$/)
  await page.goto('/pricing')
  await settle(page)
  await page.locator('.plan:not([data-highlight])').getByRole('button', { name: 'Mensuel' }).click()
  await page.locator('.plan:not([data-highlight])').getByRole('link', { name: 'Essayer Pro 14 jours' }).click()
  await expect(page).toHaveURL(/\/paiement\?offre=pro-mensuel$/)
  void api
  expect(pageErrors).toEqual([])
})

test('connecté, cliquer sur une offre prépare la session avant même d’arriver sur la page de paiement', async ({ page, api }) => {
  await mockPacks(page, 12)
  await signIn(page)
  await page.goto('/pricing')
  await settle(page)
  await page.route(url => url.pathname === '/paiement', async route => {
    await expect.poll(() => api.calls.some(appel => appel.path === '/billing/checkout')).toBe(true)
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Paiement</title>' })
  })
  await page.locator('.plan[data-highlight]').getByRole('link', { name: 'Prendre un des 100 packs' }).click()
  await expect.poll(() => api.calls.filter(appel => appel.path === '/billing/checkout').map(appel => appel.body)).toEqual([{ plan: 'pack', interval: 'yearly', lang: 'fr' }])
})

test('regarder les tarifs ne prépare aucune session de paiement', async ({ page, api }) => {
  await mockPacks(page, 12)
  await signIn(page)
  await page.goto('/pricing')
  await settle(page)
  await page.locator('.plan[data-highlight]').getByRole('link', { name: 'Prendre un des 100 packs' }).hover()
  await page.waitForTimeout(300)
  expect(api.calls.filter(appel => appel.path === '/billing/checkout')).toEqual([])
})
