import type { Page } from '@playwright/test'
import { test, expect, settle, signIn, horizontalOverflow, API_ORIGIN } from './fixtures'
import { PAGE_CTA } from '../lib/content/cta'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0'

async function inscriptions(page: Page, ouvertes: boolean) {
  await page.route(`${API_ORIGIN}/beta/status**`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ signup_open: ouvertes, phase: ouvertes ? null : 'beta', spots_left: null }) }))
}

for (const [chemin, textes] of Object.entries(PAGE_CTA)) {
  test(`${chemin} se termine par une seule prochaine étape`, async ({ page, api, pageErrors }) => {
    void api
    await inscriptions(page, true)
    await page.goto(chemin)
    await settle(page)
    const bloc = page.locator('.page-cta')
    await expect(bloc).toHaveCount(1)
    await expect(bloc).toContainText(textes.fr.title)
    const lien = bloc.getByRole('link')
    await expect(lien).toHaveCount(1)
    if (textes.fr.target === 'start') await expect(lien).toHaveAttribute('href', '/access?mode=new')
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    expect(pageErrors).toEqual([])
  })
}

test('avant l’ouverture, le bouton des pages mène à la liste d’attente', async ({ page, api }) => {
  void api
  await inscriptions(page, false)
  const [chemin] = Object.entries(PAGE_CTA).find(([, textes]) => textes.fr.target === 'start')!
  await page.goto(chemin)
  await settle(page)
  await expect(page.locator('.page-cta').getByRole('link')).toHaveAttribute('href', '/beta')
})

test.describe('dans le navigateur d’une application', () => {
  test.use({ userAgent: INSTAGRAM, permissions: [] })

  test('la page d’accès propose de copier le lien pour l’ouvrir ailleurs', async ({ page, api, pageErrors }) => {
    void api
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (texte: string) => { (window as unknown as { copie: string }).copie = texte } } })
    })
    await page.goto('/access?mode=new&ref=instagram')
    await settle(page)
    const avis = page.locator('.access-inapp')
    await expect(avis).toContainText('Ouvrez Veilix dans Safari ou Chrome')
    await avis.getByRole('button', { name: 'Copier le lien' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { copie: string }).copie)).toMatch(/^http:\/\/[^/]+\/access\?mode=new&ref=instagram$/)
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    expect(pageErrors).toEqual([])
  })
})

test('dans un navigateur ordinaire, la page d’accès n’affiche pas cet avis', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=new')
  await settle(page)
  await expect(page.locator('.access-inapp')).toHaveCount(0)
})

test('l’inscription annonce ses trois étapes et ce qui est payé aujourd’hui', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/access?mode=new')
  await settle(page)
  const etapes = page.getByRole('list', { name: 'Les trois étapes' }).getByRole('listitem')
  await expect(etapes).toHaveCount(3)
  await expect(etapes.nth(2)).toContainText('0\u00a0€ aujourd’hui.')
  await page.goto('/access?mode=new&plan=pack')
  await settle(page)
  await expect(etapes.nth(2)).toContainText('49\u00a0€ pour un an.')
  await expect(page.locator('footer').getByRole('link', { name: 'Blog' })).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('un nouveau client voit son premier alias à créer avant toute demande d’avis', async ({ page, api, pageErrors }) => {
  await signIn(page)
  api.aliases = []
  await page.goto('/dashboard')
  await expect(page.getByRole('button', { name: 'Créer mon premier alias' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Donner mon retour' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Créer mon premier alias' }).click()
  await expect(page.getByText('Donner l’alias au site qui vous écrit le plus')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Donner mon retour' })).toBeVisible()
  expect(pageErrors).toEqual([])
})

for (const [cas, retour, suivi, chemin] of [
  ['suspendu faute d’avis', 403, { phase: 'private', feedback_due_at: '2026-12-20T00:00:00Z', overdue: true, reminded: true, suspended_for_feedback: true }, '/dashboard'],
  ['venu du lien reçu par e-mail', 200, { phase: 'private', feedback_due_at: '2027-01-02T00:00:00Z', overdue: false }, '/dashboard?retour=1'],
] as const) {
  test(`un testeur sans alias et ${cas} peut toujours donner son avis`, async ({ page, api }) => {
    api.aliases = []
    await page.route(`${API_ORIGIN}/alias`, route => route.fulfill({ status: retour, headers: CORS, contentType: 'application/json', body: JSON.stringify(retour === 200 ? [] : { detail: 'Clé suspendue' }) }))
    await page.route(`${API_ORIGIN}/beta/me**`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(suivi) }))
    await signIn(page)
    await page.goto(chemin)
    if (chemin === '/dashboard') await page.getByRole('button', { name: 'Donner mon retour' }).click()
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Envoyer' })).toBeVisible()
  })
}
