import { test, expect, settle, API_ORIGIN } from './fixtures'

test('la vitrine utilise les vrais composants sans jamais appeler l’API', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const calls: string[] = []
  page.on('request', request => { if (request.url().startsWith(API_ORIGIN)) calls.push(request.url()) })
  const showcase = page.locator('.showcase')
  await showcase.scrollIntoViewIfNeeded()
  await expect(showcase.getByText('Exemple', { exact: true })).toBeVisible()
  await expect(showcase.locator('.alias-row')).toHaveCount(4)
  await expect(showcase.locator('.showcase__count')).toHaveText('4 alias, 3 actifs')

  await showcase.locator('label:has(#alias-toggle-3)').click()
  await expect(showcase.locator('#alias-toggle-3')).not.toBeChecked()
  await expect(showcase.locator('.showcase__count')).toHaveText('4 alias, 2 actifs')

  await showcase.getByRole('button', { name: 'Ajouter une note à f2m6c8yb5k@alias.veilix.fr' }).click()
  await showcase.getByRole('textbox', { name: /Note de l’alias f2m6c8yb5k/ }).fill('Forum photo')
  await page.keyboard.press('Enter')
  await expect(showcase.getByRole('button', { name: 'Modifier la note : Forum photo' })).toBeVisible()

  await showcase.getByRole('searchbox').fill('banque')
  await expect(showcase.locator('.alias-row')).toHaveCount(1)
  await showcase.getByRole('searchbox').fill('introuvable')
  await expect(showcase.getByText('Aucun alias de l’exemple ne correspond.')).toBeVisible()

  await showcase.getByRole('button', { name: 'Réinitialiser l’exemple' }).click()
  await expect(showcase.locator('.alias-row')).toHaveCount(4)
  await expect(showcase.locator('.showcase__count')).toHaveText('4 alias, 3 actifs')
  expect(calls).toEqual([])
})

test('l’accueil suit l’ordre prévu avec un seul libellé principal', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const order = await page.locator('main > section').evaluateAll(sections => sections.map(section => section.className.split(' ').find((name: string) => name !== 'home-section') ?? ''))
  expect(order).toEqual(['home-hero', 'demo-section', 'compare-section', 'tl', 'showcase', 'journey', 'proofs', 'final'])
  const primaries = page.locator('main a.ui-btn--primary')
  await expect(primaries).toHaveCount(3)
  expect(new Set(await primaries.allInnerTexts()).size).toBe(1)
})

test('l’accueil montre ce que coûte une adresse donnée partout, en quatre situations distinctes', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/')
  await settle(page)
  const section = page.locator('section.compare-section')
  await expect(section.getByRole('heading', { level: 2 })).toHaveText('Ce que coûte une adresse donnée partout.')
  const table = section.getByRole('table', { name: /Comparaison entre une adresse personnelle/ })
  await expect(table.getByRole('rowheader')).toHaveCount(4)
  await expect(table.getByRole('columnheader')).toHaveText(['Ce qui arrive', 'Votre adresse personnelle', 'Un alias Veilix par site'])
  await expect(table.getByRole('row', { name: /se fait voler ses données/ })).toContainText('Le fichier volé contient l’alias, pas votre adresse')
  await expect(table.getByRole('row', { name: /Du spam arrive/ })).toContainText('quel site l’a laissé partir')
  await expect(table.getByRole('row', { name: /après la désinscription/ })).toContainText('Un lien dans l’e-mail permet de le bloquer')
  await expect(table.getByRole('row', { name: /régies publicitaires/ })).toContainText('elle ne permet plus de relier vos comptes')
  await expect(table).not.toContainText('vos alias restent')
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.reload()
  await settle(page)
  await expect(page.locator('section.compare-section').getByRole('row', { name: /Ad networks track your address/ })).toContainText('it can no longer be used to link your accounts')
  expect(pageErrors).toEqual([])
})

