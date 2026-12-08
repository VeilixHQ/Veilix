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
  expect(order).toEqual(['home-hero', 'demo-section', 'features', 'showcase', 'journey', 'proofs', 'final'])
  const primaries = page.locator('main a.ui-btn--primary')
  await expect(primaries).toHaveCount(3)
  expect(new Set(await primaries.allInnerTexts()).size).toBe(1)
})

test('les six fonctionnalités sont rangées en trois usages et mènent aux offres', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const section = page.locator('.features')
  expect(await section.locator('h3').allInnerTexts()).toEqual(['Protéger votre adresse', 'Maîtriser vos échanges', 'Garder le contrôle'])
  const titles = section.locator('.features__item h4')
  await expect(titles).toHaveCount(6)
  const names = await titles.evaluateAll(nodes => nodes.map(node => node.firstChild?.textContent?.trim()))
  expect(names).toEqual(['Un alias par site', 'Alertes de fuite', 'Relais vers votre boîte', 'Répondre depuis l’alias', 'Bloquer et désactiver', 'Chiffrement PGP'])
  await expect(section.locator('.features__pack')).toHaveCount(2)
  await expect(section.getByRole('link', { name: 'Comparer les offres' })).toHaveAttribute('href', '/pricing')
})

test('la démo propose de créer un alias quand l’inscription est ouverte', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  await expect(page.locator('.demo-section').getByRole('link', { name: 'Créer mon premier alias' })).toHaveAttribute('href', '/access?mode=new')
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
  expect(await journey.locator('.journey__who').allInnerTexts()).toEqual(['Expéditeur', 'Mailgun reçoit', 'Relais Veilix', 'Mailgun remet', 'Votre boîte'])
  await expect(journey.getByText('Ne connaît que votre alias.')).toBeVisible()
  await expect(journey.getByText('Railway, Amsterdam')).toBeVisible()
  await expect(journey.getByRole('heading', { name: 'Jamais conservé' })).toBeVisible()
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

test('les preuves affichent les étoiles et l’état réels', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const proofs = page.locator('.proofs')
  await proofs.scrollIntoViewIfNeeded()
  await expect(proofs.getByText('4 étoiles sur GitHub')).toBeVisible()
  await expect(proofs.getByText('Tous les services fonctionnent')).toBeVisible()
  const claims = proofs.locator('.proofs__claim')
  await expect(claims).toHaveCount(4)
  expect(await claims.evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual(['/securite#key', '/securite#key', '/securite#chiffrement', '/pricing'])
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

test('les preuves affichent les deux engagements reliés à la continuité', async ({ page, api }) => {
  void api
  await page.goto('/')
  await settle(page)
  const block = page.locator('.proofs__commitments')
  await expect(block.getByRole('heading', { name: 'Nos engagements' })).toBeVisible()
  const links = block.locator('a.proofs__commitment')
  await expect(links).toHaveCount(2)
  await expect(links.nth(0)).toHaveText('Exportez toutes vos données, à tout moment')
  await expect(links.nth(1)).toHaveText('Prévenu 60 jours avant toute fermeture')
  for (const i of [0, 1]) await expect(links.nth(i)).toHaveAttribute('href', '/transparence#continuite')
})
