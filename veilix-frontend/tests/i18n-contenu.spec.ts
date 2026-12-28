import type { Page } from '@playwright/test'
import { test, expect, settle } from './fixtures'
import { LOCALIZED_ROUTES } from '../lib/i18n-routes'

const PAGES = [
  { fr: '/transparence', en: '/en/transparency', title: 'Transparency: data we keep and No Logs | Veilix', h1: 'Transparency: what Veilix keeps, and what it does not', crumb: 'Transparency', faq: true },
  { fr: '/faits-verifies', en: '/en/verified-facts', title: 'Veilix: Open Source, PGP, hosted in the EU | Verified facts', h1: 'Veilix: Open Source, PGP encryption, hosted in the European Union', crumb: 'Verified facts', faq: true },
  { fr: '/feuille-de-route', en: '/en/roadmap', title: 'Roadmap: upcoming features | Veilix', h1: 'Roadmap', crumb: 'Roadmap', faq: false },
  { fr: '/kit-media', en: '/en/media-kit', title: 'Media kit: logos, colours and key facts | Veilix', h1: 'Media kit', crumb: 'Media kit', faq: false },
  { fr: '/comparatif/meilleurs-alias-email', en: '/en/comparison/best-email-alias', title: 'Best email alias service in 2026: 6 compared | Veilix', h1: 'Best email alias services in 2026: Veilix vs SimpleLogin, Proton Pass, addy.io, Firefox Relay and DuckDuckGo', crumb: 'Email alias comparison', faq: true },
  { fr: '/politique-anti-abus', en: '/en/anti-abuse-policy', title: 'Anti-abuse policy | Veilix', h1: 'Anti-abuse policy', crumb: 'Anti-abuse policy', faq: true },
  { fr: '/moyens-de-paiement', en: '/en/payment-methods', title: 'Accepted payment methods | Veilix', h1: 'Accepted payment methods', crumb: 'Payment methods', faq: true },
]

const FRENCH = /[àâçéèêëîïôûùüÿœ«»]|\b(le|la|les|des|une|est|pour|vous|votre|avec|sans|dans|sur|Accueil|Tarifs|Sécurité|Mis à jour)\b|\u00a0[:;?!]/

async function englishFooter(page: Page) {
  let text = await page.locator('footer').innerText()
  for (const foreign of await page.locator('footer [lang="fr"]').allInnerTexts()) text = text.replace(foreign, '')
  return text
}

async function chooseLang(page: Page, name: 'English' | 'Français') {
  await page.locator('.site-nav__lang').click()
  await page.getByRole('menuitem', { name }).click()
}

type LdNode = { '@type': string; inLanguage?: string; itemListElement?: { name: string }[]; mainEntity?: unknown[] }

async function jsonLd(page: Page) {
  const blocks = await page.locator('main script[type="application/ld+json"]').allTextContents()
  return blocks.flatMap(block => (JSON.parse(block)['@graph'] ?? []) as LdNode[])
}

async function tableNumbers(page: Page, path: string) {
  await page.goto(path)
  return page.locator('main table').evaluateAll(tables => tables.map(table => [...table.querySelectorAll('tbody tr')].map(row => {
    const text = (row.textContent ?? '').replace(/\b1re\b/g, '')
    return (text.match(/\d+/g) ?? []).sort().join(' ')
  })))
}

