import { test, expect, settle, API_ORIGIN } from './fixtures'

test('la vitrine utilise les vrais composants sans jamais appeler l’API', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const calls: string[] = []
  page.on('request', request => { if (request.url().startsWith(API_ORIGIN)) calls.push(request.url()) })
  const showcase = page.locator('.showcase')
  await showcase.scrollIntoViewIfNeeded()
  await expect(showcase.getByText('Exemple', { exact: true })).toBeVisible()
  await expect(showcase.locator('.alias-row')).toHaveCount(4)
  await expect(showcase.locator('.showcase__count')).toHaveText('4 alias, 3 actifs')

  await showcase.locator('label:has(#alias-toggle-3)').click()
  await expect(showcase.locator('#alias-toggle-3')).not.toBeChecked()
  await expect(showcase.locator('.showcase__count')).toHaveText('4 alias, 2 actifs')

  await showcase.getByRole('button', { name: 'Ajouter une note à f2m6c8yb5k@alias.veilix.fr' }).click()
  await showcase.getByRole('textbox', { name: /Note de l’alias f2m6c8yb5k/ }).fill('Forum photo')
  await page.keyboard.press('Enter')
  await expect(showcase.getByRole('button', { name: 'Modifier la note : Forum photo' })).toBeVisible()

  await showcase.getByRole('searchbox').fill('banque')
  await expect(showcase.locator('.alias-row')).toHaveCount(1)
  await showcase.getByRole('searchbox').fill('introuvable')
  await expect(showcase.getByText('Aucun alias de l’exemple ne correspond.')).toBeVisible()

  await showcase.getByRole('button', { name: 'Réinitialiser l’exemple' }).click()
  await expect(showcase.locator('.alias-row')).toHaveCount(4)
  await expect(showcase.locator('.showcase__count')).toHaveText('4 alias, 3 actifs')
  expect(calls).toEqual([])
})
