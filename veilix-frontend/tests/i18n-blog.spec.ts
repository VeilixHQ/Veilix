import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect, settle, horizontalOverflow } from './fixtures'

type Post = { slug: string; title: string; translation_of?: string; published: string; updated: string; sections: { heading: string }[]; faq: { q: string }[]; sources: { url: string }[] }
type LdNode = { '@type': string; name?: string; item?: string; inLanguage?: string; itemListElement?: LdNode[]; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] }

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

const ARTICLES = [...FR.map(post => ({ post, base: '/blog', home: 'https://veilix.fr', lang: 'fr-FR' })), ...EN.map(post => ({ post, base: '/en/blog', home: 'https://veilix.fr/en', lang: 'en' }))]

for (const { post, base, home, lang } of ARTICLES) {
  test(`l’article ${post.slug} a un sommaire, un fil d’Ariane et des données structurées exacts`, async ({ page, api, pageErrors }) => {
    void api
    const path = `${base}/${post.slug}`
    await page.goto(path)
    await settle(page)
    const contents = page.locator('.article-toc')
    await contents.locator('summary').click()
    await expect(contents.getByRole('link')).toHaveCount(post.sections.length + 1)
    const anchors = await contents.getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href')?.slice(1) ?? ''))
    expect(new Set(anchors).size).toBe(anchors.length)
    for (const id of anchors) await expect(page.locator(`h2[id="${id}"]`), id).toHaveCount(1)
    await expect(page.locator('.content-crumbs').getByRole('link', { name: 'Blog' })).toHaveAttribute('href', base)

    const nodes = (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap(text => JSON.parse(text)['@graph'] ?? []) as LdNode[]
    expect(nodes.find(node => node['@type'] === 'Article')?.inLanguage).toBe(lang)
    const crumbs = nodes.find(node => node['@type'] === 'BreadcrumbList')?.itemListElement?.map(item => [item.name, item.item])
    expect(crumbs).toEqual([[lang === 'en' ? 'Home' : 'Accueil', home], ['Blog', `https://veilix.fr${base}`], [post.title, `https://veilix.fr${path}`]])
    const questions = nodes.find(node => node['@type'] === 'FAQPage')?.mainEntity ?? []
    expect(questions.map(item => item.name)).toEqual(post.faq.map(item => item.q))
    for (const item of questions) expect(item.acceptedAnswer.text, item.name).not.toMatch(/\]\(|\*\*/)
    await expect(page.locator('main')).not.toContainText(/\]\(|\*\*|\|---/)
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(1)
    expect(pageErrors).toEqual([])
  })
}

test('les liens internes des articles et de la FAQ mènent à des pages qui existent', async ({ page, api }) => {
  void api
  const targets = new Set<string>()
  for (const path of ['/faq', '/en/faq', ...ARTICLES.map(({ post, base }) => `${base}/${post.slug}`)]) {
    await page.goto(path)
    for (const href of await page.locator('main a[href^="/"]').evaluateAll(links => links.map(link => link.getAttribute('href') ?? ''))) targets.add(href.split('#')[0])
  }
  for (const href of targets) expect((await page.request.get(href, { maxRedirects: 0 })).status(), href).toBe(200)
})
