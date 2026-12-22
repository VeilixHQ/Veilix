import { test, expect } from './fixtures'

const PAGES = [
  { path: '/conditions-utilisation#cgv', titre: '11. Médiation de la consommation', texte: 'après nous avoir sollicités et à défaut de réponse vous satisfaisant, vous avez la possibilité de recourir gratuitement à une procédure de médiation de la consommation' },
  { path: '/mentions-legales', titre: '5. Médiation de la consommation', texte: 'après nous avoir sollicités et à défaut de réponse vous satisfaisant, vous avez la possibilité de recourir gratuitement à une procédure de médiation de la consommation' },
  { path: '/en/terms#cgv', titre: '11. Consumer mediation', texte: 'you may use a consumer mediation procedure free of charge' },
  { path: '/en/legal-notice', titre: '5. Consumer mediation', texte: 'you may use a consumer mediation procedure free of charge' },
]

for (const { path, titre, texte } of PAGES) {
  test(`${path} indique le médiateur de la consommation et ses coordonnées`, async ({ page, api, pageErrors }) => {
    void api
    await page.goto(path)
    const main = page.locator('main')
    await expect(main.getByRole('heading', { name: titre })).toBeVisible()
    await expect(main).toContainText(texte)
    await expect(main).toContainText('CM2C')
    await expect(main).toContainText('49 rue de Ponthieu')
    await expect(main).toContainText('75008 Paris')
    await expect(main.getByRole('link', { name: /cm2c\.net\/declarer-un-litige/ })).toHaveAttribute('href', 'https://www.cm2c.net/declarer-un-litige.php')
    await expect(main.getByRole('link', { name: 'litiges@cm2c.net' })).toHaveAttribute('href', 'mailto:litiges@cm2c.net')
    await expect(main.getByRole('link', { name: '01 89 47 00 14' })).toHaveAttribute('href', 'tel:+33189470014')
    expect(pageErrors).toEqual([])
  })
}
