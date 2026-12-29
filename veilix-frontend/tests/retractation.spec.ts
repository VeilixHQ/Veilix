import { test, expect, settle, signIn, horizontalOverflow } from './fixtures'
import type { ApiState } from './fixtures'
import type { Page } from '@playwright/test'

const CHEMIN = '/billing/retractation'
const DEMANDE = '/billing/retractation/demande'

async function repondre(page: Page, methode: string, statut: number, corps: unknown, chemin = CHEMIN) {
  await page.route(url => url.pathname === chemin, async route => {
    if (route.request().method() !== methode) return route.fallback()
    await route.fulfill({ status: statut, json: corps, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
  })
}

function envois(api: ApiState, chemin: string) {
  return api.calls.filter(appel => appel.path === chemin && appel.method === 'POST')
}

async function declarer(page: Page) {
  await page.getByLabel('Nom et prénom').fill('Camille Martin')
  await page.getByLabel('E-mail pour recevoir l’accusé de réception').fill('camille@exemple.fr')
}

test('avec une clé, le contrat est affiché puis la rétractation est confirmée', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/retractation')
  const contrat = page.locator('.doc-card').filter({ hasText: 'Votre contrat' })
  await expect(contrat).toContainText('Pro annuel')
  await expect(contrat).toContainText('5 janvier 2027')
  await expect(contrat).toContainText('2 février 2027')
  await expect(contrat).toContainText('36,00')
  await expect(page.getByText('vos alias ne transfèrent plus vos e-mails')).toBeVisible()
  await declarer(page)
  expect(envois(api, CHEMIN)).toHaveLength(0)
  await page.getByRole('button', { name: 'Confirmer la rétractation' }).click()
  await expect(page.getByText('Votre rétractation est enregistrée')).toBeVisible()
  expect(envois(api, CHEMIN).map(appel => appel.body)).toEqual([{ name: 'Camille Martin', email: 'camille@exemple.fr' }])
  const accuse = page.locator('.doc-card')
  await expect(accuse).toContainText('Camille Martin')
  await expect(accuse).toContainText('20 janvier 2027')
  await expect(accuse).toContainText('10:30')
  await expect(accuse).toContainText('Un accusé de réception vient d’être envoyé à camille@exemple.fr.')
  await expect(page.getByRole('button', { name: 'Confirmer la rétractation' })).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('l’accusé se télécharge avec le contenu, la date et l’heure', async ({ page, api }) => {
  void api
  await repondre(page, 'POST', 200, { status: 'done', submitted_at: '2027-01-20T09:30:00Z', refunded: 3600, currency: 'eur', receipt_sent: false })
  await signIn(page)
  await page.goto('/retractation')
  await declarer(page)
  await page.getByRole('button', { name: 'Confirmer la rétractation' }).click()
  await expect(page.getByText('L’accusé de réception n’a pas pu être envoyé par e-mail.')).toBeVisible()
  const attente = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger l’accusé' }).click()
  const fichier = await attente
  expect(fichier.suggestedFilename()).toBe('veilix-retractation-2027-01-20.txt')
  const morceaux: Buffer[] = []
  for await (const morceau of await fichier.createReadStream()) morceaux.push(morceau as Buffer)
  const texte = Buffer.concat(morceaux).toString('utf8')
  for (const attendu of ['Camille Martin', 'camille@exemple.fr', 'Pro annuel', '20 janvier 2027', '10:30', '36,00']) expect(texte).toContain(attendu)
})

test('sans clé, la demande passe par le formulaire', async ({ page, api, pageErrors }) => {
  await page.goto('/retractation')
  await declarer(page)
  await page.getByLabel('E-mail utilisé pour le paiement').fill('paiement@exemple.fr')
  await page.getByLabel('Offre').selectOption('pro-mensuel')
  await page.getByLabel('Souscrit le').fill('2026-12-10')
  await page.getByRole('button', { name: 'Confirmer la rétractation' }).click()
  await expect(page.getByText('Votre rétractation est reçue')).toBeVisible()
  expect(api.calls.filter(appel => appel.path === CHEMIN)).toHaveLength(0)
  expect(envois(api, DEMANDE).map(appel => appel.body)).toEqual([{ name: 'Camille Martin', email: 'camille@exemple.fr', payment_email: 'paiement@exemple.fr', offer: 'pro-mensuel', subscribed_on: '2026-12-10' }])
  expect(pageErrors).toEqual([])
})

test('hors délai, la page donne la date et renvoie vers la résiliation', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', 200, { eligible: false, reason: 'expired', offer: 'pro-annuel', subscribed_on: '2027-01-05', last_day: '2027-02-02', refundable: 0, currency: 'eur' })
  await signIn(page)
  await page.goto('/retractation')
  await expect(page.getByText('Il a pris fin le 2 février 2027.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ouvrir mes paramètres' })).toHaveAttribute('href', '/settings')
  await expect(page.getByRole('button', { name: 'Confirmer la rétractation' })).toHaveCount(0)
})

test('une panne pendant la vérification laisse le formulaire disponible', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', 502, { detail: 'panne' })
  await signIn(page)
  await page.goto('/retractation')
  await expect(page.getByText('Votre abonnement n’a pas pu être vérifié')).toBeVisible()
  await expect(page.getByLabel('E-mail utilisé pour le paiement')).toBeVisible()
})

