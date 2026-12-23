import { expect, signIn, test } from './fixtures'

test('une suppression de compte retardée par le prestataire de paiement est expliquée', async ({ page, api }) => {
  void api
  await page.route(url => url.pathname === '/key/me', async route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    await route.fulfill({ status: 502, json: { detail: 'Paiement indisponible pour le moment. Réessayez plus tard.' }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
  })
  await signIn(page)
  await page.goto('/settings?onglet=donnees')
  await page.getByRole('button', { name: 'Supprimer mon compte et mes données' }).click()
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('Votre compte n’est pas encore supprimé')).toBeVisible()
  await expect(page.getByText('Paiement indisponible')).toHaveCount(0)
  await expect(page).toHaveURL(/settings/)
})
