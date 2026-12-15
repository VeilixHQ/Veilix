import { test, expect, signIn } from './fixtures'

test('le spam probable reste bloqué tant que le titulaire ne demande pas à le recevoir', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/settings?onglet=boites')
  const option = page.getByRole('switch', { name: /probablement indésirables|likely spam/ })
  await expect(option).not.toBeChecked()
  await expect(page.locator('#pref-suspected-spam-hint')).toContainText(/bloqués|blocked/)
  await option.check({ force: true })
  await page.getByRole('button', { name: /Enregistrer les préférences|Save preferences/ }).click()
  await expect.poll(() => api.calls.find(call => call.method === 'PATCH' && call.path.startsWith('/preferences'))?.body).toEqual({ leak_alerts: true, weekly_digest: false, receive_suspected_spam: true })
  await expect(option).toBeChecked()
  expect(pageErrors).toEqual([])
})
