import { test, expect, settle, horizontalOverflow } from './fixtures'

test('le choix initial propose de créer ou de retrouver une clé', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/access')
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.locator('.access-bullets li').first()).toBeVisible()
  await settle(page)
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  expect(pageErrors).toEqual([])
})

test('l’offre ne peut être validée qu’après acceptation des conditions', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=new')
  await settle(page)
  const submit = page.getByRole('button', { name: 'Créer ma clé' })
  await expect(submit).toBeDisabled()
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await expect(submit).toBeEnabled()
})

test('le pack cliqué est la seule offre proposée', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/access?mode=new&plan=pack')
  await settle(page)
  const offre = page.locator('.access-offre')
  await expect(offre.getByRole('heading', { name: 'Pack de lancement' })).toBeVisible()
  await expect(offre).toContainText('49 €')
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByText('Pro, annuel')).toHaveCount(0)
  await expect(page.getByText('Payée dès l’abonnement, remboursable pendant 14 jours.')).toBeVisible()
  await expect(page.locator('.vx-pay__note')).toContainText('ni l’un ni l’autre. Les 49 € sont débités à la validation du paiement.')
  await expect(page.locator('main')).not.toContainText(/jours offerts|Aucun débit/)
  await expect(page.getByRole('link', { name: 'Changer d’offre' })).toHaveAttribute('href', '/pricing')
  expect(pageErrors).toEqual([])
})

test('le Pro mensuel cliqué reste le Pro mensuel', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=new&plan=pro&billing=monthly')
  await settle(page)
  const offre = page.locator('.access-offre')
  await expect(offre.getByRole('heading', { name: 'Pro' })).toBeVisible()
  await expect(offre).toContainText('4,50 €')
  await expect(offre).toContainText('/ mois')
  await expect(page.getByText('14 jours d’essai gratuit, puis l’offre choisie.')).toBeVisible()
  await expect(page.locator('.vx-pay__note')).toContainText('Aucun débit pendant 14 jours.')
})

test('un pack épuisé se replie sur le Pro annuel en le disant', async ({ page, api }) => {
  void api
  await page.route('http://127.0.0.1:8000/pack/availability', route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ total: 100, taken: 100, remaining: 0 }) }))
  await page.goto('/access?mode=new&plan=pack')
  await settle(page)
  const offre = page.locator('.access-offre')
  await expect(offre.getByRole('heading', { name: 'Pro' })).toBeVisible()
  await expect(offre).toContainText('36 €')
  await expect(page.getByText('Le Pack de lancement est épuisé.')).toBeVisible()
  await expect(page.getByText('14 jours d’essai gratuit, puis l’offre choisie.')).toBeVisible()
})

test('la création de clé mène au choix du moyen de récupération puis aux 12 mots', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=new')
  await settle(page)
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  const more = page.getByRole('button', { name: /Autres options/ })
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: /Phrase de 12 mots/ }).click()
  const grid = page.locator('.seed__grid')
  await expect(grid).toHaveAttribute('data-hidden', 'true')
  await expect(page.getByRole('button', { name: /noté ma phrase/ })).toBeDisabled()
  await page.locator('.seed__reveal').click()
  await expect(grid).not.toHaveAttribute('data-hidden', 'true')
  await expect(page.locator('.seed__word')).toHaveCount(12)
})

test('coller 12 mots remplit toute la grille de restauration', async ({ page, api, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox ignore le contenu d’un collage simulé, le champ de collage est testé à part')
  void api
  await page.goto('/access?mode=restore')
  await settle(page)
  const words = 'abandon ability able about above absent absorb abstract absurd abuse access accident'
  await page.locator('#restore-word-0').focus()
  await page.evaluate(text => {
    const target = document.getElementById('restore-word-0') as HTMLInputElement
    const data = new DataTransfer()
    data.setData('text', text)
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, words)
  await expect(page.locator('#restore-word-11')).toHaveValue('accident')
  await expect(page.locator('#restore-word-0')).toHaveValue('abandon')
})

test('télécharger à nouveau le fichier de récupération redonne le même fichier, celui que le serveur enregistre', async ({ page, api }) => {
  await page.route(url => url.pathname === '/billing/checkout', route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ url: '/pricing' }),
  }))
  await page.goto('/access?mode=new')
  await settle(page)
  await page.getByRole('checkbox', { name: /J’accepte les conditions d’utilisation/ }).check()
  await page.getByRole('button', { name: 'Créer ma clé' }).click()
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  const more = page.getByRole('button', { name: /Autres options/ })
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: /Fichier de récupération/ }).click()

  const readDownload = async (name: RegExp) => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()])
    const path = await download.path()
    const { readFile } = await import('node:fs/promises')
    return JSON.parse(await readFile(path, 'utf8')) as { id: string; secret: string }
  }
  const first = await readDownload(/^Télécharger le fichier$/)
  const second = await readDownload(/^Télécharger à nouveau$/)
  expect(second).toEqual(first)

  await page.getByRole('checkbox', { name: /J’ai rangé ce fichier en lieu sûr/ }).check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect.poll(() => api.calls.find(call => call.path === '/key/register')).toBeTruthy()
  const register = api.calls.find(call => call.path === '/key/register')
  expect((register?.body as { recovery?: { lookup_id?: string } }).recovery?.lookup_id).toBe(first.id)
})

