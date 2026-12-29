import type { Page } from '@playwright/test'
import { test, expect, settle, signIn, API_ORIGIN } from './fixtures'
import { LOCALIZED_ROUTES } from '../lib/i18n-routes'
import { FAQS } from '../lib/pricing-faq'

const GUIDES = [
  { fr: '/email-jetable', en: '/en/disposable-email', title: /^Disposable email: limits and a lasting alternative/ },
  { fr: '/temp-mail', en: '/en/temp-mail', title: /^Temp mail: free temporary email services compared/ },
  { fr: '/alias-email-anonyme', en: '/en/anonymous-email-alias', title: /^Anonymous email alias: create one alias per site/ },
  { fr: '/adresse-mail-piratee', en: '/en/hacked-email-address', title: /^How do I know if my email address has been hacked\?/ },
  { fr: '/mot-de-passe-compromis', en: '/en/compromised-password', title: /^Compromised password: check whether it has leaked/ },
]

const FRENCH = /[àâçéèêëîïôûùüÿœ]|\b(le|la|les|des|une|est|pour|vous|votre|avec|sans|dans|sur|Accueil|Tarifs|Sécurité)\b/

const TITLES = [
  { path: '/', fr: 'Veilix\u00a0: alias email, une adresse différente par site', en: 'Veilix: email aliases, a different address for each site' },
  { path: '/pricing', fr: 'Tarifs\u00a0: alias email à 36\u00a0€ par an, essai 14 jours | Veilix', en: 'Pricing: email aliases at €36 per year, 14-day trial | Veilix' },
  { path: '/securite', fr: 'Sécurité des alias email\u00a0: chiffrement et clé | Veilix', en: 'Email alias security: encryption and key | Veilix' },
  { path: '/faq', fr: 'Questions fréquentes sur les alias email | Veilix', en: 'Frequently asked questions about email aliases | Veilix' },
  { path: '/a-propos', fr: 'À propos du service d’alias email | Veilix', en: 'About the email alias service | Veilix' },
  { path: '/contact', fr: 'Contact\u00a0: assistance, sécurité et partenariats | Veilix', en: 'Contact: support, security and partnerships | Veilix' },
  { path: '/retractation', fr: 'Rétractation\u00a0: exercer votre droit en ligne | Veilix', en: 'Withdrawal: exercise your right online | Veilix' },
  { path: '/resiliation', fr: 'Résiliation\u00a0: arrêter votre abonnement en ligne | Veilix', en: 'Cancellation: end your subscription online | Veilix' },
  { path: '/mentions-legales', fr: 'Mentions légales | Veilix', en: 'Legal notice: publisher and hosting | Veilix' },
  { path: '/conditions-utilisation', fr: /^Conditions d[’']utilisation \| Veilix$/, en: 'Terms of use and terms of sale | Veilix' },
  { path: '/confidentialite', fr: 'Politique de confidentialité | Veilix', en: 'Privacy policy: your data and GDPR rights | Veilix' },
  { path: '/beta', fr: 'Bêta publique\u00a0: ouverte à tous le 5 janvier 2027 | Veilix', en: 'Public beta: open to everyone on 5 January 2027 | Veilix' },
  { path: '/confirm', fr: 'Veilix\u00a0: alias email, une adresse différente par site', en: 'Veilix: email aliases, a different address for each site' },
  { path: '/action', fr: 'Veilix\u00a0: alias email, une adresse différente par site', en: 'Veilix: email aliases, a different address for each site' },
  { path: '/access', fr: 'Veilix\u00a0: alias email, une adresse différente par site', en: 'Veilix: email aliases, a different address for each site' },
  { path: '/page-inexistante', fr: 'Page introuvable | Veilix', en: 'Page not found | Veilix' },
]

async function setStoredLang(page: Page, lang: 'fr' | 'en') {
  await page.goto('/robots.txt')
  await page.evaluate(l => window.localStorage.setItem('veilix_lang', l), lang)
}

async function englishFooter(page: Page) {
  let text = await page.locator('footer').innerText()
  for (const foreign of await page.locator('footer [lang="fr"]').allInnerTexts()) text = text.replace(foreign, '')
  return text
}

async function chooseLang(page: Page, name: 'English' | 'Français') {
  await page.locator('.site-nav__lang').click()
  await page.getByRole('menuitem', { name }).click()
}

for (const guide of GUIDES) {
  test(`le guide ${guide.en} existe en anglais et le sélecteur mène à sa version française`, async ({ page, api, pageErrors }) => {
    void api
    const response = await page.goto(guide.en)
    expect(response?.status()).toBe(200)
    expect(await response?.text()).toMatch(/<html[^>]*lang="en"/)
    await settle(page)
    await expect(page).toHaveTitle(guide.title)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('link[rel="alternate"][hreflang="fr-FR"]')).toHaveAttribute('href', `https://veilix.fr${guide.fr}`)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://veilix.fr${guide.en}`)
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_GB')
    const text = [await page.locator('.site-nav').innerText(), await page.locator('main').innerText(), await englishFooter(page)].join('\n')
    expect(text).not.toMatch(FRENCH)
    await chooseLang(page, 'Français')
    await expect(page).toHaveURL(guide.fr)
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
    await expect(page.locator('.content-crumbs')).toContainText('Accueil')
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', `https://veilix.fr${guide.en}`)
    await chooseLang(page, 'English')
    await expect(page).toHaveURL(guide.en)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(pageErrors).toEqual([])
  })
}

test('une page traduite par route garde sa langue quelle que soit la langue enregistrée', async ({ page, api }) => {
  void api
  await setStoredLang(page, 'en')
  await page.goto('/email-jetable')
  await settle(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.locator('.site-nav__links')).toContainText('Tarifs')
  await expect(page.locator('.content-crumbs')).toContainText('Accueil')
  await setStoredLang(page, 'fr')
  await page.goto('/en/disposable-email')
  await settle(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('.content-crumbs')).toContainText('Home')
  await expect(page.locator('.site-footer')).toContainText('All rights reserved')
})

test('le sélecteur garde la section affichée en changeant de langue', async ({ page, api }) => {
  void api
  await page.goto('/email-jetable#comparatif')
  await settle(page)
  await chooseLang(page, 'English')
  await expect(page).toHaveURL('/en/disposable-email#comparatif')
})

test('le sélecteur mène à la traduction d’un article de blog', async ({ page, api }) => {
  void api
  await page.goto('/blog/arreter-le-spam')
  await settle(page)
  await chooseLang(page, 'English')
  await expect(page).toHaveURL('/en/blog/stop-spam-emails')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await chooseLang(page, 'Français')
  await expect(page).toHaveURL('/blog/arreter-le-spam')
})

test('sur les tarifs, le sélecteur mène à la page anglaise et localise les liens', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await settle(page)
  await chooseLang(page, 'English')
  await expect(page).toHaveURL('/en/pricing')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Pricing: email aliases at €36 per year, 14-day trial | Veilix')
  const footer = page.locator('.site-footer')
  await expect(footer.getByRole('link', { name: 'Transparency' })).toHaveAttribute('href', '/en/transparency')
  await expect(footer.getByRole('link', { name: 'Disposable email or alias' })).toHaveAttribute('href', '/en/disposable-email')
  await expect(footer.getByRole('link', { name: 'Blog' })).toHaveAttribute('href', '/en/blog')
  await footer.getByRole('link', { name: 'Anonymous email alias' }).click()
  await expect(page).toHaveURL('/en/anonymous-email-alias')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await chooseLang(page, 'Français')
  await expect(page).toHaveURL('/alias-email-anonyme')
  await page.locator('.site-footer').getByRole('link', { name: 'Tarifs' }).click()
  await expect(page).toHaveURL('/pricing')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page).toHaveTitle('Tarifs\u00a0: alias email à 36\u00a0€ par an, essai 14 jours | Veilix')
  expect(pageErrors).toEqual([])
})