test('la frise présente sept fonctionnalités et mène aux offres', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const titles = page.locator('.tl-item h3')
  await expect(titles).toHaveCount(7)
  const names = await titles.evaluateAll(nodes => nodes.map(node => node.firstChild?.textContent?.trim()))
  expect(names).toEqual(['Un alias par site', 'Relais vers votre boîte', 'Répondre depuis l’alias', 'Garder le contrôle', 'Alertes de fuite', 'Chiffrement PGP', 'Domaines personnalisés'])
  await expect(page.locator('.tl').getByRole('link', { name: 'Comparer les offres' })).toHaveAttribute('href', '/pricing')
})

test('la démo propose de créer un alias quand l’inscription est ouverte', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  await expect(page.locator('.demo-section').getByRole('link', { name: 'Essayer gratuitement 14 jours' })).toHaveAttribute('href', '/access?mode=new')
})

test('la démo renvoie vers la vitrine quand l’inscription est fermée', async ({ page, api }) => {
  void api
  await page.route(`${API_ORIGIN}/beta/status**`, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signup_open: false, phase: 'beta', spots_left: null }) }))
  await page.goto('/')
  await settle(page)
  const link = page.locator('.demo-section').getByRole('link', { name: 'Essayer le tableau de bord' })
  await expect(link).toHaveAttribute('href', '#vitrine')
  await expect(page.locator('#vitrine')).toHaveClass(/showcase/)
})

test('le trajet montre les cinq étapes réelles et ce qui est conservé', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const journey = page.locator('#trajet')
  const steps = journey.locator('.journey__step')
  await expect(steps).toHaveCount(5)
  expect(await journey.locator('.journey__who').allInnerTexts()).toEqual(['Expéditeur', 'Réception', 'Relais Veilix', 'Remise', 'Votre boîte'])
  await expect(journey.getByText('Ne connaît que votre alias.')).toBeVisible()
  await expect(journey.getByText('Hetzner, Falkenstein')).toBeVisible()
  await expect(journey.getByRole('heading', { name: 'Jamais conservé par Veilix' })).toBeVisible()
  await expect(journey.getByRole('heading', { name: 'Conservé, le strict nécessaire' })).toBeVisible()
  await expect(journey.getByRole('link', { name: 'Lire la page Transparence' })).toHaveAttribute('href', '/transparence')
})

test('le trajet repart en boucle et chaque icône s’allume au passage de l’enveloppe', async ({ page, api }) => {
  void api
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await settle(page)
  const journey = page.locator('#trajet')
  const steps = journey.locator('.journey__step')
  await expect(steps.first()).toHaveAttribute('data-lit', 'true')
  for (let i = 1; i < 5; i++) await expect(steps.nth(i)).toHaveAttribute('data-lit', 'false')
  await journey.locator('.journey__track').scrollIntoViewIfNeeded()
  await expect(journey).toHaveAttribute('data-running', 'true')
  await expect(journey.locator('.journey__link[data-moving="true"]')).toHaveCount(1, { timeout: 2000 })
  await expect(steps.nth(4)).toHaveAttribute('data-lit', 'true', { timeout: 6000 })
  await expect(steps.nth(1)).toHaveAttribute('data-lit', 'false', { timeout: 3000 })
  await expect(steps.first()).toHaveAttribute('data-lit', 'true')
  await expect(steps.nth(4)).toHaveAttribute('data-lit', 'true', { timeout: 6000 })
  await journey.getByRole('button', { name: 'Mettre en pause l’animation' }).click()
  await expect(journey).toHaveAttribute('data-running', 'false')
  await expect(journey.getByRole('button', { name: 'Lancer l’animation' })).toBeVisible()
})

