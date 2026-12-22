import { test, expect, settle } from './fixtures'
import type { Page } from '@playwright/test'

test.use({
  launchOptions: [async ({ launchOptions }, use) => {
    await use({ ...launchOptions, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  }, { scope: 'worker' }],
})

const stage = (page: Page) => page.locator('.veil-stage')
const status = (page: Page) => page.locator('.veil-status')
const press = (page: Page, name: string) => page.locator('.veil-actions').getByRole('button', { name }).click()

async function openLive(page: Page, path = '/') {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(path)
  await stage(page).scrollIntoViewIfNeeded()
  await expect(stage(page)).toHaveAttribute('data-live', 'true', { timeout: 30_000 })
}

test('le voile raconte l’envoi puis le blocage, au rythme de l’enveloppe', async ({ page, api, pageErrors }) => {
  void api
  test.setTimeout(90_000)
  await openLive(page)
  await expect(status(page)).toHaveText(/La boutique écrit à votre alias/, { timeout: 15_000 })
  await expect(status(page)).toHaveText(/Veilix transmet l’e-mail/, { timeout: 15_000 })
  await expect(stage(page)).toHaveAttribute('data-pose', 'delivered', { timeout: 20_000 })
  await expect(status(page)).toHaveText(/Remis, sans dévoiler votre adresse/)
  await expect(page.locator('.veil-call')).toHaveAttribute('data-calling', 'true')
  await press(page, 'Bloquer l’alias')
  await expect(status(page)).toHaveText(/Alias bloqué/)
  await expect(page.locator('.veil-call')).toHaveAttribute('data-calling', 'false')
  await expect(stage(page)).toHaveAttribute('data-pose', 'blocked', { timeout: 20_000 })
  await expect(status(page)).toHaveText(/Rien n’arrive dans votre boîte/)
  await expect(page.locator('.veil-stage__hint')).toHaveAttribute('data-shown', 'true')
  await press(page, 'Débloquer l’alias')
  await expect(stage(page)).toHaveAttribute('data-pose', 'delivered', { timeout: 20_000 })
  expect(pageErrors).toEqual([])
})

test('appuyer en rafale ne fait jamais disparaître l’enveloppe', async ({ page, api, pageErrors }) => {
  void api
  test.setTimeout(90_000)
  await openLive(page)
  for (let i = 0; i < 8; i++) await press(page, 'Rejouer')
  await expect(stage(page)).toHaveAttribute('data-pose', 'delivered', { timeout: 25_000 })
  for (let i = 0; i < 5; i++) await page.locator('.veil-call button').click()
  await expect(stage(page)).toHaveAttribute('data-pose', 'blocked', { timeout: 25_000 })
  await expect(status(page)).toHaveText(/Veilix arrête l’e-mail/)
  expect(pageErrors).toEqual([])
})

test('un appui anime l’enveloppe même quand la scène est presque hors de l’écran', async ({ page, api }) => {
  void api
  test.setTimeout(90_000)
  await openLive(page)
  await stage(page).evaluate(element => {
    const box = element.getBoundingClientRect()
    window.scrollTo(0, window.scrollY + box.top + box.height * 0.8)
  })
  await page.locator('.veil-actions').getByRole('button', { name: 'Bloquer l’alias' }).evaluate(button => (button as HTMLButtonElement).click())
  await expect(stage(page)).toHaveAttribute('data-pose', 'blocked', { timeout: 25_000 })
})

test('le voile fonctionne en images fixes quand le mouvement est réduit', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/')
  await settle(page)
  await expect(stage(page).locator('canvas')).toHaveCount(0)
  await expect(status(page)).toHaveText(/Remis, sans dévoiler votre adresse/)
  await expect(page.locator('.veil-actions').getByRole('button', { name: 'Rejouer' })).toHaveCount(0)
  const poster = page.locator('.veil-stage__poster')
  await expect(poster).toHaveCSS('background-image', /remis-fr\.webp/)
  await press(page, 'Bloquer l’alias')
  await expect(poster).toHaveCSS('background-image', /bloque-fr\.webp/)
  await expect(status(page)).toHaveText(/Rien n’arrive dans votre boîte/)
  expect(pageErrors).toEqual([])
})

test('le voile se replie sur les images sans WebGL, en anglais aussi', async ({ page, api, pageErrors }) => {
  void api
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === 'webgl2' ? null : (original as (...args: unknown[]) => unknown).call(this, kind, ...rest)
    } as typeof original
  })
  await page.goto('/en')
  await stage(page).scrollIntoViewIfNeeded()
  await expect(status(page)).toHaveText(/Delivered/, { timeout: 20_000 })
  await expect(stage(page)).toHaveAttribute('data-live', 'false')
  await press(page, 'Block the alias')
  await expect(page.locator('.veil-stage__poster')).toHaveCSS('background-image', /bloque-en\.webp/)
  await expect(status(page)).toHaveText(/Nothing reaches your inbox/)
  expect(pageErrors).toEqual([])
})

test('quitter l’accueil libère la scène, y revenir la relance', async ({ page, api, pageErrors }) => {
  void api
  test.setTimeout(90_000)
  await openLive(page)
  await page.locator('a[href="/securite"]').first().evaluate(link => (link as HTMLAnchorElement).click())
  await page.waitForURL('**/securite')
  await expect(page.locator('canvas')).toHaveCount(0)
  await page.goBack()
  await stage(page).scrollIntoViewIfNeeded()
  await expect(stage(page)).toHaveAttribute('data-live', 'true', { timeout: 30_000 })
  await expect(stage(page).locator('canvas')).toHaveCount(1)
  expect(pageErrors).toEqual([])
})
