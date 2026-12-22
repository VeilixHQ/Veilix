import type { Page } from '@playwright/test'
import { test, expect, settle, signIn, API_ORIGIN } from './fixtures'

const GUIDES = [
  { fr: '/email-jetable', en: '/en/disposable-email', title: /^Disposable email: limits and a lasting alternative/ },
  { fr: '/temp-mail', en: '/en/temp-mail', title: /^Temp mail: free temporary email services compared/ },
  { fr: '/alias-email-anonyme', en: '/en/anonymous-email-alias', title: /^Anonymous email alias: create one alias per site/ },
  { fr: '/adresse-mail-piratee', en: '/en/hacked-email-address', title: /^How do I know if my email address has been hacked\?/ },
  { fr: '/mot-de-passe-compromis', en: '/en/compromised-password', title: /^Compromised password: check whether it has leaked/ },
]

const FRENCH = /[àâçéèêëîïôûùüÿœ]|\b(le|la|les|des|une|est|pour|vous|votre|avec|sans|dans|sur|Accueil|Tarifs|Sécurité)\b/

const TITLES = [
  { path: '/', fr: 'Veilix\u00a0: alias email anonymes et sécurisés', en: 'Veilix: anonymous and secure email aliases' },
  { path: '/pricing', fr: 'Tarifs\u00a0: alias email dès 3 € par mois, essai 14 jours | Veilix', en: 'Pricing: email aliases from €3 per month, 14-day trial | Veilix' },
  { path: '/securite', fr: 'Sécurité | Veilix', en: 'Security | Veilix' },
  { path: '/faq', fr: 'Questions fréquentes sur les alias email | Veilix', en: 'Frequently asked questions about email aliases | Veilix' },
  { path: '/a-propos', fr: 'À propos | Veilix', en: 'About | Veilix' },
  { path: '/contact', fr: 'Contact | Veilix', en: 'Contact | Veilix' },
  { path: '/retractation', fr: 'Rétractation | Veilix', en: 'Withdrawal | Veilix' },
  { path: '/mentions-legales', fr: 'Mentions légales | Veilix', en: 'Legal notice | Veilix' },
  { path: '/conditions-utilisation', fr: /^Conditions d[’']utilisation \| Veilix$/, en: 'Terms of use | Veilix' },
  { path: '/confidentialite', fr: 'Politique de confidentialité | Veilix', en: 'Privacy policy | Veilix' },
  { path: '/beta', fr: 'Liste d’attente\u00a0: bêta publique le 5 janvier 2027 | Veilix', en: 'Waitlist: public beta on 5 January 2027 | Veilix' },
  { path: '/confirm', fr: 'Veilix\u00a0: alias email anonymes et sécurisés', en: 'Veilix: anonymous and secure email aliases' },
  { path: '/action', fr: 'Veilix\u00a0: alias email anonymes et sécurisés', en: 'Veilix: anonymous and secure email aliases' },
  { path: '/access', fr: 'Veilix\u00a0: alias email anonymes et sécurisés', en: 'Veilix: anonymous and secure email aliases' },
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

test('sur une page bilingue, le sélecteur change la langue sans changer d’adresse et localise les liens', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await settle(page)
  await chooseLang(page, 'English')
  await expect(page).toHaveURL('/pricing')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Pricing: email aliases from €3 per month, 14-day trial | Veilix')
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
  await expect(page).toHaveTitle('Tarifs\u00a0: alias email dès 3 € par mois, essai 14 jours | Veilix')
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

test('le titre d’onglet suit le sélecteur sur une page bilingue', async ({ page, api }) => {
  void api
  await page.goto('/a-propos')
  await settle(page)
  await expect(page).toHaveTitle('À propos | Veilix')
  await chooseLang(page, 'English')
  await expect(page).toHaveTitle('About | Veilix')
  await chooseLang(page, 'Français')
  await expect(page).toHaveTitle('À propos | Veilix')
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
  await expect(page).toHaveTitle('Veilix: anonymous and secure email aliases')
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
  await expect(page).toHaveTitle('Veilix: anonymous and secure email aliases')
})

test('le plan du site déclare les versions anglaises des guides et leurs équivalents', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text()
  for (const guide of GUIDES) {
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
  expect(fr.Organization.description).toBe('Service d’alias email anonymes et sécurisés, Open Source et hébergé en Europe.')
  expect((fr.WebApplication.offers as { name: string }[]).map(offer => offer.name)).toEqual(['Pro (mensuel)', 'Pro (annuel)', 'Pack de lancement (annuel)'])
  for (const path of GUIDES.map(guide => guide.en).concat('/en/transparency', '/en/blog')) {
    const en = await graph(path)
    expect(en.WebApplication.inLanguage, path).toBe('en')
    expect(en.WebSite.inLanguage, path).toBe('en')
    expect(en.Organization.description, path).toBe('Anonymous and secure email alias service, Open Source and hosted in Europe.')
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
  await expect(page).toHaveTitle('Veilix: anonymous and secure email aliases')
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

test('sur une page bilingue, le bas de page change la langue sans changer d’adresse', async ({ page, api, pageErrors }) => {
  void api
  await page.goto('/pricing')
  await settle(page)
  await page.locator('.site-footer').getByRole('button', { name: 'English' }).click()
  await expect(page).toHaveURL('/pricing')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('.site-footer').getByRole('button', { name: 'Français' })).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('le sélecteur du haut propose un vrai lien vers la traduction', async ({ page, api }) => {
  void api
  await page.goto('/temp-mail')
  await settle(page)
  await page.locator('.site-nav__lang').click()
  await expect(page.getByRole('menuitem', { name: 'English' })).toHaveAttribute('href', '/en/temp-mail')
  await expect(page.getByRole('menuitem', { name: 'Français' })).not.toHaveAttribute('href', /./)
})
