import type { Page } from '@playwright/test'
import { test, expect, signIn, horizontalOverflow, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const VERS_PACK = { current: 'pro-annuel', target: 'pack', scheduled: false, blocked: null, price: 4900, credit: 1800, due: 3100, currency: 'eur', effective_on: null, next_charge_on: '2028-01-10', ends_trial: false, resumes: false, seat: null }
const VERS_PRO = { current: 'pack', target: 'pro-annuel', scheduled: false, blocked: null, price: 3600, credit: 0, due: 0, currency: 'eur', effective_on: '2028-01-10', next_charge_on: '2028-01-10', ends_trial: false, resumes: false, seat: 80 }
const AU_PACK = { ...VERS_PRO, seat: 38 }

type Envoi = { target: string; amount: number }

async function servir(page: Page, chemin: string, corps: unknown, statut = 200) {
  await page.route(`${API_ORIGIN}${chemin}`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: statut, headers: CORS, contentType: 'application/json', body: JSON.stringify(corps) }))
}

async function servirChangement(page: Page, etats: object[], reponses: { statut?: number; corps: object }[]) {
  const envois: Envoi[] = []
  let lectures = 0
  await page.route(`${API_ORIGIN}/billing/changement`, route => {
    const methode = route.request().method()
    if (methode === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (methode === 'GET') return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(etats[Math.min(lectures++, etats.length - 1)]) })
    const reponse = reponses[Math.min(envois.length, reponses.length - 1)]
    envois.push(route.request().postDataJSON())
    return route.fulfill({ status: reponse.statut ?? 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(reponse.corps) })
  })
  return envois
}

async function abonne(page: Page) {
  await servir(page, '/billing/status', { open: true, subscription_status: 'active', period_end: '2028-01-10T09:00:00', can_manage: true, publishable_key: 'pk_test_veilix' })
}

async function servirVerification(page: Page, resultat: object) {
  await page.route('https://js.stripe.com/**', route => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: `window.Stripe = function () { return { _registerWrapper: function () {}, handleNextAction: function (demande) { window.__verification = demande; return Promise.resolve(${JSON.stringify(resultat)}) } } }`,
  }))
}

