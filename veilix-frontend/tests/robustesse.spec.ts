import type { Page } from '@playwright/test'
import { test, expect, settle, signIn, storedKeyIds, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const WORDS = [...Array(11).fill('abandon'), 'about']

async function answerVerify(page: Page, status: number, body: unknown) {
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/verify', route => route.fulfill({
    status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body),
  }))
}

test('une limite de débit pendant la restauration affiche un message clair', async ({ page, api, pageErrors }) => {
  void api
  await answerVerify(page, 429, { detail: 'Too many requests' })
  await page.goto('/access?mode=restore')
  await settle(page)
  for (const [index, word] of WORDS.entries()) await page.locator(`#restore-word-${index}`).fill(word)
  await page.getByRole('button', { name: 'Restaurer' }).click()
  await expect(page.getByText('Trop de tentatives depuis ce réseau. Patientez une minute puis réessayez.')).toBeVisible()
  await expect(page.getByText('Aucune clé associée à cette phrase de récupération')).toHaveCount(0)
  await expect(page).toHaveURL(/mode=restore/)
  expect(pageErrors.filter(message => !/429/.test(message))).toEqual([])
})

test('une clé supprimée ailleurs renvoie vers la restauration avec une explication', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await answerVerify(page, 200, { exists: false })
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/access\?mode=restore/)
  await expect(page.getByText(/La clé de ce navigateur n’ouvre plus votre compte/)).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('la phrase saisie d’un bloc dans le champ de collage remplit les 12 mots', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/access?mode=restore')
  await settle(page)
  await page.getByRole('textbox', { name: 'Coller votre phrase de 12 mots ici…' }).fill(WORDS.join(' '))
  for (const [index, word] of WORDS.entries()) await expect(page.locator(`#restore-word-${index}`)).toHaveValue(word)
  expect(pageErrors).toEqual([])
})

test('revenir du portail de paiement par le bouton précédent réactive le bouton', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.route(`${API_ORIGIN}/billing/status`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: 'active', period_end: null, can_manage: true }) }))
  await page.route(`${API_ORIGIN}/billing/portal`, () => {})
  await page.goto('/pricing')
  await page.getByRole('button', { name: /Gérer/ }).click()
  await expect(page.locator('main button[aria-busy="true"]')).toHaveCount(1)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect(page.locator('main button[aria-busy="true"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Gérer/ })).toBeEnabled()
  await expect(page.locator('main button[disabled]')).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('une inscription dont la réponse se perd se termine au second essai sans refus du moyen de récupération', async ({ page, api, pageErrors }) => {
  void api
  let registers = 0
  await page.route(`${API_ORIGIN}/key/register`, route => {
    registers += 1
    if (registers === 1) return route.abort('connectionreset')
    return route.fulfill({ status: 422, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'RECOVERY_EXISTS' }) })
  })
  await answerVerify(page, 200, { exists: true, plan: 'free', status: 'active' })
  await page.goto('/access?mode=new')
  await settle(page)
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  const more = page.getByRole('button', { name: /Autres options/ })
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: /Fichier de récupération/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^Télécharger le fichier$/ }).click()
  await download
  await page.getByRole('checkbox', { name: /J’ai rangé ce fichier en lieu sûr/ }).check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect.poll(() => registers).toBe(1)
  await expect.poll(async () => (await storedKeyIds(page).catch(() => null))?.indexedDb ?? '').toMatch(/^[0-9a-f]{64}$/)
  await expect(page.getByText('Ce moyen de récupération a été refusé', { exact: false })).toHaveCount(0)
  expect(pageErrors.filter(message => !/ERR_CONNECTION_RESET|Failed to fetch|net::/.test(message))).toEqual([])
})
