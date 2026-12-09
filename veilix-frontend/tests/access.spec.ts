import { test, expect, settle, horizontalOverflow } from './fixtures'

test('le choix initial propose de créer ou de retrouver une clé', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/access')
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.locator('.access-bullets li').first()).toBeVisible()
  await settle(page)
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  expect(pageErrors).toEqual([])
})

test('l’offre ne peut être validée qu’après acceptation des conditions', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=new')
  await settle(page)
  const submit = page.getByRole('button', { name: 'Créer ma clé' })
  await expect(submit).toBeDisabled()
  await page.getByRole('radio').last().check()
  await expect(page.locator('.vx-pay__option[data-selected]')).toHaveCount(1)
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await expect(submit).toBeEnabled()
})

test('la création de clé mène au choix du moyen de récupération puis aux 12 mots', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=new')
  await settle(page)
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  const more = page.getByRole('button', { name: /Autres options/ })
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: /Phrase de 12 mots/ }).click()
  const grid = page.locator('.seed__grid')
  await expect(grid).toHaveAttribute('data-hidden', 'true')
  await expect(page.getByRole('button', { name: /noté ma phrase/ })).toBeDisabled()
  await page.locator('.seed__reveal').click()
  await expect(grid).not.toHaveAttribute('data-hidden', 'true')
  await expect(page.locator('.seed__word')).toHaveCount(12)
})

test('coller 12 mots remplit toute la grille de restauration', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=restore')
  await settle(page)
  const words = 'abandon ability able about above absent absorb abstract absurd abuse access accident'
  await page.locator('#restore-word-0').focus()
  await page.evaluate(text => {
    const target = document.getElementById('restore-word-0') as HTMLInputElement
    const data = new DataTransfer()
    data.setData('text', text)
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, words)
  await expect(page.locator('#restore-word-11')).toHaveValue('accident')
  await expect(page.locator('#restore-word-0')).toHaveValue('abandon')
})