for (const p of PAGES) {
  test(`${p.en} existe en anglais, déclare ses langues et le sélecteur mène à ${p.fr} et retour`, async ({ page, api, pageErrors }) => {
    void api
    const response = await page.goto(p.en)
    expect(response?.status()).toBe(200)
    expect(await response?.text()).toMatch(/<html[^>]*lang="en"/)
    await settle(page)
    await expect(page).toHaveTitle(p.title)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('h1')).toHaveText(p.h1)
    await expect(page.locator('.content-crumbs')).toContainText('Home')
    await expect(page.locator('.content-crumbs [aria-current="page"]')).toHaveText(p.crumb)
    await expect(page.locator('p.updated')).toHaveText(/^Updated \d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://veilix.fr${p.en}`)
    await expect(page.locator('link[rel="alternate"][hreflang="fr-FR"]')).toHaveAttribute('href', `https://veilix.fr${p.fr}`)
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', `https://veilix.fr${p.en}`)
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute('href', `https://veilix.fr${p.fr}`)
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_GB')

    const nodes = await jsonLd(page)
    expect(nodes.find(node => node['@type'] === 'Article')?.inLanguage).toBe('en')
    expect(nodes.find(node => node['@type'] === 'BreadcrumbList')?.itemListElement?.map(item => item.name)).toEqual(['Home', p.crumb])
    const enFaq = nodes.find(node => node['@type'] === 'FAQPage')?.mainEntity?.length ?? 0
    expect(enFaq > 0).toBe(p.faq)
    await expect(page.locator('main details')).toHaveCount(enFaq)

    const text = [await page.locator('.site-nav').innerText(), await page.locator('main').innerText(), await englishFooter(page)].join('\n')
    expect(text).not.toMatch(FRENCH)

    const localized = new Set(LOCALIZED_ROUTES.map(route => route.fr))
    const internal = await page.locator('main a[href^="/"]').evaluateAll(links => links.map(link => (link.getAttribute('href') ?? '').split('#')[0]))
    expect(internal.filter(href => localized.has(href))).toEqual([])

    await chooseLang(page, 'Français')
    await expect(page).toHaveURL(p.fr)
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
    await expect(page.locator('.content-crumbs')).toContainText('Accueil')
    await expect(page.locator('p.updated')).toHaveText(/^Mis à jour le /)
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', `https://veilix.fr${p.en}`)
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'fr_FR')
    const frNodes = await jsonLd(page)
    expect(frNodes.find(node => node['@type'] === 'Article')?.inLanguage).toBe('fr-FR')
    expect(frNodes.find(node => node['@type'] === 'FAQPage')?.mainEntity?.length ?? 0).toBe(enFaq)
    await chooseLang(page, 'English')
    await expect(page).toHaveURL(p.en)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(pageErrors).toEqual([])
  })

  test(`${p.fr} et ${p.en} tiennent dans la largeur de l’écran`, async ({ page, api }) => {
    void api
    for (const path of [p.fr, p.en]) {
      await page.goto(path)
      await settle(page)
      const viewport = page.viewportSize()?.width ?? 0
      expect(await page.evaluate(() => window.innerWidth), path).toBe(viewport)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(viewport)
    }
  })
}

test('les tableaux anglais donnent les mêmes chiffres que les tableaux français', async ({ page, api }) => {
  void api
  for (const p of PAGES.filter(page => !['/politique-anti-abus', '/moyens-de-paiement'].includes(page.fr))) {
    const fr = await tableNumbers(page, p.fr)
    const en = await tableNumbers(page, p.en)
    expect(fr.length, p.fr).toBeGreaterThan(0)
    expect(en, p.en).toEqual(fr)
  }
})

