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

test('le plan annuel montre l’ancre mensuelle et la date du premier prélèvement', async ({ page, api, pageErrors }) => {
  void api
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00'))
  await mockPacks(page, 2)
  await page.goto('/pricing')
  await settle(page)
  const pro = page.locator('.plan').first()
  await expect(pro.getByLabel('au lieu de 54 € en formule mensuelle')).toBeVisible()
  await expect(pro.getByText('moins de 10 centimes par jour')).toBeVisible()
  await expect(pro.locator('.plan__reassure')).toContainText('0 € aujourd’hui. Premier prélèvement de 36 € le 29 décembre 2026')
  await pro.getByRole('button', { name: 'Mensuel' }).click()
  await expect(pro.locator('.plan__was')).toHaveCount(0)
  await expect(pro.locator('.plan__reassure')).toContainText('Premier prélèvement de 4,50 € le 29 décembre 2026')
  await expect(pro.getByText('18 € économisés')).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('le pack compare son prix au Pro et cache un compteur encore peu rempli', async ({ page, api, pageErrors }) => {
  void api
  await mockPacks(page, 2)
  await page.goto('/pricing')
  await settle(page)
  const pack = page.locator('.plan[data-highlight]')
  await expect(pack.getByText('13 € de plus par an que le Pro')).toBeVisible()
  await expect(pack.getByText('Après le 100e pack, l’offre ne sera plus proposée.')).toBeVisible()
  await expect(pack.getByRole('progressbar')).toHaveCount(0)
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

test('les garanties et la comparaison de valeur sont présentes et lisibles', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await settle(page)
  await expect(page.getByRole('region', { name: 'Vos garanties' }).getByText('Remboursé sans justification')).toBeVisible()
  const table = page.getByRole('table', { name: /Comparaison entre une adresse personnelle/ })
  await expect(table.getByRole('rowheader')).toHaveCount(5)
  await expect(table.getByRole('row', { name: /Un site que vous utilisez est piraté/ })).toContainText('Vous désactivez l’alias')
  expect(pageErrors).toEqual([])
})

test('la page tarifs s’affiche en anglais', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.reload()
  await settle(page)
  await expect(page.getByRole('heading', { name: 'What an address given everywhere really costs' })).toBeVisible()
  await expect(page.locator('.plan').first().getByLabel('instead of €54 on monthly billing')).toBeVisible()
  expect(pageErrors).toEqual([])
})
