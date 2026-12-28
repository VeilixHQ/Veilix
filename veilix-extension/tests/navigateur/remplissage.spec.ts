import type { Page } from '@playwright/test'
import { FORM, expect, icon, panel, test } from './socle.ts'

const SILENT = 'one-time-code'
const purpose = (page: Page) => page.locator('#email').evaluate(field => field.getAttribute('autocomplete'))
const pressed = (page: Page) => page.evaluate(() => {
  const seen: (string | null)[] = []
  Object.assign(window, { seen })
  document.getElementById('email')?.addEventListener('mousedown', event => seen.push((event.currentTarget as Element).getAttribute('autocomplete')))
})
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: (string | null)[] }).seen)

const NAMED = FORM.replace('id="email"', 'id="email" autocomplete="section-compte email"')

test('le remplissage du navigateur se tait dès l’appui et revient à la fermeture', async ({ pages, connect, visit }) => {
  pages.set('/', NAMED)
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await pressed(page)
  expect(await purpose(page)).toBe('section-compte email')
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  expect(await seen(page)).toEqual([SILENT])
  expect(await purpose(page)).toBe(SILENT)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  expect(await purpose(page)).toBe('section-compte email')
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  expect(await seen(page)).toEqual([SILENT, SILENT])
  await page.locator('h1').click()
  await expect(panel(page)).toHaveCount(0)
  expect(await purpose(page)).toBe('section-compte email')
})

test('venir d’un autre champ fait taire le navigateur aussi', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('[name=prenom]').click()
  await page.evaluate(silent => {
    const field = document.getElementById('email')!
    field.addEventListener('focus', () => { document.title = field.getAttribute('autocomplete') === silent ? 'muet' : 'bavard' })
    field.addEventListener('mouseup', () => { document.title += field.getAttribute('autocomplete') === silent ? ' muet' : ' bavard' })
  }, SILENT)
  await page.locator('#email').click()
  await expect(page).toHaveTitle('muet muet')
  await expect(panel(page)).toBeVisible()
})

test('écrire son adresse rend aussitôt la main au navigateur, vider le champ la reprend', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await page.keyboard.type('c')
  await expect(panel(page)).toHaveCount(0)
  expect(await purpose(page)).toBe('email')
  await page.keyboard.press('Backspace')
  await expect(panel(page)).toBeVisible()
  expect(await purpose(page)).toBe(SILENT)
})

test('le formulaire retrouve son indication dès que l’alias est inséré', async ({ pages, connect, visit }) => {
  pages.set('/', NAMED)
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('#email').click()
  await page.evaluate(() => {
    const field = document.getElementById('email') as HTMLInputElement
    field.addEventListener('input', () => { document.title = field.getAttribute('autocomplete') ?? 'rien' })
  })
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  await expect(page).toHaveTitle('section-compte email')
  expect(await purpose(page)).toBe('section-compte email')
})

test('un champ reconnu par sa seule indication garde son icône et sa proposition', async ({ pages, connect, visit }) => {
  pages.set('/', '<!doctype html><title>Boutique</title><h1>Compte</h1><input id="email" name="champ1" autocomplete="email" style="width:320px;height:44px"><div id="suite"></div>')
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await page.evaluate(() => { document.getElementById('suite')!.innerHTML = '<p>Ajout</p>' })
  await page.waitForTimeout(400)
  await expect(icon(page)).toBeVisible()
  await expect(panel(page)).toBeVisible()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias\.veilix\.fr$/)
})

test('une indication changée par la page entre-temps est respectée', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await page.locator('#email').evaluate(field => field.setAttribute('autocomplete', 'username'))
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  expect(await purpose(page)).toBe('username')
})

test('sans proposition à montrer, le remplissage du navigateur n’est pas touché', async ({ connect, visit, worker }) => {
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await pressed(page)
  await page.locator('#email').click()
  await connect()
  await worker.evaluate(() => chrome.storage.local.set({ settings: { lang: 'fr', suggest: false } }))
  const quiet = await visit()
  await expect(icon(quiet)).toBeVisible()
  await pressed(quiet)
  await quiet.locator('#email').click()
  await quiet.waitForTimeout(400)
  await expect(panel(quiet)).toHaveCount(0)
  expect(await seen(page)).toEqual([null])
  expect(await seen(quiet)).toEqual([null])
})

test('un formulaire qui refuse le remplissage retrouve exactement son état', async ({ pages, connect, visit }) => {
  pages.set('/', FORM.replace('<form ', '<form autocomplete="off" '))
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  expect(await purpose(page)).toBe(SILENT)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  expect(await purpose(page)).toBeNull()
})

test('un appui sans clic rend aussi le champ au navigateur', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  const box = (await page.locator('#email').boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  expect(await purpose(page)).toBe(SILENT)
  await page.mouse.move(box.x + 20, box.y + 300)
  await page.mouse.up()
  await page.keyboard.press('Escape')
  await page.locator('[name=prenom]').click()
  await expect(panel(page)).toHaveCount(0)
  expect(await purpose(page)).toBe('email')
})

test('l’icône ne touche pas à la page, un calque posé sur le champ ne fait pas taire le navigateur', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  const spot = (await icon(page).boundingBox())!
  await page.mouse.move(spot.x + 14, spot.y + 14)
  await page.mouse.down()
  expect(await purpose(page)).toBeNull()
  await page.mouse.up()
  await expect(panel(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await page.locator('h1').click()
  await page.evaluate(() => {
    const veil = document.createElement('div')
    veil.style.cssText = 'position:fixed;inset:0;background:#fffc;z-index:9'
    document.body.append(veil)
  })
  const box = (await page.locator('#email').boundingBox())!
  await page.mouse.click(box.x + 20, box.y + 20)
  await expect.poll(() => purpose(page)).toBe('email')
  await expect(panel(page)).toHaveCount(0)
})

test('avec un mot de passe enregistré, la proposition laisse le bas du champ au navigateur', async ({ pages, context, connect, visit }) => {
  pages.set('/connexion', '<!doctype html><title>Connexion</title><body style="padding:320px 40px 0"><form action="/session" method="post"><input id="email" type="email" name="email" style="display:block;width:320px;height:44px"><input id="mdp" type="password" name="mdp" autocomplete="current-password" style="display:block;width:320px;height:44px"></form>')
  await connect()
  const below = await visit('https://autre.test/connexion')
  await expect(icon(below)).toBeVisible()
  await below.locator('#email').click()
  await expect(panel(below)).toBeVisible()
  expect((await panel(below).boundingBox())!.y).toBeGreaterThan((await below.locator('#email').boundingBox())!.y)
  const vault = await context.newPage()
  await vault.goto('chrome://password-manager/passwords')
  await vault.evaluate(() => (chrome as unknown as { passwordsPrivate: { addPassword(entry: object): Promise<void> } }).passwordsPrivate.addPassword({ url: 'https://www.boutique.test/', username: 'camille@exemple.test', password: 'exemple-secret', note: '', useAccountStore: false }))
  await vault.close()
  const page = await visit('https://www.boutique.test/connexion')
  await expect(icon(page)).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.querySelector('#mdp')?.matches(':autofill'))).toBe(true)
  await page.locator('#email').fill('')
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  const field = (await page.locator('#email').boundingBox())!
  await expect.poll(async () => { const box = (await panel(page).boundingBox())!; return box.y + box.height <= field.y }).toBe(true)
})
