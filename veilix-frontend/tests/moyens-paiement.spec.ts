import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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
    await expect(main).not.toContainText(/changer d’offre|switch plans/)
    await expect(main.getByRole('link', { name: lien })).toHaveAttribute('href', cible)
    expect(pageErrors).toEqual([])
  })
}

const DOSSIER = join(__dirname, '..')
const TEXTES = ['lib/offres.ts', 'lib/translations.ts', 'lib/translations-app.ts', 'lib/translations-home.ts', 'lib/content/feuille-de-route.tsx', 'lib/content/alias-email-anonyme.tsx', 'public/llms.txt', '../README.md', '../README.en.md']

for (const fichier of TEXTES) {
  test(`${fichier} ne promet pas un blocage en un clic depuis chaque e-mail`, () => {
    const texte = readFileSync(join(DOSSIER, fichier), 'utf8')
    expect(texte).not.toMatch(/bloc(age|k)[^.'"]{0,40}(en un clic|(in|with) one click)|one-click block|en un clic depuis (l|chaque )[’'e]|in one click from (each|every|the) |(un clic|one click) (dans|in) (l|the )[’'e]/i)
  })
}

for (const { chemin, phrase } of [
  { chemin: '/moyens-de-paiement', phrase: 'Pour ce paiement, Veilix conserve vos identifiants client et d’abonnement Stripe, l’état et les dates de l’abonnement.' },
  { chemin: '/en/payment-methods', phrase: 'For this payment, Veilix keeps your Stripe customer and subscription identifiers, and the status and dates of the subscription.' },
]) {
  test(`${chemin} : les données conservées sont celles de la page Transparence`, async ({ page }) => {
    await page.goto(chemin)
    await expect(page.locator('main')).toContainText(phrase)
  })
}
