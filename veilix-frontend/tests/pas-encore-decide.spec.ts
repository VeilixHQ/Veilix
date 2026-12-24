import type { Page } from '@playwright/test'
import { test, expect, settle, horizontalOverflow, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const JETON = '12.0123456789abcdef0123456789abcdef'

async function avantOuverture(page: Page) {
  await page.route(`${API_ORIGIN}/beta/status**`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ signup_open: false, phase: 'beta', spots_left: null }) }))
}

for (const [chemin, langue] of [['/pricing', 'fr'], ['/pas-encore-decide', 'fr'], ['/en/pricing', 'en'], ['/en/not-decided-yet', 'en']] as const) {
  test(`${chemin} propose les trois messages et demande une confirmation`, async ({ page, api, pageErrors }) => {
    const fr = langue === 'fr'
    await page.goto(chemin)
    await settle(page)
    const envoyer = page.getByRole('button', { name: fr ? 'Recevoir' : 'Subscribe', exact: true })
    await expect(envoyer).toBeDisabled()
    await page.getByRole('textbox', { name: fr ? 'Votre adresse e-mail' : 'Your email address' }).fill('lea@exemple.fr')
    await page.getByRole('checkbox', { name: fr ? /J’accepte de recevoir trois e-mails/ : /I agree to receive three emails/ }).check()
    await envoyer.click()
    await expect(page.getByText(fr ? 'Vérifiez votre boîte de réception' : 'Check your inbox')).toBeVisible()
    expect(api.calls.find(c => c.path === '/interest/signup')?.body).toEqual({ email: 'lea@exemple.fr', consent: true, website: null })
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    expect(pageErrors).toEqual([])
  })
}

test('avant l’ouverture, les tarifs ne proposent rien et la page renvoie vers la liste d’attente', async ({ page, api }) => {
  void api
  await avantOuverture(page)
  await page.goto('/pricing')
  await settle(page)
  await expect(page.getByRole('heading', { name: 'Pas encore décidé' })).toHaveCount(0)
  await page.goto('/pas-encore-decide')
  await settle(page)
  await expect(page.getByRole('textbox', { name: 'Votre adresse e-mail' })).toHaveCount(0)
  await expect(page.locator('main').getByRole('link', { name: 'Me prévenir le 5 janvier' })).toHaveAttribute('href', '/beta')
})

test('le lien reçu par e-mail confirme après un clic, et le jeton quitte l’adresse', async ({ page, api }) => {
  await page.goto(`/pas-encore-decide#inscription=${JETON}`)
  await settle(page)
  await expect.poll(() => page.url()).not.toContain('0123456789abcdef')
  expect(api.calls.some(c => c.path === '/interest/confirm')).toBe(false)
  await page.getByRole('button', { name: 'Confirmer mon adresse' }).click()
  await expect(page.getByText('Adresse confirmée')).toBeVisible()
  expect(api.calls.find(c => c.path === '/interest/confirm')?.body).toEqual({ token: JETON })
})

test('le lien de retrait efface l’adresse après un clic', async ({ page, api }) => {
  await page.goto(`/pas-encore-decide#retrait=${JETON}`)
  await settle(page)
  await page.getByRole('button', { name: 'Effacer mon adresse' }).click()
  await expect(page.getByText('C’est arrêté')).toBeVisible()
  expect(api.calls.find(c => c.path === '/interest/leave')?.body).toEqual({ token: JETON })
})

test('un lien expiré laisse redemander un message, une panne ne fait pas croire au retrait', async ({ page, api }) => {
  await page.route(`${API_ORIGIN}/interest/confirm`, route => route.fulfill({ status: 404, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'expiré' }) }))
  await page.goto(`/pas-encore-decide#inscription=${JETON}`)
  await settle(page)
  await page.getByRole('button', { name: 'Confirmer mon adresse' }).click()
  await expect(page.locator('main').getByRole('alert')).toContainText('invalide ou a expiré')
  await expect(page.getByRole('textbox', { name: 'Votre adresse e-mail' })).toBeVisible()
  api.failures.set('/interest/leave', 1)
  await page.goto('/robots.txt')
  await page.goto(`/pas-encore-decide#retrait=${JETON}`)
  await settle(page)
  await page.getByRole('button', { name: 'Effacer mon adresse' }).click()
  await expect(page.locator('main').getByRole('alert')).toHaveText('Serveur inaccessible. Réessayez plus tard.')
  await page.getByRole('button', { name: 'Effacer mon adresse' }).click()
  await expect(page.getByText('C’est arrêté')).toBeVisible()
})

test('la page n’est pas proposée aux moteurs de recherche', async ({ request }) => {
  for (const chemin of ['/pas-encore-decide', '/en/not-decided-yet']) {
    expect(await (await request.get(chemin)).text()).toMatch(/<meta name="robots" content="noindex, follow"/)
  }
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('pas-encore-decide')
})
