import type { Page } from '@playwright/test'
import { test, expect, settle, signIn, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function startSignup(page: Page) {
  await page.goto('/access?mode=new')
  await settle(page)
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  const more = page.getByRole('button', { name: /Autres options/ })
  if (await more.isVisible()) await more.click()
}

test('une adresse de paiement hors de Stripe n’est pas suivie', async ({ page, api }) => {
  void api
  const visited: string[] = []
  await page.context().route('https://exemple.invalid/**', route => {
    visited.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>fausse page</p>' })
  })
  await page.route(`${API_ORIGIN}/billing/checkout`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ url: 'https://exemple.invalid/paiement' }) }))
  await startSignup(page)
  await page.getByRole('button', { name: /Fichier de récupération/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^Télécharger le fichier$/ }).click()
  await download
  await page.getByRole('checkbox', { name: /J’ai rangé ce fichier en lieu sûr/ }).check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page).toHaveURL(/\/pricing\?paiement=requis/)
  expect(visited).toEqual([])
})

test('une adresse de paiement Stripe est suivie', async ({ page, api }) => {
  void api
  const visited: string[] = []
  await page.context().route('https://checkout.stripe.com/**', route => {
    visited.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>paiement</p>' })
  })
  await page.route(`${API_ORIGIN}/billing/checkout`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_test_exemple' }) }))
  await startSignup(page)
  await page.getByRole('button', { name: /Fichier de récupération/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^Télécharger le fichier$/ }).click()
  await download
  await page.getByRole('checkbox', { name: /J’ai rangé ce fichier en lieu sûr/ }).check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect.poll(() => visited).toEqual(['https://checkout.stripe.com/c/pay/cs_test_exemple'])
})

test('le portail de paiement n’ouvre qu’une adresse Stripe', async ({ page, api }) => {
  void api
  const visited: string[] = []
  await page.context().route('https://exemple.invalid/**', route => {
    visited.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>fausse page</p>' })
  })
  await page.route(`${API_ORIGIN}/billing/status`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: 'active', period_end: null, can_manage: true }) }))
  await page.route(`${API_ORIGIN}/billing/portal`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ url: 'javascript:alert(1)' }) }))
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await page.getByRole('button', { name: /Gérer/ }).click()
  await expect(page.getByText('Espace de paiement indisponible', { exact: false })).toBeVisible()
  await expect(page).toHaveURL(/\/settings/)
  expect(visited).toEqual([])
})
