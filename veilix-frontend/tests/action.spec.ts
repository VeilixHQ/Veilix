import { test, expect, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function actionApi(page: import('@playwright/test').Page, preview: { status: number; body: unknown }, applied: unknown = { kind: 'off', alias_email: 'x7k2m9pl4q@alias.veilix.fr', sender: null, done: true }) {
  const tokens: string[] = []
  await page.route(url => url.origin === API_ORIGIN && url.pathname.startsWith('/action/'), async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    tokens.push((JSON.parse(route.request().postData() || '{}') as { token: string }).token)
    const apply = new URL(route.request().url()).pathname === '/action/apply'
    const reponse = apply ? { status: 200, body: applied } : preview
    return route.fulfill({ status: reponse.status, headers: CORS, contentType: 'application/json', body: JSON.stringify(reponse.body) })
  })
  return tokens
}

test('le jeton du lien est retiré de l’adresse dès l’ouverture, avant tout clic', async ({ page, api }) => {
  void api
  const tokens = await actionApi(page, { status: 200, body: { kind: 'off', alias_email: 'x7k2m9pl4q@alias.veilix.fr', sender: null, done: false } })
  await page.goto('/action#t=jeton-de-test')
  await expect(page.getByRole('heading', { name: 'Désactiver cet alias ?' })).toBeVisible()
  expect(await page.evaluate(() => window.location.hash)).toBe('')
  await page.getByRole('button', { name: 'Désactiver l’alias' }).click()
  await expect(page.getByRole('heading', { name: 'Alias désactivé' })).toBeVisible()
  expect(tokens).toEqual(['jeton-de-test', 'jeton-de-test'])
})

test('le jeton du lien est retiré de l’adresse même quand le lien est refusé', async ({ page, api }) => {
  void api
  await actionApi(page, { status: 400, body: { detail: 'ACTION_EXPIRED' } })
  await page.goto('/action#t=jeton-expire')
  await expect(page.getByRole('heading', { name: 'Lien non valide' })).toBeVisible()
  expect(await page.evaluate(() => window.location.hash)).toBe('')
})

test('le déplacement des alias s’annule depuis le lien reçu', async ({ page, api, pageErrors }) => {
  void api
  const undo = { kind: 'undo', alias_email: '', sender: null, count: 3, destination: 'a•••@example.com' }
  const tokens = await actionApi(page, { status: 200, body: { ...undo, done: false } }, { ...undo, done: true })
  await page.goto('/action#t=undo.1.jeton')
  await expect(page.getByRole('heading', { name: 'Annuler le déplacement ?' })).toBeVisible()
  await expect(page.getByText('3 alias reviendront dans la boîte a•••@example.com')).toBeVisible()
  await page.getByRole('button', { name: 'Annuler le déplacement' }).click()
  await expect(page.getByRole('heading', { name: 'Déplacement annulé' })).toBeVisible()
  expect(tokens).toEqual(['undo.1.jeton', 'undo.1.jeton'])
  expect(pageErrors).toEqual([])
})
