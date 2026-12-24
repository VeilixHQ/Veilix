import type { Page } from '@playwright/test'
import { test, expect, signIn, horizontalOverflow, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const PRO = { current: 'pro-annuel', target: 'pack', scheduled: false, blocked: null, price: 4900, credit: 1800, due: 3100, currency: 'eur', effective_on: null, next_charge_on: '2028-01-10', ends_trial: false, resumes: false, seat: null }
const LIEN_STRIPE = 'https://billing.stripe.com/p/session/test_resiliation'

async function repondre(page: Page, chemin: string, corps: unknown) {
  await page.route(`${API_ORIGIN}${chemin}`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(corps) }))
}

async function abonne(page: Page, changement: object = PRO, statut: string | null = 'active') {
  await repondre(page, '/billing/status', { open: true, subscription_status: statut, period_end: '2028-01-10T09:00:00', can_manage: true, publishable_key: 'pk_test_veilix' })
  await repondre(page, '/billing/changement', changement)
}

async function servirPortail(page: Page) {
  const envois: unknown[] = []
  await page.route(`${API_ORIGIN}/billing/portal`, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    envois.push(route.request().postData() ? route.request().postDataJSON() : null)
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ url: LIEN_STRIPE }) })
  })
  await page.route('https://billing.stripe.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Stripe</title>' }))
  return envois
}

test('un abonné résilie en un clic depuis les paramètres', async ({ page, api, pageErrors }) => {
  void api
  await abonne(page)
  const envois = await servirPortail(page)
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await expect(page.locator('main')).toContainText('vous gardez votre accès jusqu’à la fin de la période déjà payée')
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'Résilier mon abonnement' }).click()
  await expect(page).toHaveURL(LIEN_STRIPE)
  expect(envois).toEqual([{ cancel: true }])
  expect(pageErrors).toEqual([])
})

test('« Gérer mon abonnement » ouvre l’espace habituel', async ({ page, api }) => {
  void api
  await abonne(page)
  const envois = await servirPortail(page)
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await page.getByRole('button', { name: 'Gérer mon abonnement' }).click()
  await expect(page).toHaveURL(LIEN_STRIPE)
  expect(envois).toEqual([null])
})

test('un abonnement déjà résilié annonce sa date de fin et ne propose plus de résilier', async ({ page, api }) => {
  void api
  await abonne(page, { ...PRO, resumes: true })
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await expect(page.locator('main')).toContainText('Votre abonnement est résilié et s’arrête le 10 janvier 2028')
  await expect(page.locator('main')).not.toContainText('prochaine échéance')
  await expect(page.getByRole('button', { name: 'Gérer mon abonnement' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Résilier mon abonnement' })).toHaveCount(0)
})

test('sans abonnement en cours, rien à résilier', async ({ page, api }) => {
  void api
  await abonne(page, PRO, 'canceled')
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await expect(page.getByRole('button', { name: 'Gérer mon abonnement' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Résilier mon abonnement' })).toHaveCount(0)
})

test('le lien de résiliation est en bas de chaque page, en français et en anglais', async ({ page, api }) => {
  void api
  await page.goto('/')
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Résilier votre contrat' })).toHaveAttribute('href', '/resiliation')
  await page.goto('/en')
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Cancel your contract' })).toHaveAttribute('href', '/en/cancellation')
})

test('avec sa clé mais sans session, la page demande l’accès puis revient à l’abonnement', async ({ page, api }) => {
  void api
  await page.goto('/')
  await page.getByRole('contentinfo').getByRole('link', { name: 'Résilier votre contrat' }).click()
  await expect(page).toHaveURL(/\/resiliation$/)
  await page.getByRole('link', { name: 'Ouvrir mes paramètres' }).click()
  await expect(page).toHaveURL(/\/access\?mode=restore&retour=abonnement$/)
  await signIn(page)
  await page.goto('/access?mode=restore&retour=abonnement')
  await expect(page).toHaveURL(/\/settings\?onglet=abonnement$/)
})

test('une adresse de retour inconnue mène au tableau de bord', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/access?mode=restore&retour=https://exemple.fr')
  await expect(page).toHaveURL(/\/dashboard$/)
})

test('in English, the button and the text are translated', async ({ page, api }) => {
  void api
  await abonne(page)
  await signIn(page)
  await page.addInitScript(() => localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/settings?onglet=abonnement')
  await expect(page.getByRole('button', { name: 'Cancel my subscription' })).toBeVisible()
  await expect(page.locator('main')).toContainText('you keep your access until the end of the period already paid')
})

test('depuis un autre onglet des paramètres, le lien du bas de page mène à la résiliation', async ({ page, api }) => {
  void api
  await abonne(page)
  await signIn(page)
  await page.goto('/settings')
  await page.getByRole('tab', { name: 'Sécurité' }).click()
  await expect(page).toHaveURL(/onglet=securite$/)
  await page.getByRole('contentinfo').getByRole('link', { name: 'Résilier votre contrat' }).click()
  await page.getByRole('link', { name: 'Ouvrir mes paramètres' }).click()
  await expect(page.getByRole('button', { name: 'Résilier mon abonnement' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Abonnement' })).toHaveAttribute('aria-selected', 'true')
})

async function impaye(page: Page, statut: string | null) {
  await page.route(`${API_ORIGIN}/key/me`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: 402, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'PAYMENT_REQUIRED' }) }))
  await repondre(page, '/billing/status', { open: true, subscription_status: statut, period_end: '2028-01-10T09:00:00', can_manage: statut !== null, publishable_key: 'pk_test_veilix' })
  await repondre(page, '/billing/changement', { ...PRO, target: null, blocked: 'unpaid' })
}

for (const statut of ['unpaid', 'past_due']) {
  test(`un client dont le paiement a échoué peut aussi résilier (${statut})`, async ({ page, api }) => {
    void api
    await impaye(page, statut)
    const envois = await servirPortail(page)
    await signIn(page)
    await page.goto('/settings?onglet=abonnement')
    await expect(page.locator('main')).toContainText('votre accès est suspendu et vos alias ne transfèrent plus les messages')
    await expect(page.locator('main')).not.toContainText('prochaine échéance')
    await expect(page.locator('main')).not.toContainText('vous gardez votre accès')
    await page.getByRole('button', { name: 'Résilier mon abonnement' }).click()
    await expect(page).toHaveURL(LIEN_STRIPE)
    expect(envois).toEqual([{ cancel: true }])
  })
}

test('un client impayé déjà résilié voit la date de fin et ne résilie pas deux fois', async ({ page, api }) => {
  void api
  await impaye(page, 'unpaid')
  await repondre(page, '/billing/changement', { ...PRO, target: null, blocked: null, resumes: true })
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await expect(page.locator('main')).toContainText('Votre abonnement est résilié et s’arrête le 10 janvier 2028')
  await expect(page.locator('main')).not.toContainText('ou résiliez')
  await expect(page.getByRole('button', { name: 'Résilier mon abonnement' })).toHaveCount(0)
})

test('sans abonnement, un accès non payé mène toujours aux offres', async ({ page, api }) => {
  void api
  await impaye(page, null)
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await expect(page).toHaveURL(/\/pricing\?paiement=requis$/)
})

test('un client impayé qui ouvre un autre onglet est mené aux offres', async ({ page, api }) => {
  void api
  await impaye(page, 'unpaid')
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await page.getByRole('tab', { name: 'Sécurité' }).click()
  await expect(page).toHaveURL(/\/pricing\?paiement=requis$/)
})