for (const lang of ['fr', 'en'] as const) {
  test(`le titre d’onglet des pages bilingues est en ${lang === 'fr' ? 'français' : 'anglais'}`, async ({ page, api }) => {
    void api
    await setStoredLang(page, lang)
    for (const entry of TITLES) {
      await page.goto(entry.path)
      await expect(page.locator('html')).toHaveAttribute('lang', lang)
      await expect(page).toHaveTitle(entry[lang])
    }
  })
}

test('le titre d’onglet suit le sélecteur sur la page À propos', async ({ page, api }) => {
  void api
  await page.goto('/a-propos')
  await settle(page)
  await expect(page).toHaveTitle('À propos du service d’alias email | Veilix')
  await chooseLang(page, 'English')
  await expect(page).toHaveURL('/en/about')
  await expect(page).toHaveTitle('About the email alias service | Veilix')
  await chooseLang(page, 'Français')
  await expect(page).toHaveURL('/a-propos')
  await expect(page).toHaveTitle('À propos du service d’alias email | Veilix')
})

test('le tableau de bord propose le sélecteur de langue et passe en anglais', async ({ page, api, pageErrors }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await settle(page)
  await expect(page.locator('.site-nav__lang')).toBeVisible()
  await chooseLang(page, 'English')
  await expect(page).toHaveURL('/dashboard')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Veilix: email aliases, a different address for each site')
  await expect(page.locator('.site-nav__links')).toContainText('Settings')
  await page.goto('/settings')
  await expect(page.locator('.site-nav__lang')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  expect(pageErrors).toEqual([])
})

test('l’administration affiche son titre d’onglet en anglais', async ({ page, api }) => {
  void api
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  await page.route(url => url.origin === API_ORIGIN && url.pathname.startsWith('/admin/'), route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{}' }))
  await signIn(page)
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/admin')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Veilix: email aliases, a different address for each site')
})

test('le plan du site déclare les versions anglaises des guides et leurs équivalents', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text()
  for (const guide of [...GUIDES, ...SITE_PAGES]) {
    expect(xml).toContain(`<loc>https://veilix.fr${guide.en}</loc>`)
    expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="en" href="https://veilix.fr${guide.en}" />`)
  }
  expect(xml).toContain('<xhtml:link rel="alternate" hreflang="fr-FR" href="https://veilix.fr/blog/arreter-le-spam" />')
})

test('les données structurées du site suivent la langue de la route', async ({ request }) => {
  const graph = async (path: string) => {
    const html = await (await request.get(path)).text()
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]))
    const site = blocks.find(block => block['@graph']?.some((node: { '@id'?: string }) => node['@id'] === 'https://veilix.fr/#organization'))
    return Object.fromEntries((site['@graph'] as { '@type': string }[]).map(node => [node['@type'], node])) as Record<string, Record<string, unknown>>
  }
  const fr = await graph('/email-jetable')
  expect(fr.WebApplication.inLanguage).toBe('fr-FR')
  expect(fr.WebSite.inLanguage).toBe('fr-FR')
  expect(fr.Organization.description).toBe('Service d’alias email\u00a0: une adresse différente pour chaque site, Open Source et hébergé en Europe.')
  expect((fr.WebApplication.offers as { name: string }[]).map(offer => offer.name)).toEqual(['Pro (mensuel)', 'Pro (annuel)', 'Pack de lancement (annuel)'])
  for (const path of GUIDES.map(guide => guide.en).concat('/en/transparency', '/en/blog')) {
    const en = await graph(path)
    expect(en.WebApplication.inLanguage, path).toBe('en')
    expect(en.WebSite.inLanguage, path).toBe('en')
    expect(en.Organization.description, path).toBe('Email alias service: a different address for each website, Open Source and hosted in Europe.')
    expect((en.WebApplication.offers as { name: string }[]).map(offer => offer.name), path).toEqual(['Pro (monthly)', 'Pro (annual)', 'Launch pack (annual)'])
    const text = JSON.stringify([en.Organization, en.WebApplication, en.WebSite])
    expect(text, path).not.toMatch(FRENCH)
  }
})

test('l’accueil anglais existe sur /en et renvoie vers l’accueil français', async ({ page, api, pageErrors }) => {
  void api
  const response = await page.goto('/en')
  expect(response?.status()).toBe(200)
  expect(await response?.text()).toMatch(/<html[^>]*lang="en"/)
  await settle(page)
  await expect(page).toHaveTitle('Veilix: email aliases, a different address for each site')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://veilix.fr/en')
  await expect(page.locator('link[rel="alternate"][hreflang="fr-FR"]')).toHaveAttribute('href', 'https://veilix.fr')
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_GB')
  const text = [await page.locator('.site-nav').innerText(), await page.locator('main').innerText(), await englishFooter(page)].join('\n')
  expect(text).not.toMatch(FRENCH)
  await chooseLang(page, 'Français')
  await expect(page).toHaveURL('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', 'https://veilix.fr/en')
  await chooseLang(page, 'English')
  await expect(page).toHaveURL('/en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.goto('/en/transparency')
  await expect(page.locator('.content-crumbs a').first()).toHaveAttribute('href', '/en')
  expect(pageErrors).toEqual([])
})

function footerLangHref(html: string) {
  const tag = /<a[^>]*site-footer__lang[^>]*>/.exec(html)?.[0] ?? ''
  return /href="([^"]*)"/.exec(tag)?.[1] ?? null
}

test('le bas de page lie la même page dans l’autre langue dès le HTML', async ({ request }) => {
  const pairs = [
    { fr: '/', en: '/en' },
    { fr: '/email-jetable', en: '/en/disposable-email' },
    { fr: '/transparence', en: '/en/transparency' },
    { fr: '/kit-media', en: '/en/media-kit' },
    { fr: '/blog/arreter-le-spam', en: '/en/blog/stop-spam-emails' },
  ]
  for (const pair of pairs) {
    expect(footerLangHref(await (await request.get(pair.fr)).text()), pair.fr).toBe(pair.en)
    expect(footerLangHref(await (await request.get(pair.en)).text()), pair.en).toBe(pair.fr)
  }
})

test('le lien de langue du bas de page change de page et garde la section', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/email-jetable#comparatif')
  await settle(page)
  const footer = page.locator('.site-footer')
  await footer.getByRole('link', { name: 'English' }).click()
  await expect(page).toHaveURL('/en/disposable-email#comparatif')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await footer.getByRole('link', { name: 'Français' }).click()
  await expect(page).toHaveURL('/email-jetable#comparatif')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  expect(pageErrors).toEqual([])
})

test('changer de langue garde les paramètres de l’adresse', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing?paiement=requis')
  await settle(page)
  await page.locator('.site-footer').getByRole('link', { name: 'English' }).click()
  await expect(page).toHaveURL('/en/pricing?paiement=requis')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await chooseLang(page, 'Français')
  await expect(page).toHaveURL('/pricing?paiement=requis')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
  expect(pageErrors).toEqual([])
})

const SITE_PAGES = [
  { fr: '/pricing', en: '/en/pricing' },
  { fr: '/securite', en: '/en/security' },
  { fr: '/faq', en: '/en/faq' },
  { fr: '/a-propos', en: '/en/about' },
  { fr: '/contact', en: '/en/contact' },
  { fr: '/beta', en: '/en/beta' },
  { fr: '/confidentialite', en: '/en/privacy' },
  { fr: '/conditions-utilisation', en: '/en/terms' },
  { fr: '/mentions-legales', en: '/en/legal-notice' },
  { fr: '/retractation', en: '/en/withdrawal' },
  { fr: '/resiliation', en: '/en/cancellation' },
]

for (const entry of SITE_PAGES) {
  test(`${entry.en} est servie en anglais, liée à ${entry.fr} et ne renvoie vers aucune page française traduite`, async ({ page, api, pageErrors }) => {
    void api
    await setStoredLang(page, 'fr')
    const response = await page.goto(entry.en)
    expect(response?.status()).toBe(200)
    const html = await response?.text() ?? ''
    expect(html).toMatch(/<html[^>]*lang="en"/)
    const served = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? ''
    expect(served).not.toBe('')
    expect(served).not.toMatch(FRENCH)
    await settle(page)
    await expect(page).toHaveTitle(TITLES.find(item => item.path === entry.fr)?.en ?? '')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('h1')).toHaveCount(1)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://veilix.fr${entry.en}`)
    await expect(page.locator('link[rel="alternate"][hreflang="fr-FR"]')).toHaveAttribute('href', `https://veilix.fr${entry.fr}`)
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', `https://veilix.fr${entry.en}`)
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_GB')
    const text = [await page.locator('.site-nav').innerText(), await page.locator('main').innerText(), await englishFooter(page)].join('\n')
    expect(text).not.toMatch(FRENCH)
    const translated = new Set(LOCALIZED_ROUTES.map(route => route.fr))
    const links = await page.locator('a[href^="/"]:not([hreflang="fr"])').evaluateAll(items => items.map(item => (item.getAttribute('href') ?? '').split(/[?#]/)[0]))
    expect(links.filter(href => translated.has(href))).toEqual([])
    expect(pageErrors).toEqual([])
  })

  test(`${entry.fr} suit la langue enregistrée et annonce sa version anglaise`, async ({ page, api }) => {
    void api
    await page.goto(entry.fr)
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://veilix.fr${entry.fr}`)
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', `https://veilix.fr${entry.en}`)
    await setStoredLang(page, 'en')
    await page.goto(entry.fr)
    await expect(page).toHaveURL(entry.fr)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page).toHaveTitle(TITLES.find(item => item.path === entry.fr)?.en ?? '')
  })
}

test('la FAQ et les tarifs publient leurs questions en données structurées dans la langue de la page', async ({ request }) => {
  for (const { path, lang, question } of [
    { path: '/faq', lang: 'fr-FR', question: 'Qu’est-ce que Veilix\u00a0?' },
    { path: '/en/faq', lang: 'en', question: 'What is Veilix?' },
    { path: '/pricing', lang: 'fr-FR', question: FAQS.fr[0].q },
    { path: '/en/pricing', lang: 'en', question: FAQS.en[0].q },
  ]) {
    const html = await (await request.get(path)).text()
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]))
    const faq = blocks.filter(block => block['@type'] === 'FAQPage')
    expect(faq, path).toHaveLength(1)
    expect(faq[0].inLanguage, path).toBe(lang)
    expect(faq[0].mainEntity[0].name, path).toBe(question)
  }
})

