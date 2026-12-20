import type { Page } from '@playwright/test'
import { test, expect, signIn, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function serve(page: Page, path: string, body: unknown) {
  await page.route(url => url.origin === API_ORIGIN && url.pathname === path, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }))
}

const OVERVIEW = {
  phases: { private: { open: true, capacity: 1500, seats_taken: 1200, waiting: 3, invited: 20, registered: 12, ends_at: '2026-12-31T09:00:00Z', opens_at: null, invite_url: 'https://veilix.fr/beta?code=abc' } },
  public_beta: { at: '2026-12-01T09:00:00Z', ends_at: null, open: true, signups: 40, awaiting_card: 5, trialing: 20, paying: 10, ended: 5, with_alias: 30, aliases: 120 },
  launch: { at: '2027-02-01T09:00:00Z', opens_at: null, stage: 'public_beta', waitlist: 2000, notify_enabled: true, billing_ready: false, signup_open: true },
  metrics: { testers: 12, with_alias: 10 },
  testers: [{ code_id: 7, phase: 'private', code_status: 'used', created_at: '2026-11-01T09:00:00Z', expires_at: '2026-12-01T09:00:00Z', used_at: null, contact: 'camille@exemple.fr', key_id: 3, key_status: 'suspended', suspension_reason: null, feedback_due_at: null, reminded_at: null, feedback_count: 1, aliases: 0 }],
}

test('l’administration supporte une réponse partielle sans planter', async ({ page, api, pageErrors }) => {
  void api
  await serve(page, '/admin/beta', { launch: { stage: 'closed' } })
  await serve(page, '/admin/beta/feedback', { unexpected: true })
  await signIn(page)
  await page.goto('/admin')
  await expect(page.getByRole('heading', { level: 1, name: 'Suivi des bêtas et du lancement' })).toBeVisible()
  await expect(page.getByText('Données indisponibles.')).toBeVisible()
  await expect(page.getByText('Aucun testeur pour l’instant.')).toBeVisible()
  await expect(page.getByText('Aucun retour pour l’instant.')).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('l’administration s’affiche entièrement en anglais avec le sélecteur de langue', async ({ page, api, pageErrors }) => {
  void api
  await serve(page, '/admin/beta', OVERVIEW)
  await serve(page, '/admin/beta/feedback', [{ id: 1, key_id: 3, submitted_at: '2026-11-10T09:00:00Z', is_final: true, answers: { problem: 'None' } }])
  await signIn(page)
  await page.goto('/admin')
  await expect(page.getByRole('heading', { level: 1, name: 'Suivi des bêtas et du lancement' })).toBeVisible()
  await expect(page.getByText(/1\s200 \//).first()).toBeVisible()
  await page.locator('.site-nav__lang').click()
  await page.getByRole('menuitem', { name: 'English' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Betas and launch tracking' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByText('1,200')).toBeVisible()
  await expect(page.getByText('Paid conversion: 25%')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reactivate' })).toBeVisible()
  const text = await page.locator('main').innerText()
  expect(text).not.toMatch(/\b(Bêta|bêta|Chargement|Testeurs|Retours|inscrits?|Révoquer|Réactiver|Copier|Indicateurs|Lancement|en attente|Clé|le \d)\b/)
  expect(text).not.toMatch(/[àâçéèêëîïôûùüÿœ]/i)
  expect(pageErrors).toEqual([])
})
