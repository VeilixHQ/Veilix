import { NextRequest } from 'next/server'
import type { Page } from '@playwright/test'
import { test, expect, signIn, API_ORIGIN, type Alias } from './fixtures'
import { proxy } from '../proxy'

const IMG = '<img src=x onerror="window.__xss=1">'
const SVG = '"><svg onload="window.__xss=1">'
const SCRIPT = '</script><script>window.__xss=1</script>'
const LINK = 'javascript:window.__xss=1'

const HOSTILE_ALIASES: Alias[] = [
  { id: 1, alias_email: `x7k2m9pl4q${SVG}@alias.veilix.fr`, destination_email: `camille${IMG}@exemple.fr`, label: IMG, status: 'active', forwarded_count: 3, blocked_count: 1, created_at: '2026-11-02T09:00:00Z' },
  { id: 2, alias_email: 'b3n8w5tr2f@alias.veilix.fr', destination_email: `travail${SCRIPT}@exemple.fr`, label: LINK, status: 'active', forwarded_count: 0, blocked_count: 0, created_at: '2026-11-04T09:00:00Z' },
  { id: 3, alias_email: 'm6p1s4yz8b@alias.veilix.fr', destination_email: 'camille@exemple.fr', label: SCRIPT, status: 'disabled', forwarded_count: 0, blocked_count: 0, created_at: '2026-11-06T09:00:00Z' },
]

const HOSTILE_MAILBOXES = [
  { id: 'd1', email: `camille${IMG}@exemple.fr`, verified: true, is_default: true, aliases: 1, created_at: null },
  { id: 'd2', email: `travail${SVG}@exemple.fr`, verified: false, is_default: false, aliases: 1, created_at: null },
]

async function serve(page: Page, path: string, body: unknown) {
  await page.route(url => url.pathname === path, route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    contentType: 'application/json',
    body: JSON.stringify(body),
  }))
}

function directivesOf(policy: string): string[] {
  return policy.split(';').map(part => part.trim()).filter(Boolean)
}

function directive(policy: string, name: string): string[] {
  const found = directivesOf(policy).filter(part => part.split(/\s+/)[0] === name)
  expect(found, `${name} présente une seule fois`).toHaveLength(1)
  return found[0].split(/\s+/).slice(1)
}

const API_ORIGIN_UNDER_TEST = new URL(process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000').origin
const DEV_SOCKETS = ['ws://localhost:*', 'ws://127.0.0.1:*']

function expectStrictPolicy(policy: string) {
  expect(directive(policy, 'default-src')).toEqual(["'none'"])
  expect(directive(policy, 'object-src')).toEqual(["'none'"])
  expect(directive(policy, 'base-uri')).toEqual(["'none'"])
  expect(directive(policy, 'frame-ancestors')).toEqual(["'none'"])
  expect(directive(policy, 'form-action')).toEqual(["'self'"])
  const connect = directive(policy, 'connect-src')
  expect(connect.slice(0, 2)).toEqual(["'self'", API_ORIGIN_UNDER_TEST])
  expect(connect.slice(2).every(source => DEV_SOCKETS.includes(source))).toBe(true)
  expect(connect.filter(source => source === '*' || /^[a-z][a-z0-9+.-]*:$/i.test(source) || /^https?:\/\/\*/.test(source))).toEqual([])
  const scriptSrc = policy.split(';').map(part => part.trim()).find(part => part.startsWith('script-src ')) ?? ''
  expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/=]{16,}'/)
  expect(scriptSrc).not.toContain("'unsafe-inline'")
}

async function expectInert(page: Page) {
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined()
  await expect(page.locator('img[src="x"], svg[onload], [onerror], [onload]')).toHaveCount(0)
  const hrefs = await page.locator('[href], [src], [action], [formaction]').evaluateAll(nodes => nodes.flatMap(node => ['href', 'src', 'action', 'formaction'].map(name => node.getAttribute(name) ?? '')))
  expect(hrefs.filter(value => /^\s*javascript:/i.test(value))).toEqual([])
}