test('un envoi en échec garde la saisie et peut être relancé', async ({ page, api }) => {
  api.failures.set(DEMANDE, 1)
  await page.goto('/retractation')
  await declarer(page)
  await page.getByLabel('E-mail utilisé pour le paiement').fill('paiement@exemple.fr')
  await page.getByLabel('Offre').selectOption('pack')
  await page.getByLabel('Souscrit le').fill('2026-12-10')
  await page.getByRole('button', { name: 'Confirmer la rétractation' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Votre demande n’a pas été envoyée.' })).toBeVisible()
  await expect(page.getByLabel('Nom et prénom')).toHaveValue('Camille Martin')
  await page.getByRole('button', { name: 'Confirmer la rétractation' }).click()
  await expect(page.getByText('Votre rétractation est reçue')).toBeVisible()
})

test('la page existe en anglais et reste dans l’écran', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/retractation')
  await settle(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Withdraw from the contract')
  await expect(page.getByRole('button', { name: 'Confirm withdrawal' })).toBeVisible()
  await expect(page.locator('.doc-card').first()).toContainText('€36.00')
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  expect(pageErrors).toEqual([])
})

test('le lien est présent en bas du site, au paiement et dans les paramètres', async ({ page, api }) => {
  void api
  await page.goto('/')
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Renoncer au contrat ici' })).toHaveAttribute('href', '/retractation')
  await repondre(page, 'GET', 200, { open: true, subscription_status: 'trialing', period_end: null, can_manage: true, publishable_key: 'pk_test_veilix' }, '/billing/status')
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await expect(page.locator('main').getByRole('link', { name: 'Renoncer au contrat ici' })).toHaveAttribute('href', '/retractation')
  await repondre(page, 'GET', 200, { open: true, subscription_status: null, period_end: null, can_manage: false, publishable_key: 'pk_test_veilix' }, '/billing/status')
  await page.goto('/paiement?offre=pro-annuel')
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Renoncer au contrat ici' })).toBeVisible()
  await expect(page.locator('main').getByRole('link', { name: /Renoncer au contrat ici/ }).first()).toHaveAttribute('href', '/retractation')
})

test('un abonnement déjà terminé est annoncé sans proposer d’envoi', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', 200, { eligible: false, reason: 'ended', offer: null, subscribed_on: null, last_day: null, refundable: 0, currency: null })
  await signIn(page)
  await page.goto('/retractation')
  await expect(page.getByText('Cet abonnement est déjà terminé')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmer la rétractation' })).toHaveCount(0)
})

test('une rétractation confiée à l’équipe est annoncée sans nouvel envoi possible', async ({ page, api, pageErrors }) => {
  await repondre(page, 'GET', 200, { eligible: false, reason: 'received', offer: null, subscribed_on: null, last_day: null, refundable: 0, currency: null })
  await signIn(page)
  await page.goto('/retractation')
  await expect(page.getByText('Votre rétractation est déjà reçue')).toBeVisible()
  await expect(page.getByText('au plus tard 14 jours après son envoi')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmer la rétractation' })).toHaveCount(0)
  expect(envois(api, CHEMIN)).toHaveLength(0)
  expect(pageErrors).toEqual([])
})

test('un second envoi déjà reçu est expliqué sans message d’erreur', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/retractation')
  await declarer(page)
  await repondre(page, 'POST', 409, { detail: 'déjà reçue' })
  await page.evaluate(() => {
    const vus: string[] = []
    Object.assign(window, { alertesVues: vus })
    new MutationObserver(() => document.querySelectorAll('main [role="alert"]').forEach(alerte => vus.push(alerte.textContent ?? ''))).observe(document.body, { childList: true, subtree: true })
  })
  await repondre(page, 'GET', 200, { eligible: false, reason: 'received', offer: null, subscribed_on: null, last_day: null, refundable: 0, currency: null })
  await page.getByRole('button', { name: 'Confirmer la rétractation' }).click()
  await expect(page.getByText('Votre rétractation est déjà reçue')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { alertesVues: string[] }).alertesVues)).toEqual([])
  await expect(page.getByRole('button', { name: 'Confirmer la rétractation' })).toHaveCount(0)
})

test('une réponse perdue n’est pas annoncée comme un échec', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/retractation')
  await declarer(page)
  await page.route(url => url.pathname === CHEMIN, route => route.request().method() === 'POST' ? route.abort() : route.fallback())
  await page.getByRole('button', { name: 'Confirmer la rétractation' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'votre demande est peut-être déjà traitée' })).toBeVisible()
})
