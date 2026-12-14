import { NextRequest } from 'next/server'
import type { Page } from '@playwright/test'
import { test, expect, signIn, type Alias } from './fixtures'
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

function expectStrictPolicy(policy: string) {
  expect(policy).toContain("default-src 'none'")
  expect(policy).toContain("object-src 'none'")
  expect(policy).toContain("base-uri 'none'")
  expect(policy).toContain("frame-ancestors 'none'")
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
    await serve(page, '/api-tokens', [{ id: 1, name: IMG, prefix: 'vlx_abcd', created_at: '2026-11-10T09:00:00Z', last_used_at: null }])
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
      expect(policy).toContain("default-src 'none'")
      expect(policy).toContain("object-src 'none'")
      expect(policy).toContain("base-uri 'none'")
      expect(policy).toContain("frame-ancestors 'none'")
      const scriptSrc = policy.split(';').map(part => part.trim()).find(part => part.startsWith('script-src ')) ?? ''
      expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/=]{16,}'/)
      expect(scriptSrc).not.toContain("'unsafe-inline'")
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