test.describe('données hostiles renvoyées par l’API', () => {
  test.beforeEach(async ({ page, api }) => {
    api.aliases = structuredClone(HOSTILE_ALIASES)
    await signIn(page)
    await serve(page, '/destinations', HOSTILE_MAILBOXES)
  })

  test('le tableau de bord les affiche comme du texte', async ({ page }) => {
    await serve(page, '/alias/1/blocked-senders', [
      { id: 1, sender: `spam${IMG}@exemple.fr`, blocked_count: 2, created_at: '2026-11-10T09:00:00Z' },
      { id: 2, sender: LINK, blocked_count: 1, created_at: '2026-11-10T09:00:00Z' },
    ])
    await page.goto('/dashboard')
    await expect(page.locator('.alias-row')).toHaveCount(HOSTILE_ALIASES.length)
    const hostileRow = page.locator('.alias-row').filter({ hasText: 'x7k2m9pl4q' })
    await expect(hostileRow).toContainText('<img')
    await expectInert(page)

    await hostileRow.getByRole('button', { name: /Plus d’actions|More actions/ }).click()
    await page.getByRole('menuitem', { name: 'Expéditeurs bloqués' }).click()
    await expect(page.locator('.blocked-list__sender').first()).toContainText('<img')
    await expectInert(page)
  })

  test('les paramètres les affichent comme du texte', async ({ page }) => {
    await serve(page, '/pgp', { configured: true, enabled: true, protect_headers: true, fingerprint: `ABCD${SVG}`, user_ids: [`Camille ${IMG}`], expires_at: null })
    await serve(page, '/api-tokens', [{ id: 1, name: IMG, prefix: 'vlx_abcd', created_at: '2026-11-10T09:00:00Z', expires_at: '2027-02-08T09:00:00Z', last_used_on: null }])
    await serve(page, '/recovery', [{ id: 1, kind: 'passkey', label: SCRIPT, created_at: '2026-11-10T09:00:00Z', last_used_at: null }])
    await page.goto('/settings')
    await expect(page.getByText(`camille${IMG}@exemple.fr`).first()).toBeVisible()
    await expectInert(page)
    await page.goto('/settings?onglet=securite')
    await expect(page.getByRole('heading', { name: 'Clé d’accès' })).toBeVisible()
    await expectInert(page)
  })
})

test.describe('politique de sécurité du contenu', () => {
  for (const path of ['/', '/dashboard', '/settings', '/access', '/confirm', '/transparence', '/page-inexistante', '/api/inexistant', '/apiculture']) {
    test(`la page ${path} est servie avec une politique stricte`, async ({ request }) => {
      const response = await request.get(path)
      const policy = response.headers()['content-security-policy'] ?? ''
      expectStrictPolicy(policy)
      const scriptSrc = policy.split(';').map(part => part.trim()).find(part => part.startsWith('script-src ')) ?? ''
      expect(scriptSrc).not.toMatch(/https?:|\*/)
    })
  }

  for (const path of ['/_next/imagefoo', '/_next/image-x/y', '/_next/images/logo.svg', '/favicon.icox']) {
    test(`la page 404 ${path} est servie avec une politique stricte`, async ({ request }) => {
      const response = await request.get(path)
      expect(response.status()).toBe(404)
      expect(response.headers()['content-type'] ?? '').toContain('text/html')
      expectStrictPolicy(response.headers()['content-security-policy'] ?? '')
    })
  }

  for (const [name, headers] of [
    ['Purpose: prefetch', { purpose: 'prefetch' }],
    ['Sec-Purpose: prefetch', { 'sec-purpose': 'prefetch' }],
    ['Next-Router-Prefetch', { 'next-router-prefetch': '1' }],
  ] as const) {
    test(`un préchargement (${name}) reçoit aussi la politique`, async ({ request }) => {
      for (const path of ['/dashboard', '/faq', '/page-inexistante']) {
        const response = await request.get(path, { headers, maxRedirects: 0 })
        expectStrictPolicy(response.headers()['content-security-policy'] ?? '')
      }
    })
  }

  test('les fichiers hors du proxy portent une politique de repli', async ({ request }) => {
    for (const path of ['/_next/static/inexistant.js', '/favicon.ico', '/_next/image?url=%2Finexistant.png&w=64&q=75']) {
      const policy = (await request.get(path)).headers()['content-security-policy'] ?? ''
      expect(policy, path).toContain("default-src 'none'")
      expect(policy, path).toContain("frame-ancestors 'none'")
      expect(policy, path).toContain("base-uri 'none'")
      expect(policy, path).toContain("form-action 'none'")
    }
  })

  test('les styles en ligne ne sont autorisés qu’en attribut', () => {
    const environment = process.env as Record<string, string | undefined>
    const previous = environment.NODE_ENV
    environment.NODE_ENV = 'production'
    try {
      const policy = proxy(new NextRequest('https://veilix.fr/')).headers.get('content-security-policy') ?? ''
      const directives = policy.split(';').map(part => part.trim())
      expect(directives).toContain("style-src 'self'")
      expect(directives).toContain("style-src-attr 'unsafe-inline'")
      expect(directives.filter(part => part.startsWith('style-src ') || part.startsWith('style-src-elem '))).not.toContainEqual(expect.stringContaining("'unsafe-inline'"))
    } finally {
      environment.NODE_ENV = previous
    }
  })

  test('chaque réponse reçoit un nonce différent', async ({ request }) => {
    const nonces = await Promise.all([0, 1].map(async () => {
      const policy = (await request.get('/')).headers()['content-security-policy'] ?? ''
      return policy.match(/'nonce-([^']+)'/)?.[1]
    }))
    expect(nonces[0]).toBeTruthy()
    expect(nonces[0]).not.toBe(nonces[1])
  })

  test('la politique de production n’autorise ni eval ni script en ligne', () => {
    const environment = process.env as Record<string, string | undefined>
    const previous = environment.NODE_ENV
    environment.NODE_ENV = 'production'
    try {
      const policy = proxy(new NextRequest('https://veilix.fr/')).headers.get('content-security-policy') ?? ''
      const scriptSrc = policy.split(';').map(part => part.trim()).find(part => part.startsWith('script-src ')) ?? ''
      expect(scriptSrc).toMatch(/^script-src 'nonce-[^']+' 'strict-dynamic'$/)
      expect(policy).toContain('upgrade-insecure-requests')
      expect(policy).not.toContain('ws://')
    } finally {
      environment.NODE_ENV = previous
    }
  })

  test('en production, les requêtes et les formulaires ne partent que vers le site et l’API', () => {
    const environment = process.env as Record<string, string | undefined>
    const previous = { NODE_ENV: environment.NODE_ENV, NEXT_PUBLIC_API_URL: environment.NEXT_PUBLIC_API_URL }
    try {
      environment.NODE_ENV = 'production'
      environment.NEXT_PUBLIC_API_URL = 'https://api.veilix.fr/v1/'
      const policy = proxy(new NextRequest('https://veilix.fr/dashboard')).headers.get('content-security-policy') ?? ''
      const directives = directivesOf(policy)
      expect(directives).toContain("connect-src 'self' https://api.veilix.fr")
      expect(directives).toContain("form-action 'self'")
      expect(directives).toContain("frame-ancestors 'none'")
      expect(directives).toContain("base-uri 'none'")
      expect(directives).toContain("object-src 'none'")
      expect(directives.filter(part => /^(connect-src|form-action|frame-ancestors|base-uri|object-src) /.test(part))).toHaveLength(5)

      environment.NEXT_PUBLIC_API_URL = 'pas une adresse'
      const fallback = proxy(new NextRequest('https://veilix.fr/')).headers.get('content-security-policy') ?? ''
      expect(directivesOf(fallback)).toContain("connect-src 'self' http://127.0.0.1:8000")
    } finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete environment[name]
        else environment[name] = value
      }
    }
  })
})