test('le trajet est entièrement visible sans animation quand le mouvement est réduit', async ({ page, api }) => {
  void api
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await settle(page)
  const journey = page.locator('#trajet')
  const steps = journey.locator('.journey__step')
  for (let i = 0; i < 5; i++) await expect(steps.nth(i)).toHaveAttribute('data-lit', 'true')
  await journey.locator('.journey__track').scrollIntoViewIfNeeded()
  await expect(journey).toHaveAttribute('data-running', 'false')
  await expect(journey.getByRole('button', { name: 'Lancer l’animation' })).toBeVisible()
})

test('les interrupteurs de la vitrine basculent immédiatement', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const showcase = page.locator('.showcase')
  await showcase.scrollIntoViewIfNeeded()
  await showcase.locator('label:has(#alias-toggle-1)').click()
  await expect(showcase.locator('#alias-toggle-1')).not.toBeChecked({ timeout: 100 })
  await expect(showcase.locator('#alias-toggle-1')).toBeEnabled()
})

test('le pied de page présente quatre colonnes de quatre pages', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const columns = page.locator('.site-footer__grid > nav')
  await expect(columns).toHaveCount(4)
  expect(await columns.locator('h2').allInnerTexts()).toEqual(['Produit', 'Confiance', 'Guides', 'Veilix'])
  for (let i = 0; i < 4; i++) await expect(columns.nth(i).locator('li')).toHaveCount(4)
  await expect(page.locator('.site-footer .social')).toHaveCount(3)
})

test('le pied de page montre les moyens de paiement et mène à leur page', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/')
  await settle(page)
  const pay = page.getByRole('list', { name: 'Moyens de paiement acceptés' })
  await pay.scrollIntoViewIfNeeded()
  expect(await pay.getByRole('img').evaluateAll(imgs => imgs.map(img => img.getAttribute('alt')))).toEqual(['Visa', 'Mastercard', 'American Express', 'Apple Pay', 'Google Pay'])
  for (const img of await pay.getByRole('img').all()) {
    await img.scrollIntoViewIfNeeded()
    await expect.poll(() => img.evaluate(el => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  }
  await page.locator('.site-footer').getByRole('link', { name: 'et bien plus' }).click()
  await expect(page).toHaveURL(/\/moyens-de-paiement$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Moyens de paiement acceptés')
  await expect(page.locator('main .pay-brands--labelled').first().locator('li')).toHaveCount(7)
  expect(pageErrors).toEqual([])
})

test('le lien et bien plus suit la langue anglaise', async ({ page, api }) => {
  void api
  await page.goto('/en')
  await settle(page)
  const more = page.locator('.site-footer').getByRole('link', { name: 'and more' })
  await expect(more).toHaveAttribute('href', '/en/payment-methods')
  await expect(page.getByRole('list', { name: 'Accepted payment methods' }).getByRole('img')).toHaveCount(5)
})

test('les preuves affichent les étoiles et l’état réels', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const proofs = page.locator('.proofs')
  await proofs.scrollIntoViewIfNeeded()
  await expect(proofs.getByText('4 étoiles sur GitHub')).toBeVisible()
  await expect(proofs.getByText('Tous les services fonctionnent')).toBeVisible()
  await expect(proofs.getByRole('link', { name: 'Vérifier', exact: false })).toHaveCount(4)
  const github = proofs.getByRole('link', { name: /VeilixHQ\/Veilix/ })
  await expect(github).toHaveAttribute('href', 'https://github.com/VeilixHQ/Veilix')
  await expect(github).toHaveAttribute('target', '_blank')
})

test('les preuves n’affirment rien sans données', async ({ page, api }) => {
  void api
  await page.route('**/api/github-stars', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ stars: null }) }))
  await page.route('**/api/status', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: null }) }))
  await page.goto('/')
  await settle(page)
  const proofs = page.locator('.proofs')
  await proofs.scrollIntoViewIfNeeded()
  await expect(proofs.getByRole('link', { name: /Consulter la page d’état/ })).toBeVisible()
  await expect(proofs.getByText(/étoile/)).toHaveCount(0)
  await expect(proofs.getByText('Tous les services fonctionnent')).toHaveCount(0)
})