async function inscriptionAvecFichier(page: import('@playwright/test').Page, reponse: { status: number; body: unknown }, langue: 'fr' | 'en' = 'fr') {
  const en = langue === 'en'
  await page.route(url => url.pathname === '/key/register', route => route.fulfill({
    status: route.request().method() === 'OPTIONS' ? 204 : reponse.status,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
    contentType: 'application/json',
    body: JSON.stringify(reponse.body),
  }))
  await page.route(url => url.pathname === '/billing/checkout', route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ url: '/pricing' }),
  }))
  await page.goto('/access?mode=new')
  await settle(page)
  await page.locator('#accept-cgu').check()
  await page.getByRole('button', { name: en ? 'Create my key' : 'Créer ma clé' }).click()
  await expect(page.getByRole('heading', { name: en ? 'How will you get back in?' : 'Comment retrouver votre accès ?' })).toBeVisible()
  const more = page.getByRole('button', { name: en ? /Other options/ : /Autres options/ })
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: en ? /Recovery file/ : /Fichier de récupération/ }).click()
  await expect(page.getByText(en ? 'This file is enough to open your account: keep it like a password.' : 'Ce fichier suffit à ouvrir votre compte : gardez-le comme un mot de passe.', { exact: false })).toBeVisible()
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: en ? /^Download the file$/ : /^Télécharger le fichier$/ }).click()])
  await page.getByRole('checkbox', { name: en ? /I stored this file somewhere safe/ : /J’ai rangé ce fichier en lieu sûr/ }).check()
  await page.getByRole('button', { name: en ? 'Continue' : 'Continuer' }).click()
}

test('un moyen de récupération refusé à l’inscription ramène au choix du moyen sans quitter la page', async ({ page, api }) => {
  void api
  await inscriptionAvecFichier(page, { status: 422, body: { detail: 'RECOVERY_EXISTS' } })
  await expect(page.getByText('Ce moyen de récupération a été refusé.', { exact: false })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Comment retrouver votre accès ?' })).toBeVisible()
  await expect(page).toHaveURL(/\/access/)
})

test('un moyen de récupération non enregistré impose la phrase de 12 mots avant de continuer', async ({ page, api }) => {
  void api
  await inscriptionAvecFichier(page, { status: 200, body: { key_id: 'x', plan: 'free', status: 'pending_payment', credits: 0, created_at: '2026-12-01T00:00:00', recovery_saved: false } })
  await expect(page.getByRole('heading', { name: 'Votre phrase de récupération' })).toBeVisible()
  await expect(page.locator('.ui-notice--warn').filter({ hasText: 'le moyen de récupération n’a pas été enregistré' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choisir un autre moyen de récupération' })).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(/\/access/)
})

test('une inscription refusée faute de place pour l’heure s’explique en anglais aussi', async ({ page, api }) => {
  void api
  await page.goto('/robots.txt')
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await inscriptionAvecFichier(page, { status: 429, body: { detail: "Trop d'inscriptions en ce moment. Réessayez dans une heure." } }, 'en')
  await expect(page.getByText('Too many signups right now. Try again in an hour.')).toBeVisible()
})

test('la reconnexion explique l’absence d’e-mail et l’usage d’une passkey sur téléphone', async ({ page, api, pageErrors, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit sous Linux n’a pas de passkeys, l’explication dépend de leur présence')
  void api
  await page.goto('/access?mode=restore')
  const notice = page.locator('.access-stack').getByText('Pourquoi pas d’e\u2011mail\u00a0?')
  await expect(notice).toBeVisible()
  await expect(page.getByText('Votre compte n’est lié à aucune adresse e\u2011mail')).toBeVisible()
  await expect(page.getByText('scannez le QR code avec votre téléphone')).toBeVisible()
  await settle(page)
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  expect(pageErrors).toEqual([])
})
