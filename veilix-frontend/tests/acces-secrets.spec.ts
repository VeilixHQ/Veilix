import type { Page } from '@playwright/test'
import { test, expect, settle } from './fixtures'

async function startSignup(page: Page, shared = false) {
  if (shared) {
    await page.goto('/robots.txt')
    await page.evaluate(() => window.localStorage.setItem('veilix_device', 'shared'))
  }
  await page.goto('/access?mode=new')
  await settle(page)
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  const more = page.getByRole('button', { name: /Autres options/ })
  if (await more.isVisible()) await more.click()
}

test.describe('phrase de 12 mots', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('les mots ne sont dans la page qu’après le clic sur Afficher', async ({ page, api }) => {
    void api
    await startSignup(page)
    await page.getByRole('button', { name: /Phrase de 12 mots/ }).click()
    const hidden = await page.locator('.seed__grid').textContent() ?? ''
    await page.locator('.seed__reveal').click()
    const words = await page.locator('.seed__text').allTextContents()
    expect(words).toHaveLength(12)
    for (const word of words) expect(word).toMatch(/^[a-z]+$/)
    for (const word of words) expect(hidden).not.toContain(word)
  })

  test('la phrase copiée quitte le presse-papiers après une minute', async ({ page, api }) => {
    void api
    await page.clock.install()
    await startSignup(page)
    await page.getByRole('button', { name: /Phrase de 12 mots/ }).click()
    await page.locator('.seed__reveal').click()
    const phrase = (await page.locator('.seed__text').allTextContents()).join(' ')
    await page.getByRole('button', { name: /Copier/ }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(phrase)
    await page.clock.runFor(61 * 1000)
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('')
  })

  test('sur un appareil partagé, la phrase ne se copie pas', async ({ page, api }) => {
    void api
    await startSignup(page, true)
    await page.getByRole('button', { name: /Phrase de 12 mots/ }).click()
    await page.locator('.seed__reveal').click()
    await expect(page.locator('.seed__text')).toHaveCount(12)
    await expect(page.getByRole('button', { name: /Copier/ })).toHaveCount(0)
    await expect(page.getByText('Sur un appareil partagé, la copie est désactivée')).toBeVisible()
  })
})

test('sur un appareil partagé, l’étape du fichier prévient qu’il reste sur l’ordinateur', async ({ page, api }) => {
  void api
  await startSignup(page, true)
  await page.getByRole('button', { name: /Fichier de récupération/ }).click()
  await expect(page.getByText(/Cet appareil est déclaré partagé\u00a0: le fichier sera enregistré dans ses téléchargements/)).toBeVisible()
})
