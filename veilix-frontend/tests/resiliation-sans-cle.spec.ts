import type { Page } from '@playwright/test'
import { test, expect, settle, horizontalOverflow, API_ORIGIN } from './fixtures'
import type { ApiState } from './fixtures'

const DEMANDE = '/billing/resiliation/demande'
const APERCU = '/billing/resiliation/apercu'
const CONFIRMATION = '/billing/resiliation'
const LIEN = '/resiliation#t=jeton-de-test'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const CONTRAT = { state: 'active', reference: 'sub_1TestVeilix', offer: 'pack', ends_on: '2028-01-10', payment_pending: false }

async function repondre(page: Page, chemin: string, corps: unknown, statut = 200) {
  await page.route(`${API_ORIGIN}${chemin}`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: statut, headers: CORS, contentType: 'application/json', body: JSON.stringify(corps) }))
}

const envois = (api: ApiState, chemin: string) => api.calls.filter(appel => appel.path === chemin && appel.method === 'POST').map(appel => appel.body)

async function remplir(page: Page) {
  await page.getByLabel('Nom et prénom').fill('Camille Martin')
  await page.getByLabel('E-mail utilisé pour le paiement').fill('paiement@exemple.fr')
}

test('sans clé, la demande annonce un lien à confirmer, sans dire si l’abonnement existe', async ({ page, api, pageErrors }) => {
  await page.goto('/resiliation')
  await remplir(page)
  await page.getByRole('button', { name: 'Recevoir le lien de résiliation' }).click()
  await expect(page.getByText('Demande reçue, il reste une étape')).toBeVisible()
  await expect(page.getByRole('status')).toContainText('paiement@exemple.fr')
  expect(envois(api, DEMANDE)).toEqual([{ name: 'Camille Martin', payment_email: 'paiement@exemple.fr', reference: '' }])
  await expect(page.locator('form.contact-form')).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('le lien reçu montre le contrat, puis la confirmation résilie', async ({ page, api, pageErrors }) => {
  await page.goto(LIEN)
  const contrat = page.locator('.doc-card').filter({ hasText: 'Votre contrat' })
  await expect(contrat).toContainText('Pro annuel')
  await expect(contrat).toContainText('sub_1TestVeilix')
  await expect(contrat).toContainText('10 janvier 2028')
  await expect(page).toHaveURL(/\/resiliation$/)
  expect(envois(api, CONFIRMATION)).toEqual([])
  await page.getByRole('button', { name: 'Confirmer la résiliation' }).click()
  await expect(page.getByText('Votre abonnement est résilié')).toBeVisible()
  await expect(page.getByText('Il prend fin le 10 janvier 2028. Un e-mail vous le confirme.')).toBeVisible()
  expect(envois(api, CONFIRMATION)).toEqual([{ token: 'jeton-de-test' }])
  await expect(page.getByRole('button', { name: 'Confirmer la résiliation' })).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('pour un Pack, la perte de l’exemplaire et du prix est annoncée avant de confirmer', async ({ page, api }) => {
  void api
  await repondre(page, APERCU, CONTRAT)
  await page.goto(LIEN)
  await expect(page.getByText('Votre exemplaire du Pack et son prix garanti seront perdus.')).toBeVisible()
})

test('un abonnement déjà résilié ou terminé ne propose rien à confirmer', async ({ page, api }) => {
  void api
  await repondre(page, APERCU, { ...CONTRAT, state: 'ending' })
  await page.goto(LIEN)
  await expect(page.getByText('Cet abonnement est déjà résilié')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmer la résiliation' })).toHaveCount(0)
  await repondre(page, APERCU, { state: 'ended', reference: 'sub_1TestVeilix', offer: null, ends_on: null, payment_pending: false })
  await page.goto('/')
  await page.goto(LIEN)
  await expect(page.getByText('Cet abonnement est terminé')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmer la résiliation' })).toHaveCount(0)
})

for (const [detail, titre] of [['LINK_EXPIRED', 'Ce lien n’est plus valable'], ['LINK_INVALID', 'Ce lien est incomplet']]) {
  test(`un lien refusé (${detail}) laisse demander un nouveau lien`, async ({ page, api }) => {
    void api
    await repondre(page, APERCU, { detail }, 400)
    await page.goto(LIEN)
    await expect(page.getByText(titre)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Recevoir le lien de résiliation' })).toBeVisible()
  })
}

test('une panne n’annonce pas la résiliation et permet de réessayer', async ({ page, api }) => {
  await page.goto(LIEN)
  await expect(page.getByRole('button', { name: 'Confirmer la résiliation' })).toBeVisible()
  api.failures.set(CONFIRMATION, 1)
  await page.getByRole('button', { name: 'Confirmer la résiliation' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'La résiliation n’a pas pu être confirmée.' })).toBeVisible()
  await expect(page.getByText('Votre abonnement est résilié')).toHaveCount(0)
  await page.getByRole('button', { name: 'Confirmer la résiliation' }).click()
  await expect(page.getByText('Votre abonnement est résilié')).toBeVisible()
})

test('si le contrat ne peut pas être lu, le lien reste utilisable sans rouvrir l’e-mail', async ({ page, api }) => {
  api.failures.set(APERCU, 1)
  await page.goto(LIEN)
  await expect(page.getByText('Votre abonnement n’a pas pu être vérifié')).toBeVisible()
  await expect(page.locator('form.contact-form')).toHaveCount(0)
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.getByRole('button', { name: 'Confirmer la résiliation' })).toBeVisible()
  await expect(page.getByText('Votre abonnement n’a pas pu être vérifié')).toHaveCount(0)
})

test('un paiement en attente est signalé avant de confirmer', async ({ page, api }) => {
  void api
  await repondre(page, APERCU, { ...CONTRAT, payment_pending: true })
  await page.goto(LIEN)
  await expect(page.getByText('Le paiement déjà en attente peut encore être prélevé.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmer la résiliation' })).toBeVisible()
})

test('un envoi en échec garde la saisie et peut être relancé', async ({ page, api }) => {
  api.failures.set(DEMANDE, 1)
  await page.goto('/resiliation')
  await remplir(page)
  await page.getByRole('button', { name: 'Recevoir le lien de résiliation' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Votre demande n’a pas été envoyée.' })).toBeVisible()
  await expect(page.getByLabel('Nom et prénom')).toHaveValue('Camille Martin')
  await page.getByRole('button', { name: 'Recevoir le lien de résiliation' }).click()
  await expect(page.getByText('Demande reçue, il reste une étape')).toBeVisible()
})

test('la page anglaise est complète et reste dans l’écran', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/en/cancellation#t=jeton-de-test')
  await settle(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cancel your contract')
  await page.getByRole('button', { name: 'Confirm cancellation' }).click()
  await expect(page.getByText('It ends on 10 January 2028. An email confirms it.')).toBeVisible()
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  expect(pageErrors).toEqual([])
})
