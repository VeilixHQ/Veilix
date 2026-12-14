import { test, expect, signIn, storedKeyIds, SAMPLE_KEY_ID } from './fixtures'

test('renouveler la clé remplace la clé du navigateur et impose un nouveau moyen de récupération', async ({ page, api, pageErrors }) => {
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()

  const confirm = page.getByRole('alertdialog', { name: /^Renouveler votre clé d’accès/ })
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText('vos clés d’API sont révoquées')
  await confirm.getByRole('button', { name: 'Renouveler', exact: true }).click()

  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  await expect(recovery).toBeVisible()
  const rotation = api.calls.find(call => call.method === 'POST' && call.path === '/key/rotate')
  const newKeyId = (rotation?.body as { key_id: string }).key_id
  expect(newKeyId).toMatch(/^[0-9a-f]{64}$/)
  expect(newKeyId).not.toBe(SAMPLE_KEY_ID)
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: newKeyId, tab: null })

  await expect(recovery.getByRole('button', { name: 'Fermer' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(recovery).toBeVisible()

  await recovery.getByRole('button', { name: 'Afficher ma nouvelle phrase de 12 mots' }).click()
  await expect(recovery.getByRole('listitem')).toHaveCount(12)
  const finish = recovery.getByRole('button', { name: 'Terminer' })
  await expect(finish).toBeDisabled()
  await recovery.getByText('J’ai noté ces 12 mots en lieu sûr.').click()
  await finish.click()
  await expect(recovery).toBeHidden()

  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(newKeyId)).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('après renouvellement, le fichier de récupération est créé avec la nouvelle clé', async ({ page, api, pageErrors }) => {
  await signIn(page)
  const headers: string[] = []
  page.on('request', request => {
    if (request.url().endsWith('/recovery') && request.method() === 'POST') headers.push(request.headers()['x-veilix-key-id'] ?? '')
  })
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  const recovery = page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })
  const download = page.waitForEvent('download')
  await recovery.getByRole('button', { name: 'Télécharger un fichier de récupération' }).click()
  await download
  await expect(recovery).toBeHidden()

  const newKeyId = (api.calls.find(call => call.path === '/key/rotate')?.body as { key_id: string }).key_id
  expect(headers).toEqual([newKeyId])
  expect(pageErrors).toEqual([])
})

test('un échec du renouvellement garde la clé actuelle', async ({ page, api, pageErrors }) => {
  await signIn(page)
  api.failures.set('/key/rotate', 1)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renouveler ma clé' }).click()
  await page.getByRole('button', { name: 'Renouveler', exact: true }).click()
  await expect(page.getByText('Renouvellement impossible, votre clé actuelle reste valable. Réessayez.')).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Créez un nouveau moyen de récupération' })).toHaveCount(0)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: SAMPLE_KEY_ID, tab: null })
  expect(pageErrors).toEqual([])
})

test('le renouvellement de clé est traduit en anglais', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Renew my key' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Renew your access key?' })).toBeVisible()
  await page.getByRole('button', { name: 'Renew', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Create a new recovery method' })).toBeVisible()
  expect(pageErrors).toEqual([])
})