test.describe('aucune violation de la politique à l’affichage', () => {
  const pages: { path: string; signedIn?: boolean }[] = [
    { path: '/' },
    { path: '/en' },
    { path: '/pricing' },
    { path: '/faq' },
    { path: '/securite' },
    { path: '/kit-media' },
    { path: '/transparence' },
    { path: '/access?mode=new' },
    { path: '/access?mode=restore' },
    { path: '/beta' },
    { path: '/blog/arreter-le-spam' },
    { path: '/page-inexistante' },
    { path: '/dashboard', signedIn: true },
    { path: '/settings?onglet=abonnement', signedIn: true },
  ]
  for (const { path, signedIn } of pages) {
    test(`la page ${path} s’affiche sans violation`, async ({ page, api, pageErrors }) => {
      void api
      await page.addInitScript(() => {
        const log: string[] = []
        Object.assign(window, { __cspViolations: log })
        document.addEventListener('securitypolicyviolation', event => log.push(`${event.violatedDirective} ${event.blockedURI}`))
      })
      if (signedIn) {
        await signIn(page)
        await page.route(url => url.pathname === '/key/me', route => route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
          contentType: 'application/json',
          body: JSON.stringify({ plan: 'pack', status: 'active', credits: 0, aliases_used: 4, alias_quota: null, destinations_used: 2, destination_limit: 10, created_at: '2026-11-01', badges: [{ id: 'fondateur', number: 7 }, { id: 'pionnier', number: null }] }),
        }))
      }
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      if (path.startsWith('/settings')) await expect(page.locator('.vx-badge-row')).toBeVisible()
      expect(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)).toEqual([])
      expect(pageErrors.filter(message => /Content Security Policy/i.test(message))).toEqual([])
    })
  }
})

test.describe('requêtes qui portent l’identifiant de clé', () => {
  for (const { name, path, method, status } of [
    { name: 'une requête authentifiée', path: '/alias', method: 'GET', status: 302 },
    { name: 'la vérification de la clé', path: '/key/verify', method: 'POST', status: 307 },
  ]) {
    test(`${name} ne suit pas une redirection renvoyée par l’API`, async ({ page, api }) => {
      void api
      const target = new URL('/vol-de-cle', test.info().project.use.baseURL ?? 'http://localhost:3100').toString()
      const reached: string[] = []
      page.on('request', request => {
        if (new URL(request.url()).pathname === '/vol-de-cle') reached.push(`${request.method()} ${request.headers()['x-veilix-key-id'] ?? ''} ${request.postData() ?? ''}`)
      })
      let redirected = 0
      await page.route(url => url.origin === API_ORIGIN && url.pathname === path, route => {
        if (route.request().method() !== method) return route.fallback()
        redirected += 1
        return route.fulfill({ status, headers: { location: target, 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
      })
      await signIn(page)
      await page.goto('/dashboard')
      await expect.poll(() => redirected).toBeGreaterThan(0)
      await page.waitForLoadState('networkidle')
      expect(reached).toEqual([])
    })
  }
})