test('chaque guide et le comparatif renvoient vers les autres guides dans leur langue', async ({ page, api }) => {
  void api
  const all = [...GUIDES.map(({ fr, en }) => ({ fr, en })), { fr: '/comparatif/meilleurs-alias-email', en: '/en/comparison/best-email-alias' }, { fr: '/comparatif/alternative-simplelogin', en: '/en/comparison/simplelogin-alternative' }]
  for (const lang of ['fr', 'en'] as const) {
    for (const guide of all) {
      await page.goto(guide[lang])
      const related = page.getByRole('navigation', { name: lang === 'fr' ? 'À lire aussi' : 'Read next' })
      const hrefs = await related.getByRole('link').evaluateAll(items => items.map(item => item.getAttribute('href') ?? ''))
      expect(hrefs.sort(), guide[lang]).toEqual(all.filter(other => other !== guide).map(other => other[lang]).sort())
    }
  }
})

test('le sélecteur du haut propose un vrai lien vers la traduction', async ({ page, api }) => {
  void api
  await page.goto('/temp-mail')
  await settle(page)
  await page.locator('.site-nav__lang').click()
  await expect(page.getByRole('menuitem', { name: 'English' })).toHaveAttribute('href', '/en/temp-mail')
  await expect(page.getByRole('menuitem', { name: 'Français' })).not.toHaveAttribute('href', /./)
})