test('les liens « Où le vérifier » pointent vers les mêmes fichiers du dépôt en anglais', async ({ page, api }) => {
  void api
  const sources = async (path: string) => {
    await page.goto(path)
    return page.locator('.facts-table tbody td:last-child a').evaluateAll(links => links.map(link => ({ href: link.getAttribute('href') ?? '', target: link.getAttribute('target'), name: link.textContent ?? '' })))
  }
  const fr = await sources('/faits-verifies')
  const en = await sources('/en/verified-facts')
  expect(en).toHaveLength(fr.length)
  en.forEach((link, i) => {
    const original = fr[i]
    if (original.href.startsWith('/')) {
      expect(link.href).toBe(LOCALIZED_ROUTES.find(route => route.fr === original.href)?.en)
      expect(link.target).toBeNull()
    } else {
      expect(link.href).toBe(original.href)
      expect(link.href).toMatch(/^https:\/\/github\.com\/VeilixHQ\/Veilix\/blob\/main\//)
      expect(link.target).toBe('_blank')
      expect(original.name).toMatch(/ \(nouvel onglet\)$/)
      expect(link.name).toMatch(/ \(opens in a new tab\)$/)
    }
  })
  const external = await page.locator('main a[target="_blank"]').evaluateAll(links => links.map(link => link.textContent ?? ''))
  expect(external.length).toBeGreaterThan(fr.length)
  for (const name of external) expect(name).toMatch(/\(opens in a new tab\)$/)
})

test('le comparatif anglais garde la structure du tableau, les offres et les concurrents', async ({ page, api }) => {
  void api
  const shape = async (path: string) => {
    await page.goto(path)
    const table = page.locator('.compare-table--wide')
    return {
      head: await table.locator('thead th').allTextContents(),
      cells: await table.locator('tbody tr').evaluateAll(rows => rows.map(row => row.children.length)),
      plans: await table.locator('.compare-table__plan').allTextContents(),
      ours: await table.locator('.compare-table__ours').count(),
    }
  }
  const fr = await shape('/comparatif/meilleurs-alias-email')
  const en = await shape('/en/comparison/best-email-alias')
  expect(en.head.slice(1)).toEqual(fr.head.slice(1))
  expect(en.cells).toEqual(fr.cells)
  expect(en.ours).toBe(fr.ours)
  expect(fr.plans).toEqual(['Adresse de contact facultative dès la bêta publique', 'Illimités avec le Pack de lancement', 'Dès l’offre Pro', 'Pack de lancement', 'Pack de lancement', 'Pack de lancement', 'Pack de lancement\u00a0: 49\u00a0€/an'])
  expect(en.plans).toEqual(['Contact address optional from the public beta', 'Unlimited with the Launch pack', 'From the Pro plan', 'Launch pack', 'Launch pack', 'Launch pack', 'Launch pack: €49/year'])
  await expect(page.locator('.compare-table--wide')).toContainText('Pro: €4.50/month or €36/year')
  await expect(page.locator('.compare-table--wide')).toContainText('Pass Plus: $35.88/year')
  await expect(page).toHaveTitle(/^Best email alias service in 2026/)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /best email alias services/i)
})

test('le kit média anglais garde les fichiers, les téléchargements et les couleurs', async ({ page, api }) => {
  void api
  const kit = async (path: string) => {
    await page.goto(path)
    return {
      downloads: await page.locator('.kit-card__link').evaluateAll(links => links.map(link => [link.getAttribute('href'), link.hasAttribute('download')])),
      images: await page.locator('.kit-card__logo').evaluateAll(images => images.map(image => decodeURIComponent(image.getAttribute('src') ?? ''))),
      colors: await page.locator('.kit-grid--colors code').allTextContents(),
    }
  }
  const fr = await kit('/kit-media')
  const en = await kit('/en/media-kit')
  expect(fr.downloads.length).toBe(5)
  expect(en).toEqual(fr)
  await expect(page.locator('.kit-card__link').first()).toHaveText('Download')
})

test('les ancres des sections sont les mêmes dans les deux langues et suivent le changement de langue', async ({ page, api }) => {
  void api
  const ids = async (path: string) => {
    await page.goto(path)
    return page.locator('main [id]').evaluateAll(elements => elements.map(element => element.id).filter(id => id !== 'contenu'))
  }
  for (const p of PAGES) {
    const fr = await ids(p.fr)
    expect(fr.length, p.fr).toBeGreaterThan(2)
    expect(await ids(p.en), p.en).toEqual(fr)
  }
  await page.goto('/en/verified-facts')
  await expect(page.locator('main a[href="/en/transparency#souverainete"]')).toHaveCount(1)
  await page.goto('/en/transparency#souverainete')
  await settle(page)
  await chooseLang(page, 'Français')
  await expect(page).toHaveURL('/transparence#souverainete')
  await expect(page.locator('#souverainete')).toBeInViewport()
})
