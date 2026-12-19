import { test, expect, settle } from './fixtures'
import type { Page } from '@playwright/test'

async function mockPacks(page: Page, taken: number) {
  await page.route('http://127.0.0.1:8000/pack/availability', route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ total: 100, taken, remaining: 100 - taken }),
  }))
}

test('le plan annuel montre l’ancre mensuelle et annonce le prélèvement sans date', async ({ page, api, pageErrors }) => {
  void api
  await mockPacks(page, 2)
  await page.goto('/pricing')
  await settle(page)
  const pro = page.locator('.plan').first()
  await expect(pro.getByLabel('au lieu de 54 € en formule mensuelle')).toBeVisible()
  await expect(pro.getByText('centimes par jour')).toHaveCount(0)
  await expect(pro.locator('.plan__reassure strong')).toHaveText('14\u00a0jours d’essai gratuit')
  await expect(pro.locator('.plan__reassure')).toHaveText('14\u00a0jours d’essai gratuit, prélèvement automatique à la fin de la période d’essai')
  await expect(pro.getByRole('link', { name: 'Essayer Pro' })).toBeVisible()
  await pro.getByRole('button', { name: 'Mensuel' }).click()
  await expect(pro.locator('.plan__was')).toHaveCount(0)
  await expect(pro.locator('.plan__reassure')).toHaveText('14\u00a0jours d’essai gratuit, prélèvement automatique à la fin de la période d’essai')
  await expect(pro.getByText('18 € économisés')).toBeVisible()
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

test('les garanties et la comparaison de valeur sont présentes et lisibles', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await settle(page)
  await expect(page.getByRole('region', { name: 'Vos garanties' }).getByText('Remboursé sans justification')).toBeVisible()
  const table = page.getByRole('table', { name: /Comparaison entre une adresse personnelle/ })
  await expect(table.getByRole('rowheader')).toHaveCount(4)
  await expect(table.getByRole('columnheader')).toHaveText(['Ce qui arrive', 'Votre adresse personnelle', 'Un alias Veilix par site'])
  await expect(table.getByRole('row', { name: /se fait voler ses données/ })).toContainText('Vous désactivez l’alias de ce site')
  await expect(table.getByRole('row', { name: /Du spam arrive/ })).toContainText('quel site l’a laissé partir')
  await expect(table.getByRole('row', { name: /après la désinscription/ })).toContainText('bloque cet expéditeur')
  await expect(table.getByRole('row', { name: /régies publicitaires/ })).toContainText('rien ne relie vos comptes')
  await expect(table).not.toContainText('vos alias restent')
  await expect(table.locator('svg')).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('la page tarifs s’affiche en anglais', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.reload()
  await settle(page)
  await expect(page.getByRole('heading', { name: 'What an address given everywhere really costs' })).toBeVisible()
  const table = page.getByRole('table', { name: /Comparison between a personal address/ })
  await expect(table.getByRole('rowheader')).toHaveCount(4)
  await expect(table.getByRole('row', { name: /Ad networks track your address/ })).toContainText('nothing links your accounts')
  await expect(page.locator('.plan').first().getByLabel('instead of €54 on monthly billing')).toBeVisible()
  expect(pageErrors).toEqual([])
})
