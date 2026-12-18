import { test, expect, signIn } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

test('une clé API se crée avec une durée choisie et affiche son expiration', async ({ page, api }) => {
  api.plan = 'pack'
  const envoyes: unknown[] = []
  await page.route(url => url.pathname === '/api-tokens', async route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (request.method() === 'POST') {
      envoyes.push(request.postDataJSON())
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ id: 2, name: 'Sauvegarde', prefix: 'vlx_nouveau1', created_at: '2026-12-14T09:00:00Z', expires_at: '2027-12-14T09:00:00Z', last_used_on: null, token: 'vlx_secret' }) })
    }
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify([
      { id: 1, name: 'Ancien script', prefix: 'vlx_ancien12', created_at: '2026-11-10T09:00:00Z', expires_at: '2026-12-01T09:00:00Z', last_used_on: '2026-11-30' },
    ]) })
  })
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  const ancien = page.locator('.set-list li', { hasText: 'Ancien script' })
  await expect(ancien).toContainText(/expirée|expired/)
  await expect(ancien).toContainText(/dernier usage le|last used/)
  await page.getByRole('textbox', { name: /Nom de la clé|Key name/ }).fill('Sauvegarde')
  await page.getByRole('combobox', { name: /Durée de validité|Validity/ }).selectOption('365')
  await page.getByRole('button', { name: /Créer une clé|Create a key/ }).click()
  await expect(page.locator('.set-secret code')).toHaveText('vlx_secret')
  expect(envoyes).toEqual([{ name: 'Sauvegarde', expires_in_days: 365 }])
  const nouveau = page.locator('.set-list li', { hasText: 'Sauvegarde' })
  await expect(nouveau).toContainText(/expire le 14\/12\/2027|expires 14\/12\/2027/)
  await expect(nouveau).toContainText(/jamais utilisée|never used/)
})

test('le jeton créé n’apparaît pas dans l’exemple et se masque après copie', async ({ page, api }) => {
  api.plan = 'pack'
  await page.route(url => url.pathname === '/api-tokens', async route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (request.method() === 'POST') {
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ id: 2, name: 'Sauvegarde', prefix: 'vlx_nouveau1', created_at: '2026-12-14T09:00:00Z', expires_at: '2027-12-14T09:00:00Z', last_used_on: null, token: 'vlx_secret_unique' }) })
    }
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '[]' })
  })
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('textbox', { name: 'Nom de la clé' }).fill('Sauvegarde')
  await page.getByRole('button', { name: 'Créer une clé' }).click()
  await expect(page.locator('.set-secret code')).toHaveText('vlx_secret_unique')
  await expect(page.locator('.set-pre')).not.toContainText('vlx_secret_unique')
  await page.getByRole('button', { name: 'J’ai copié la clé, la masquer' }).click()
  await expect(page.locator('.set-secret')).toHaveCount(0)
  await expect(page.locator('.set-list li', { hasText: 'Sauvegarde' })).toBeVisible()
  expect(await page.content()).not.toContain('vlx_secret_unique')
})
