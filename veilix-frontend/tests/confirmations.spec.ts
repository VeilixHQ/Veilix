import type { Page } from '@playwright/test'
import { test, expect, signIn, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function serve(page: Page, path: string, body: unknown) {
  await page.route(url => url.origin === API_ORIGIN && url.pathname === path, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(route.request().method() === 'GET' ? body : { ok: true }) })
  })
}

function deletes(page: Page, pathname: string) {
  const seen: string[] = []
  page.on('request', request => {
    if (request.method() === 'DELETE' && new URL(request.url()).pathname === pathname) seen.push(request.url())
  })
  return seen
}

async function clickAndAnswer(page: Page, button: ReturnType<Page['getByRole']>, accept: boolean) {
  const answered = new Promise<string>(resolve => page.once('dialog', dialog => {
    resolve(dialog.message())
    void (accept ? dialog.accept() : dialog.dismiss())
  }))
  await button.dispatchEvent('click')
  return answered
}

test('retirer la clé PGP demande une confirmation', async ({ page, api }) => {
  api.plan = 'pack'
  await serve(page, '/pgp', { configured: true, enabled: true, protect_headers: true, fingerprint: 'ABCD1234ABCD1234', user_ids: ['Camille <camille@exemple.fr>'], expires_at: null })
  const seen = deletes(page, '/pgp')
  await signIn(page)
  await page.goto('/settings')
  await page.waitForLoadState('networkidle')
  const remove = page.getByRole('button', { name: 'Retirer la clé' })
  expect(await clickAndAnswer(page, remove, false)).toContain('en clair')
  await page.waitForTimeout(300)
  expect(seen).toEqual([])
  await clickAndAnswer(page, remove, true)
  await expect.poll(() => seen.length).toBe(1)
})

test('révoquer une clé d’API demande une confirmation', async ({ page, api }) => {
  api.plan = 'pack'
  await serve(page, '/api-tokens', [{ id: 7, name: 'Script', prefix: 'vlx_abcd', created_at: '2026-11-10T09:00:00Z', expires_at: '2027-02-08T09:00:00Z', last_used_on: null }])
  await serve(page, '/api-tokens/7', {})
  const seen = deletes(page, '/api-tokens/7')
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.waitForLoadState('networkidle')
  const revoke = page.locator('.set-list li', { hasText: 'Script' }).getByRole('button', { name: 'Révoquer' })
  expect(await clickAndAnswer(page, revoke, false)).toContain('Script')
  await page.waitForTimeout(300)
  expect(seen).toEqual([])
  await clickAndAnswer(page, revoke, true)
  await expect.poll(() => seen.length).toBe(1)
})

test('retirer une boîte de réception demande une confirmation', async ({ page, api }) => {
  void api
  await serve(page, '/destinations', [
    { id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: 3, created_at: null },
    { id: 'd2', email: 'ancienne@exemple.fr', verified: true, is_default: false, aliases: 0, created_at: null },
  ])
  await serve(page, '/destinations/d2', {})
  const seen = deletes(page, '/destinations/d2')
  await signIn(page)
  await page.goto('/settings')
  await page.waitForLoadState('networkidle')
  const remove = page.locator('.set-list li', { hasText: 'ancienne@exemple.fr' }).getByRole('button', { name: 'Retirer' })
  expect(await clickAndAnswer(page, remove, false)).toContain('ancienne@exemple.fr')
  await page.waitForTimeout(300)
  expect(seen).toEqual([])
  await clickAndAnswer(page, remove, true)
  await expect.poll(() => seen.length).toBe(1)
})
