import type { Page } from '@playwright/test'
import { test, expect, settle, horizontalOverflow } from './fixtures'

const menu = (page: Page) => page.locator('nav.section-nav')
const current = (page: Page) => menu(page).locator('a[aria-current="location"]')

async function readingLine(page: Page, id: string) {
  return page.evaluate(target => {
    const px = (value: string) => parseFloat(value) || 0
    const section = document.getElementById(target)
    return px(getComputedStyle(document.documentElement).scrollPaddingTop) + (section ? px(getComputedStyle(section).scrollMarginTop) : 0)
  }, id)
}

test.beforeEach(async ({ page, api }) => {
  void api
  await page.goto('/securite')
  await settle(page)
})

test('le menu de la page suit la lecture', async ({ page }) => {
  await expect(current(page)).toHaveAttribute('href', '#etat')
  await page.evaluate(() => document.getElementById('infra')?.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await expect(current(page)).toHaveAttribute('href', '#infra')
  await page.evaluate(() => window.scrollBy({ top: -40, behavior: 'instant' }))
  await expect(current(page)).toHaveAttribute('href', '#verify')
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect(current(page)).toHaveAttribute('href', '#report')
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await expect(current(page)).toHaveAttribute('href', '#etat')
})

test('en bas de page, la dernière entrée reste active même si la page s’allonge ensuite', async ({ page }) => {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect(current(page)).toHaveAttribute('href', '#report')
  await page.evaluate(() => {
    const ajout = document.createElement('div')
    ajout.style.height = '60px'
    document.querySelector('.site-footer')?.append(ajout)
  })
  await page.waitForTimeout(300)
  await page.evaluate(() => window.scrollBy({ top: 20, behavior: 'instant' }))
  await page.waitForTimeout(300)
  await expect(current(page)).toHaveAttribute('href', '#report')
  await page.evaluate(() => document.getElementById('verify')?.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await expect(current(page)).toHaveAttribute('href', '#verify')
})

test('un clic amène la section juste sous la barre de navigation', async ({ page }) => {
  const link = menu(page).getByRole('link', { name: 'Ce que Veilix ne fait pas' })
  await link.click()
  await expect(page).toHaveURL(/#does-not$/)
  await expect(link).toHaveAttribute('aria-current', 'location')
  const expected = await readingLine(page, 'does-not')
  await expect.poll(async () => page.locator('#does-not').evaluate(el => Math.round(el.getBoundingClientRect().top))).toBeGreaterThanOrEqual(Math.floor(expected) - 2)
  const top = await page.locator('#does-not').evaluate(el => el.getBoundingClientRect().top)
  expect(Math.abs(top - expected)).toBeLessThanOrEqual(2)
  const covered = await page.evaluate(() => Math.max(
    document.querySelector('.site-nav')?.getBoundingClientRect().bottom ?? 0,
    getComputedStyle(document.querySelector('.section-nav') as Element).position === 'sticky' && window.innerWidth <= 860 ? document.querySelector('.section-nav')?.getBoundingClientRect().bottom ?? 0 : 0,
  ))
  expect(top).toBeGreaterThanOrEqual(covered)
  await expect(page.locator('#does-not h2')).toBeInViewport()
})

test('une ancre ouverte directement active la bonne entrée', async ({ page }) => {
  await page.goto('/securite#key')
  await settle(page)
  await expect(current(page)).toHaveAttribute('href', '#key')
})

test('le menu se parcourt au clavier et reste dans la page', async ({ page }) => {
  await expect(menu(page)).toHaveAttribute('aria-label', /.+/)
  await expect(menu(page).getByRole('link')).toHaveCount(10)
  await menu(page).getByRole('link').first().focus()
  await page.keyboard.press('Tab')
  await expect(menu(page).getByRole('link').nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#trajet$/)
  await expect(page.locator('#trajet h2')).toHaveText('Le trajet d’un e-mail avec Veilix')
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
})

test('le trajet détaillé suit le même ordre que celui de l’accueil', async ({ page }) => {
  const steps = page.locator('#trajet .journey__who')
  await expect(steps).toHaveText(['Expéditeur', 'Réception', 'Relais Veilix', 'Remise', 'Votre boîte'])
  await expect(page.locator('#trajet .journey__track')).toHaveAttribute('data-detailed', 'true')
  await expect(page.locator('#trajet .journey__arrow')).toHaveCount(4)
})

test.describe('avec les animations', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('le défilement doux garde l’entrée choisie sans passer par les autres', async ({ page }) => {
    await page.evaluate(() => {
      const seen = new Set<string>()
      const list = document.querySelector('.section-nav__list') as HTMLElement & { seen?: Set<string> }
      list.seen = seen
      new MutationObserver(() => {
        const href = list.querySelector('a[aria-current]')?.getAttribute('href')
        if (href) seen.add(href)
      }).observe(list, { subtree: true, attributes: true, attributeFilter: ['aria-current'] })
    })
    await menu(page).getByRole('link', { name: 'Infrastructure' }).click()
    await expect(page).toHaveURL(/#infra$/)
    const expected = await readingLine(page, 'infra')
    await expect.poll(async () => page.locator('#infra').evaluate(el => Math.round(el.getBoundingClientRect().top)), { timeout: 4000 }).toBeLessThanOrEqual(Math.ceil(expected) + 2)
    await page.waitForTimeout(1700)
    await expect(current(page)).toHaveAttribute('href', '#infra')
    const seen = await page.evaluate(() => [...((document.querySelector('.section-nav__list') as HTMLElement & { seen?: Set<string> }).seen ?? [])])
    expect(seen).toEqual(['#infra'])
  })
})

test('en anglais, les services de la page d’état sont traduits', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('veilix_lang', 'en'))
  await page.reload()
  await settle(page)
  await expect(page.locator('.sec-status__name')).toHaveText(['Website', 'App and email relay'])
  await expect(page.locator('#trajet h2')).toHaveText('How an email travels with Veilix')
})
