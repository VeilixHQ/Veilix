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

for (const { langue, ouvrir, texte, lien, adresse } of [
  { langue: 'fr', ouvrir: 'Supprimer mon compte et mes données', texte: 'Si vous avez un abonnement, il s’arrête tout de suite, sans remboursement.', lien: 'Demander ma rétractation', adresse: '/retractation' },
  { langue: 'en', ouvrir: 'Delete my account and data', texte: 'If you have a subscription, it ends immediately, with no refund.', lien: 'Request my withdrawal', adresse: '/en/withdrawal' },
]) {
  test(`avant de supprimer, la fin de l’abonnement et la rétractation sont annoncées (${langue})`, async ({ page, api }) => {
    await signIn(page)
    await page.evaluate(valeur => window.localStorage.setItem('veilix_lang', valeur), langue)
    await page.goto('/settings?onglet=donnees')
    await expect(page.getByText(texte, { exact: false })).toHaveCount(0)
    await page.getByRole('button', { name: ouvrir }).click()
    await expect(page.getByText(texte, { exact: false })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: lien })).toHaveAttribute('href', adresse)
    expect(api.calls.some(call => call.method === 'DELETE')).toBe(false)
  })
}