test('le client voit ce qui est déduit, paie le reste et passe au Pack', async ({ page, api, pageErrors }) => {
  void api
  const envois = await servirChangement(page, [VERS_PACK, AU_PACK], [{ corps: { status: 'done' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Passer au Pack de lancement')
  const lignes = page.locator('.pay-lines')
  await expect(lignes).toContainText('49 €')
  await expect(lignes).toContainText('−18 €')
  await expect(lignes.locator('.pay-line--total')).toContainText('31 €')
  await expect(page.locator('main')).toContainText('Prochain prélèvement de 49 € le 10 janvier 2028')
  await expect(page.locator('main').getByRole('link', { name: /conditions générales/ })).toBeVisible()
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  const bouton = page.getByRole('button', { name: 'Payer 31 €', exact: true })
  await bouton.dblclick()
  await expect(page.getByText('Vous êtes passé au Pack de lancement.')).toBeVisible()
  await expect(page.locator('main')).toContainText('n° 38')
  await expect(page.getByRole('link', { name: 'Ouvrir mon espace' })).toHaveAttribute('href', '/dashboard')
  expect(envois).toEqual([{ target: 'pack', amount: 3100 }])
  expect(pageErrors).toEqual([])
})

test('une carte refusée laisse l’offre Pro et propose de changer de carte', async ({ page, api }) => {
  void api
  await servirChangement(page, [VERS_PACK], [{ corps: { status: 'refused' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await page.getByRole('button', { name: 'Payer 31 €', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Le paiement a été refusé.' })).toContainText('Votre offre Pro ne change pas')
  await expect(page.getByRole('button', { name: 'Changer de carte' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Payer 31 €', exact: true })).toBeEnabled()
})

test('la vérification de la banque se fait sur place, puis le Pack s’active', async ({ page, api, pageErrors }) => {
  void api
  await servirVerification(page, { paymentIntent: { status: 'succeeded' } })
  await servirChangement(page, [VERS_PACK, VERS_PACK, AU_PACK], [{ corps: { status: 'action', client_secret: 'pi_1_secret_2', publishable_key: 'pk_test_veilix' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await page.getByRole('button', { name: 'Payer 31 €', exact: true }).click()
  await expect(page.getByText('Vous êtes passé au Pack de lancement.')).toBeVisible({ timeout: 8000 })
  expect(await page.evaluate(() => (window as unknown as { __verification: unknown }).__verification)).toEqual({ clientSecret: 'pi_1_secret_2' })
  expect(pageErrors).toEqual([])
})

test('une vérification abandonnée ne change rien', async ({ page, api }) => {
  void api
  await servirVerification(page, { error: { message: 'Authentification échouée.' } })
  await servirChangement(page, [VERS_PACK], [{ corps: { status: 'action', client_secret: 'pi_1_secret_2', publishable_key: 'pk_test_veilix' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await page.getByRole('button', { name: 'Payer 31 €', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'La vérification n’a pas abouti.' })).toContainText('Rien n’a été prélevé')
  await expect(page.getByRole('button', { name: 'Payer 31 €', exact: true })).toBeEnabled()
})

test('un montant recalculé est montré avant tout prélèvement', async ({ page, api }) => {
  void api
  const envois = await servirChangement(page, [VERS_PACK, { ...VERS_PACK, credit: 1799, due: 3101 }, AU_PACK], [{ statut: 409, corps: { detail: 'AMOUNT_CHANGED' } }, { corps: { status: 'done' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await page.getByRole('button', { name: 'Payer 31 €', exact: true }).click()
  await expect(page.getByText('Le montant vient d’être recalculé.')).toBeVisible()
  await page.getByRole('button', { name: 'Payer 31,01 €', exact: true }).click()
  await expect(page.getByText('Vous êtes passé au Pack de lancement.')).toBeVisible()
  expect(envois.map(envoi => envoi.amount)).toEqual([3100, 3101])
})

test('pendant l’essai, la page dit que l’essai gratuit s’arrête', async ({ page, api }) => {
  void api
  await servirChangement(page, [{ ...VERS_PACK, credit: 0, due: 4900, ends_trial: true, resumes: true }], [{ corps: { status: 'done' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.locator('main')).toContainText('Votre essai gratuit s’arrête aujourd’hui')
  await expect(page.locator('main')).toContainText('La résiliation que vous aviez prévue est annulée')
  await expect(page.locator('.pay-lines')).not.toContainText('−')
})

test('un testeur garde sa période offerte', async ({ page, api }) => {
  void api
  await servirChangement(page, [{ ...VERS_PACK, credit: 0, due: 0, next_charge_on: '2027-05-02', seat: 7 }], [{ corps: { status: 'done' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.locator('.pay-line--total')).toContainText('0 €')
  await expect(page.locator('main')).toContainText('Premier prélèvement de 49 € le 2 mai 2027')
  await expect(page.getByRole('button', { name: 'Passer au Pack et payer 49 € le 2 mai 2027' })).toBeEnabled()
})

test('revenir au Pro garde le Pack jusqu’à l’échéance et la place ensuite', async ({ page, api, pageErrors }) => {
  void api
  const envois = await servirChangement(page, [VERS_PRO, { ...VERS_PRO, scheduled: true }], [{ corps: { status: 'done' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Passer à l’offre Pro')
  const principal = page.locator('main')
  await expect(principal).toContainText('Vous gardez le Pack de lancement jusqu’au 10 janvier 2028')
  await expect(principal).toContainText('100 alias actifs')
  await expect(principal).toContainText('PGP')
  await expect(principal).toContainText('Votre place n° 80 reste à vous')
  await expect(principal).not.toContainText('domaines')
  await expect(page.locator('.pay-line--total')).toContainText('0 €')
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'Passer à Pro le 10 janvier 2028' }).click()
  await expect(page.getByText('Votre passage à Pro est prévu le 10 janvier 2028.')).toBeVisible()
  expect(envois).toEqual([{ target: 'pro-annuel', amount: 0 }])
  expect(pageErrors).toEqual([])
})

test('un retour au Pro déjà prévu s’annule en un clic', async ({ page, api }) => {
  void api
  const envois = await servirChangement(page, [{ ...VERS_PRO, scheduled: true }, VERS_PRO], [{ corps: { status: 'done' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Passage à Pro prévu')
  await page.getByRole('button', { name: 'Garder le Pack de lancement' }).click()
  await expect(page.getByText('Vous gardez le Pack de lancement.', { exact: true })).toBeVisible()
  expect(envois).toEqual([{ target: 'pack', amount: 0 }])
})

for (const [motif, message, sortie] of [
  ['sold_out', 'Le Pack de lancement est épuisé.', 'link'],
  ['settle', 'Un paiement est en attente.', 'button'],
] as const) {
  test(`changement impossible (${motif}) : la raison est dite, sans bouton de paiement`, async ({ page, api }) => {
    void api
    await servirChangement(page, [{ ...VERS_PACK, credit: 0, due: 0, next_charge_on: null, blocked: motif }], [{ corps: {} }])
    await signIn(page)
    await page.goto('/paiement/offre')
    await expect(page.getByText(message)).toBeVisible()
    await expect(page.getByRole('button', { name: /Payer|passer au Pack/i })).toHaveCount(0)
    await expect(page.locator('main').getByRole(sortie, { name: sortie === 'link' ? 'Retour à mon abonnement' : 'Changer de carte' })).toBeVisible()
  })
}

test('sans abonnement, la page renvoie vers les offres', async ({ page, api }) => {
  void api
  await servirChangement(page, [{ ...VERS_PACK, current: null, target: null }], [{ corps: {} }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page).toHaveURL(/\/pricing$/)
})

test('une panne se dit et se réessaie', async ({ page, api }) => {
  void api
  let panne = true
  await page.route(`${API_ORIGIN}/billing/changement`, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    return panne
      ? route.fulfill({ status: 502, headers: CORS, contentType: 'application/json', body: '{"detail":"x"}' })
      : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(VERS_PACK) })
  })
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.getByRole('alert').filter({ hasText: 'indisponible' })).toBeVisible()
  panne = false
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('button', { name: 'Payer 31 €', exact: true })).toBeVisible()
})

test('en anglais, aucun texte français ne reste', async ({ page, api }) => {
  void api
  await servirChangement(page, [VERS_PACK], [{ corps: { status: 'refused' } }])
  await page.addInitScript(() => localStorage.setItem('veilix_lang', 'en'))
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Switch to the Launch pack')
  await page.getByRole('button', { name: 'Pay €31', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'The payment was declined.' })).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/Votre|Payer|prélèvement|aujourd’hui/)
})

for (const [offre, etat, lien] of [
  ['Pro', VERS_PACK, 'Passer au Pack de lancement'],
  ['Pack', VERS_PRO, 'Passer à l’offre Pro'],
  ['retour prévu', { ...VERS_PRO, scheduled: true }, 'Garder le Pack de lancement'],
] as const) {
  test(`les paramètres proposent le changement : ${offre}`, async ({ page, api, pageErrors }) => {
    void api
    await abonne(page)
    await servirChangement(page, [etat], [{ corps: {} }])
    await signIn(page)
    await page.goto('/settings?onglet=abonnement')
    await expect(page.locator('main').getByRole('link', { name: lien })).toHaveAttribute('href', '/paiement/offre')
    if (etat.scheduled) await expect(page.locator('main')).toContainText('Passage à Pro prévu le 10 janvier 2028')
    await page.locator('main').getByRole('link', { name: lien }).click()
    await expect(page).toHaveURL(/\/paiement\/offre$/)
    expect(await page.evaluate(() => performance.getEntriesByType('navigation')[0].name)).toMatch(/\/paiement\/offre$/)
    expect(pageErrors).toEqual([])
  })
}

test('la page des tarifs propose le passage au Pack à un client Pro', async ({ page, api }) => {
  void api
  await abonne(page)
  await servirChangement(page, [VERS_PACK], [{ corps: {} }])
  await signIn(page)
  await page.goto('/pricing')
  await expect(page.locator('.plan[data-highlight]').getByRole('link', { name: 'Passer au Pack de lancement' })).toHaveAttribute('href', '/paiement/offre')
  await expect(page.locator('.plan:not([data-highlight])').getByRole('link')).toHaveCount(0)
})

test('la page des tarifs propose le retour au Pro à un client du Pack', async ({ page, api }) => {
  void api
  await abonne(page)
  await servirChangement(page, [VERS_PRO], [{ corps: {} }])
  await signIn(page)
  await page.goto('/pricing')
  await expect(page.locator('.plan:not([data-highlight])').getByRole('link', { name: 'Passer à l’offre Pro' })).toHaveAttribute('href', '/paiement/offre')
  await expect(page.locator('.plan[data-highlight]').getByRole('link')).toHaveCount(0)
})

test('la page de paiement oriente un abonné vers le changement d’offre', async ({ page, api }) => {
  void api
  await abonne(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await expect(page.locator('main').getByRole('link', { name: 'Changer d’offre' })).toHaveAttribute('href', '/paiement/offre')
})

test('les conditions expliquent les deux sens du changement', async ({ page, api }) => {
  void api
  await page.goto('/conditions-utilisation#cgv')
  await expect(page.locator('main')).toContainText('Passer de Pro au Pack de lancement')
  await expect(page.locator('main')).toContainText('Votre numéro d’exemplaire vous reste réservé')
  await page.goto('/en/terms#cgv')
  await expect(page.locator('main')).toContainText('Switching from Pro to the Launch pack')
})

test('si la dernière place part pendant le paiement, la page le dit et parle du remboursement', async ({ page, api }) => {
  void api
  await servirChangement(page, [VERS_PACK], [{ corps: { status: 'sold_out' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await page.getByRole('button', { name: 'Payer 31 €', exact: true }).click()
  const avis = page.getByRole('alert').filter({ hasText: 'Le dernier Pack vient d’être attribué.' })
  await expect(avis).toContainText('remboursé')
  await expect(avis.getByRole('link', { name: 'Voir les offres' })).toHaveAttribute('href', '/pricing')
  await expect(page.getByText('Vous êtes passé au Pack de lancement.')).toHaveCount(0)
})

test('la même annonce est faite après la vérification de la banque', async ({ page, api }) => {
  void api
  await servirVerification(page, { paymentIntent: { status: 'succeeded' } })
  await servirChangement(page, [VERS_PACK, VERS_PACK, { ...VERS_PACK, current: null, target: null }], [{ corps: { status: 'action', client_secret: 'pi_1_secret_2', publishable_key: 'pk_test_veilix' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await page.getByRole('button', { name: 'Payer 31 €', exact: true }).click()
  await expect(page.getByText('Le dernier Pack vient d’être attribué.')).toBeVisible({ timeout: 8000 })
})

test('garder le Pack après une résiliation dit que l’abonnement reprend', async ({ page, api }) => {
  void api
  await servirChangement(page, [{ ...VERS_PRO, scheduled: true, resumes: true }, VERS_PRO], [{ corps: { status: 'done' } }])
  await signIn(page)
  await page.goto('/paiement/offre')
  const principal = page.locator('main')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Garder le Pack de lancement')
  await expect(principal).toContainText('Votre abonnement est résilié et s’arrête le 10 janvier 2028')
  await expect(principal).toContainText('se renouvelle le 10 janvier 2028')
  await expect(principal).not.toContainText('continue avec l’offre Pro')
  await page.getByRole('button', { name: 'Garder le Pack de lancement' }).click()
  await expect(page.getByText('Vous gardez le Pack de lancement.', { exact: true })).toBeVisible()
  await expect(principal).not.toContainText('rien d’autre ne change')
})

test('les paramètres n’annoncent pas un passage à Pro quand l’abonnement est résilié', async ({ page, api }) => {
  void api
  await abonne(page)
  await servirChangement(page, [{ ...VERS_PRO, scheduled: true, resumes: true }], [{ corps: {} }])
  await signIn(page)
  await page.goto('/settings?onglet=abonnement')
  await expect(page.locator('main')).toContainText('Votre abonnement est résilié et s’arrête le 10 janvier 2028')
  await expect(page.locator('main')).not.toContainText('Passage à Pro prévu')
})

test('le retour au Pro prévient que le prix garanti prend fin', async ({ page, api }) => {
  void api
  await servirChangement(page, [VERS_PRO], [{ corps: {} }])
  await signIn(page)
  await page.goto('/paiement/offre')
  await expect(page.locator('main')).toContainText('Votre prix garanti prend fin')
  await expect(page.locator('main')).toContainText('au prix alors en vigueur')
})
