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
