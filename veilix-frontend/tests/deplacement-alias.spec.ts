import type { Page } from '@playwright/test'
import { API_ORIGIN, expect, signIn, test } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function installMailboxes(page: Page) {
  const calls: { method: string; path: string; body: unknown }[] = []
  let mailboxes = [
    { id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: 3, created_at: null },
    { id: 'd2', email: 'travail@exemple.fr', verified: true, is_default: false, aliases: 1, created_at: null },
    { id: 'd3', email: 'attente@exemple.fr', verified: false, is_default: false, aliases: 0, created_at: null },
  ]
  await page.route(url => url.origin === API_ORIGIN && /^\/(destinations|alias\/\d+\/destination)/.test(url.pathname), route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET') calls.push({ method: request.method(), path, body: request.postDataJSON() })
    if (path.startsWith('/alias/')) return route.fulfill({ status: 200, headers: CORS, json: { destination_email: 'travail@exemple.fr', status: 'active' } })
    if (path === '/destinations/d2/move') mailboxes = mailboxes.map(item => item.id === 'd1' ? { ...item, aliases: 4 } : item.id === 'd2' ? { ...item, aliases: 0 } : item)
    return route.fulfill({ status: 200, headers: CORS, json: mailboxes })
  })
  return calls
}

test('un alias change de boîte depuis le tableau de bord', async ({ page, api, pageErrors }) => {
  const calls = await installMailboxes(page)
  const alias = api.aliases.find(item => item.destination_email === 'camille@exemple.fr')!
  await signIn(page)
  await page.goto('/dashboard')
  const row = page.getByRole('listitem').filter({ hasText: alias.alias_email })
  await row.getByRole('button', { name: /^Plus d’actions/ }).click()
  await page.getByRole('menuitem', { name: 'Changer de boîte…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Déplacer vers une autre boîte' })
  await expect(dialog).toContainText(alias.alias_email)
  await expect(dialog.getByLabel('Nouvelle boîte').getByRole('option')).toHaveText(['travail@exemple.fr'])
  await dialog.getByRole('button', { name: 'Déplacer', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Alias déplacé vers travail@exemple.fr')).toBeVisible()
  await expect(row).toContainText('vers travail@exemple.fr')
  expect(calls).toEqual([{ method: 'PATCH', path: `/alias/${alias.id}/destination`, body: { destination_id: 'd2' } }])
  expect(pageErrors).toEqual([])
})

test('tous les alias d’une boîte se déplacent, puis la boîte se retire', async ({ page, api, pageErrors }) => {
  void api
  const calls = await installMailboxes(page)
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const row = page.getByRole('listitem').filter({ hasText: 'travail@exemple.fr' })
  await expect(row.getByRole('button', { name: 'Retirer' })).toHaveCount(0)
  await row.getByRole('button', { name: 'Déplacer les alias' }).click()
  const dialog = page.getByRole('dialog', { name: 'Déplacer vers une autre boîte' })
  await expect(dialog).toContainText('L’alias de travail@exemple.fr')
  await dialog.getByRole('button', { name: 'Déplacer', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(row.getByRole('button', { name: 'Retirer' })).toBeVisible()
  expect(calls).toEqual([{ method: 'POST', path: '/destinations/d2/move', body: { to: 'd1' } }])
  expect(pageErrors).toEqual([])
})

test('un refus du serveur laisse la fenêtre ouverte et l’explique', async ({ page, api }) => {
  void api
  await installMailboxes(page)
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/destinations/d2/move', route =>
    route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 409, headers: CORS, json: { detail: 'DESTINATION_NOT_VERIFIED' } }))
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  await page.getByRole('listitem').filter({ hasText: 'travail@exemple.fr' }).getByRole('button', { name: 'Déplacer les alias' }).click()
  const dialog = page.getByRole('dialog', { name: 'Déplacer vers une autre boîte' })
  await dialog.getByRole('button', { name: 'Déplacer', exact: true }).click()
  await expect(page.getByText('Cette boîte n’est pas encore confirmée', { exact: false })).toBeVisible()
  await expect(dialog).toBeVisible()
})

test('aucun déplacement proposé sans autre boîte confirmée', async ({ page, api }) => {
  void api
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/destinations', route =>
    route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 200, headers: CORS, json: [{ id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: 3, created_at: null }] }))
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  await expect(page.getByRole('listitem').filter({ hasText: 'camille@exemple.fr' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Déplacer les alias' })).toHaveCount(0)
})

test('un bouton de suppression garde sa taille au toucher', async ({ page, api }, info) => {
  void api
  test.skip(!info.project.use.hasTouch, 'écran tactile seulement')
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/destinations', route =>
    route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: CORS }) : route.fulfill({ status: 200, headers: CORS, json: [{ id: 'd1', email: 'camille@exemple.fr', verified: true, is_default: true, aliases: 3, created_at: null }, { id: 'd2', email: 'inutile@exemple.fr', verified: true, is_default: false, aliases: 0, created_at: null }] }))
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const button = page.getByRole('button', { name: 'Retirer' })
  const before = await button.boundingBox()
  await button.tap()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Annuler' }).tap()
  await page.waitForTimeout(500)
  await expect(button).toBeFocused()
  expect(await button.boundingBox()).toEqual(before)
})
