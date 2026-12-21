import type { Page } from '@playwright/test'
import { test, expect, signIn, API_ORIGIN } from './fixtures'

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
  await page.getByRole('textbox', { name: 'Coller votre phrase de 12 mots ici…' }).fill(WORDS.join(' '))
  for (const [index, word] of WORDS.entries()) await expect(page.locator(`#restore-word-${index}`)).toHaveValue(word)
  expect(pageErrors).toEqual([])
})

test('revenir du paiement par le bouton précédent réactive les boutons', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.route(`${API_ORIGIN}/billing/status`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: null, period_end: null, can_manage: false }) }))
  await page.route(`${API_ORIGIN}/billing/checkout`, () => {})
  await page.goto('/pricing')
  const pay = page.locator('.plan__cta button').first()
  await pay.click()
  await expect(pay).toHaveAttribute('aria-busy', 'true')
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect(pay).not.toHaveAttribute('aria-busy', 'true')
  await expect(page.locator('.plan__cta button[disabled]')).toHaveCount(0)
  expect(pageErrors).toEqual([])
})
