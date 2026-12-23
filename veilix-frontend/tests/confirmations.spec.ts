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

async function cancelThenConfirm(page: Page, trigger: ReturnType<Page['getByRole']>, title: RegExp, text: RegExp, confirmLabel: string, seen: string[]) {
  await trigger.click()
  const dialog = page.getByRole('alertdialog', { name: title })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(text)
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(seen).toEqual([])
  await trigger.click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: confirmLabel }).click()
  await expect.poll(() => seen.length).toBe(1)
  await expect(dialog).toHaveCount(0)
}

test('retirer la clé PGP demande une confirmation', async ({ page, api }) => {
  api.plan = 'pack'
  await serve(page, '/pgp', { configured: true, enabled: true, protect_headers: true, fingerprint: 'ABCD1234ABCD1234', user_ids: ['Camille <camille@exemple.fr>'], expires_at: null })
  const seen = deletes(page, '/pgp')
  await signIn(page)
  await page.goto('/settings')
  await page.waitForLoadState('networkidle')
  await cancelThenConfirm(page, page.getByRole('button', { name: 'Retirer la clé' }), /^Retirer la clé PGP/, /en clair/, 'Retirer la clé', seen)
  await expect(page.getByText('Clé PGP retirée')).toBeVisible()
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
  await cancelThenConfirm(page, revoke, /Script/, /cesseront aussitôt/, 'Révoquer la clé', seen)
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
  await cancelThenConfirm(page, remove, /^Retirer cette boîte de réception/, /ancienne@exemple\.fr/, 'Retirer la boîte', seen)
})

test('la confirmation s’affiche en anglais sans aucun mot français', async ({ page, api }) => {
  void api
  await serve(page, '/destinations', [
    { id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: 3, created_at: null },
    { id: 'd2', email: 'ancienne@exemple.fr', verified: true, is_default: false, aliases: 0, created_at: null },
  ])
  await signIn(page)
  await page.evaluate(() => localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/settings')
  await page.waitForLoadState('networkidle')
  await page.locator('.set-list li', { hasText: 'ancienne@exemple.fr' }).getByRole('button', { name: 'Remove' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Remove this inbox?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible()
  const words = (await dialog.innerText()).replace(/ancienne@exemple\.fr/g, '')
  expect(words).not.toMatch(/\b(vous|votre|vos|Annuler|Retirer|boîte|Fermer)\b/)
})

test('une notification s’affiche au-dessus d’une fenêtre ouverte et reste cliquable', async ({ page, api }) => {
  await serve(page, '/alias/1/blocked-senders', [])
  await signIn(page)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Plus d’actions pour x7k2m9pl4q@alias.veilix.fr' }).click()
  await page.getByRole('menuitem', { name: 'Expéditeurs bloqués' }).click()
  const dialog = page.getByRole('dialog', { name: /Expéditeurs bloqués/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('textbox').fill('pub@exemple.fr')
  await dialog.getByRole('button', { name: /Bloquer/ }).click()
  const toast = dialog.locator('.ui-toast').first()
  await expect(toast).toBeVisible()
  const box = await toast.boundingBox()
  expect(box).not.toBeNull()
  const onTop = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.ui-toast') !== null, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 })
  expect(onTop).toBe(true)
  void api
})

test('ouvrir le lien de confirmation d’une adresse ne la confirme pas sans clic', async ({ page, api, pageErrors }) => {
  void api
  const tokens: unknown[] = []
  await serve(page, '/destination/confirm', {})
  page.on('request', request => {
    if (request.method() !== 'OPTIONS' && new URL(request.url()).pathname === '/destination/confirm') tokens.push(request.postDataJSON())
  })
  await page.goto('/confirm#token=jeton-de-test')
  await expect(page.getByRole('heading', { name: 'Confirmer cette adresse' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(500)
  expect(tokens).toEqual([])
  await page.getByRole('button', { name: 'Confirmer l’adresse' }).click()
  await expect(page.getByRole('heading', { name: 'Adresse confirmée' })).toBeVisible()
  expect(tokens).toEqual([{ token: 'jeton-de-test' }])
  expect(await page.evaluate(() => window.location.hash)).toBe('')
  expect(pageErrors).toEqual([])
})
