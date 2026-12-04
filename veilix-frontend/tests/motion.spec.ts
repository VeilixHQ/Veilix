import { test, expect, settle } from './fixtures'
import type { Page } from '@playwright/test'

async function contentAnimation(page: Page) {
  return page.locator('#contenu').evaluate(element => getComputedStyle(element).animationName)
}

async function openSecurity(page: Page) {
  await page.locator('a[href="/securite"]').first().evaluate(link => (link as HTMLAnchorElement).click())
  await page.waitForURL('**/securite')
  await expect(page.locator('.sec-status')).toBeVisible()
}

test('le contenu apparaît en fondu après une navigation, jamais au premier affichage', async ({ page, api }) => {
  void api
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await settle(page)
  await expect(page.locator('.page-frame')).not.toHaveAttribute('data-enter', /.*/)
  expect(await contentAnimation(page)).toBe('none')
  await openSecurity(page)
  await expect(page.locator('.page-frame')).toHaveAttribute('data-enter', 'true')
  expect(await contentAnimation(page)).toBe('page-enter')
})

test('aucune transition de page quand le système demande moins d’animations', async ({ page, api }) => {
  void api
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await settle(page)
  await openSecurity(page)
  expect(await contentAnimation(page)).toBe('none')
})