test('chaque article de blog reçoit un lien depuis au moins deux guides', async ({ request }) => {
  const articles = [
    { fr: '/blog/arreter-le-spam', en: '/en/blog/stop-spam-emails' },
    { fr: '/blog/envoyer-un-mail-anonyme', en: '/en/blog/send-anonymous-email' },
  ]
  for (const lang of ['fr', 'en'] as const) {
    const pages = await Promise.all(GUIDES.map(async guide => (await request.get(guide[lang])).text()))
    for (const article of articles) {
      expect(pages.filter(html => html.includes(`href="${article[lang]}"`)).length, article[lang]).toBeGreaterThanOrEqual(2)
    }
  }
})

test('les titres et descriptions du sitemap ont une longueur affichable', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text()
  const paths = [...sitemap.matchAll(/<loc>https:\/\/veilix\.fr([^<]*)<\/loc>/g)].map(match => match[1] || '/')
  expect(paths.length).toBeGreaterThan(50)
  for (const path of paths) {
    const html = await (await request.get(path)).text()
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1].replace(/&[^;]+;/g, '_') ?? ''
    const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1].replace(/&[^;]+;/g, '_') ?? ''
    expect(title.length, `titre de ${path}`).toBeGreaterThanOrEqual(25)
    expect(title.length, `titre de ${path}`).toBeLessThanOrEqual(65)
    expect(description.length, `description de ${path}`).toBeGreaterThanOrEqual(70)
    expect(description.length, `description de ${path}`).toBeLessThanOrEqual(165)
  }
})
