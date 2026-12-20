import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect, settle, horizontalOverflow } from './fixtures'

type Post = { slug: string; translation_of?: string; published: string; updated: string; sources: { url: string }[] }

function posts(folder: string): Post[] {
  const dir = path.join(__dirname, '..', 'content', folder)
  return readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Post)
}

const FR = posts('blog')
const EN = posts('blog-en')
const PAIRS = FR.map(fr => ({ fr, en: EN.find(p => p.translation_of === fr.slug) }))

async function switchTo(page: Page, name: 'English' | 'Français') {
  await page.locator('.site-nav__lang').click()
  await page.getByRole('menuitem', { name }).click()
}

test('chaque article français a sa traduction anglaise, avec les mêmes dates et les mêmes sources', () => {
  expect(FR.length).toBeGreaterThan(0)
  for (const { fr, en } of PAIRS) {
    expect(en, fr.slug).toBeDefined()
    expect(en!.published).toBe(fr.published)
    expect(en!.updated).toBe(fr.updated)
    expect(en!.sources.length).toBe(fr.sources.length)
  }
  expect(EN.every(p => FR.some(fr => fr.slug === p.translation_of))).toBe(true)
})

test('l’index anglais du blog liste les articles anglais', async ({ page, api }) => {
  void api
  await page.goto('/en/blog')
  await settle(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  for (const post of EN) await expect(page.locator(`.blog-card a[href="/en/blog/${post.slug}"]`)).toBeVisible()
})

for (const { fr, en } of PAIRS) {
  test(`l’article ${fr.slug} existe en anglais et le sélecteur de langue relie les deux versions`, async ({ page, api, pageErrors }) => {
    void api
    const response = await page.goto(`/en/blog/${en!.slug}`)
    expect(response?.status()).toBe(200)
    const html = (await response?.text()) ?? ''
    expect(html).toMatch(/<html[^>]*lang="en"/)
    expect(html).toContain(`hrefLang="fr-FR" href="https://veilix.fr/blog/${fr.slug}"`)
    await settle(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page).toHaveTitle(/^[^àâçéèêëîïôûùü«»]+$/)
    await expect(page.locator('nav[aria-label="Breadcrumb"]')).toContainText('Home')
    await expect(page.getByRole('link', { name: 'Lire en français' })).toHaveAttribute('href', `/blog/${fr.slug}`)
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)

    await switchTo(page, 'Français')
    await expect(page).toHaveURL(new RegExp(`/blog/${fr.slug}$`))
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
    await expect(page.getByRole('link', { name: 'Read in English' })).toHaveAttribute('href', `/en/blog/${en!.slug}`)
    const frHtml = await (await page.request.get(`/blog/${fr.slug}`)).text()
    expect(frHtml).toContain(`hrefLang="en" href="https://veilix.fr/en/blog/${en!.slug}"`)

    await switchTo(page, 'English')
    await expect(page).toHaveURL(new RegExp(`/en/blog/${en!.slug}$`))
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(pageErrors).toEqual([])
  })
}

test('les conditions de la bêta s’affichent en anglais sur la page d’accès en anglais', async ({ page, api }) => {
  void api
  await page.goto('/robots.txt')
  await page.evaluate(() => localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/access?mode=code')
  await settle(page)
  const terms = page.getByRole('region', { name: 'Beta participation terms' })
  await expect(terms).toContainText('By joining the Veilix beta')
  await expect(terms).toContainText('First feedback within 7 days')
  await expect(terms).toContainText('You can leave the beta at any time')
  await expect(terms).not.toContainText('bêta')
})
