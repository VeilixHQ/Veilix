import { test, expect, signIn } from './fixtures'

test('le spam probable reste bloqué tant que le titulaire ne demande pas à le recevoir', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const option = page.getByRole('switch', { name: /probablement indésirables|likely spam/ })
  await expect(option).not.toBeChecked()
  await expect(page.locator('#pref-suspected-spam-hint')).toContainText(/bloqués|blocked/)
  await expect(page.getByRole('button', { name: /Enregistrer les préférences|Save preferences/ })).toHaveCount(0)
  await option.check({ force: true })
  await expect.poll(() => api.calls.find(call => call.method === 'PATCH' && call.path.startsWith('/preferences'))?.body).toEqual({ leak_alerts: true, weekly_digest: false, receive_suspected_spam: true })
  await expect(option).toBeChecked()
  await expect(page.getByText('Préférence enregistrée')).toBeVisible()
  expect(api.calls.filter(call => call.method === 'PATCH' && call.path.startsWith('/preferences'))).toHaveLength(1)
  expect(pageErrors).toEqual([])
})

test('une préférence non enregistrée revient à son état et le dit', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const digest = page.getByRole('switch', { name: /chaque semaine|weekly report/ })
  await expect(digest).not.toBeChecked()
  api.failures.set('/preferences', 1)
  await digest.check({ force: true })
  await expect(page.getByText('Préférence non enregistrée. Vérifiez votre connexion et réessayez.')).toBeVisible()
  await expect(digest).not.toBeChecked()
  expect(api.calls.filter(call => call.method === 'PATCH' && call.path.startsWith('/preferences'))).toHaveLength(1)
  expect(pageErrors).toEqual([])
})
