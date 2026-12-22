import { expect, test } from './fixtures'

const PAGES = [
  { path: '/moyens-de-paiement', surPlace: 'Vous payez sur Veilix', pack: 'Le Pack de lancement est payé dès l’abonnement.', lien: 'Renoncer au contrat', cible: '/retractation' },
  { path: '/en/payment-methods', surPlace: 'You pay on Veilix', pack: 'The Launch pack is paid as soon as you subscribe.', lien: 'Withdraw from the contract', cible: '/en/withdrawal' },
]

for (const { path, surPlace, pack, lien, cible } of PAGES) {
  test(`${path} décrit le paiement sur Veilix et le remboursement en ligne`, async ({ page, api, pageErrors }) => {
    void api
    await page.goto(path)
    const main = page.locator('main')
    await expect(main).toContainText(surPlace)
    await expect(main).toContainText(pack)
    await expect(main).not.toContainText(/redirigé|redirected/)
    await expect(main.getByRole('link', { name: lien })).toHaveAttribute('href', cible)
    expect(pageErrors).toEqual([])
  })
}
