import { test, expect, settle, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function listeOuverte(page: import('@playwright/test').Page) {
  await page.route(`${API_ORIGIN}/beta/status**`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ signup_open: false, phase: 'beta', spots_left: null }) }))
}

test('l’inscription à la liste d’attente demande de confirmer depuis la boîte de réception', async ({ page, api }) => {
  await listeOuverte(page)
  await page.goto('/beta')
  await settle(page)
  await page.getByRole('textbox', { name: 'Votre adresse e-mail' }).fill('lea@exemple.fr')
  await page.getByRole('checkbox', { name: /J’accepte de recevoir un e-mail/ }).check()
  await page.getByRole('button', { name: 'Être prévenu' }).click()
  await expect(page.getByText('Vérifiez votre boîte de réception')).toBeVisible()
  await expect(page.getByText('Votre inscription ne compte qu’après un clic sur ce lien', { exact: false })).toBeVisible()
  expect(api.calls.some(call => call.path === '/launch/signup')).toBe(true)
})

test('l’adresse saisie ne part jamais dans l’URL si l’envoi est forcé hors du site', async ({ page, api }) => {
  void api
  await listeOuverte(page)
  await page.goto('/beta')
  await settle(page)
  const champ = page.getByRole('textbox', { name: 'Votre adresse e-mail' })
  await champ.fill('lea@exemple.fr')
  const [envoi] = await Promise.all([
    page.waitForRequest(request => request.isNavigationRequest()),
    champ.evaluate((input: HTMLInputElement) => input.form?.submit()),
  ])
  expect(new URL(envoi.url()).pathname).toBe('/beta')
  expect(`${decodeURIComponent(envoi.url())} ${envoi.postData() ?? ''}`).not.toContain('lea@exemple.fr')
})

test('le lien reçu par e-mail confirme l’inscription après un clic', async ({ page, api }) => {
  await listeOuverte(page)
  await page.goto('/beta?inscription=12.0123456789abcdef0123456789abcdef')
  await settle(page)
  expect(api.calls.some(call => call.path === '/launch/confirm')).toBe(false)
  await page.getByRole('button', { name: 'Confirmer mon inscription' }).click()
  await expect(page.getByText('Inscription confirmée')).toBeVisible()
  const call = api.calls.find(c => c.path === '/launch/confirm')
  expect(call?.body).toEqual({ token: '12.0123456789abcdef0123456789abcdef' })
})

test('un lien de confirmation expiré l’explique, en anglais aussi', async ({ page, api }) => {
  void api
  await listeOuverte(page)
  await page.route(`${API_ORIGIN}/launch/confirm`, route => route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 404, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'x' }) }))
  await page.goto('/robots.txt')
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/beta?inscription=12.0123456789abcdef0123456789abcdef')
  await settle(page)
  await page.getByRole('button', { name: 'Confirm my signup' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'This link is invalid or has expired.' })).toBeVisible()
})

for (const forme of ['#', '?']) {
  test(`le jeton d’inscription est lu puis retiré de l’adresse (forme ${forme})`, async ({ page, api }) => {
    await listeOuverte(page)
    await page.goto(`/beta${forme}inscription=12.0123456789abcdef0123456789abcdef`)
    await settle(page)
    await expect(page.getByRole('button', { name: 'Confirmer mon inscription' })).toBeVisible()
    await expect.poll(() => page.url()).not.toContain('0123456789abcdef')
    expect(new URL(page.url()).pathname).toBe('/beta')
    await page.getByRole('button', { name: 'Confirmer mon inscription' }).click()
    await expect(page.getByText('Inscription confirmée')).toBeVisible()
    expect(api.calls.find(c => c.path === '/launch/confirm')?.body).toEqual({ token: '12.0123456789abcdef0123456789abcdef' })
  })

  test(`le jeton de retrait est lu puis retiré de l’adresse (forme ${forme})`, async ({ page, api }) => {
    await listeOuverte(page)
    await page.goto(`/beta${forme}retrait=34.fedcba9876543210fedcba9876543210`)
    await settle(page)
    await expect.poll(() => page.url()).not.toContain('fedcba9876543210')
    await page.getByRole('button', { name: 'Effacer mon adresse' }).click()
    await expect.poll(() => api.calls.find(c => c.path === '/launch/leave')?.body).toEqual({ token: '34.fedcba9876543210fedcba9876543210' })
  })
}
