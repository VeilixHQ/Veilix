import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base, chromium, expect, type BrowserContext, type Page, type Worker } from '@playwright/test'
import { FakeApi } from './serveur.ts'

export { expect }

const BUILD = join(import.meta.dirname, '../../dist/test-chrome')

export const FORM = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Boutique</title>
<style>body{font:16px sans-serif;padding:60px}input{display:block;width:320px;height:44px;margin:6px 0 18px;padding:0 12px;font-size:16px}</style></head><body>
<h1>Créer un compte</h1><form action="/envoye" method="post"><label>Prénom<input name="prenom" value="Camille-Secret"></label>
<label>E-mail<input type="email" name="email" id="email"></label><label>Mot de passe<input type="password" name="mdp" value="motdepasse-secret"></label>
<button>S’inscrire</button></form></body></html>`

export type Tools = {
  api: FakeApi
  context: BrowserContext
  worker: Worker
  extensionId: string
  pages: Map<string, string>
  connect: () => Promise<string>
  visit: (url?: string) => Promise<Page>
  popup: (over: Page, incognito?: boolean) => Promise<Page>
  message: (page: Page, payload: Record<string, unknown>) => Promise<unknown>
}

export const test = base.extend<Tools>({
  api: async ({}, use) => {
    const api = new FakeApi()
    await api.listen(8791)
    await use(api)
    await api.close()
  },
  pages: async ({}, use) => { await use(new Map([['/', FORM]])) },
  context: async ({ api, pages }, use) => {
    void api
    const profile = await mkdtemp(join(tmpdir(), 'veilix-'))
    const context = await chromium.launchPersistentContext(profile, {
      ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }),
      headless: true,
      ignoreDefaultArgs: ['--disable-back-forward-cache'],
      locale: 'fr-FR',
      viewport: { width: 1100, height: 760 },
      args: [`--disable-extensions-except=${BUILD}`, `--load-extension=${BUILD}`, '--lang=fr-FR', '--host-resolver-rules=MAP *.test 127.0.0.1'],
    })
    await context.route(url => url.hostname.endsWith('.test'), route => {
      const page = pages.get(new URL(route.request().url()).pathname)
      return route.fulfill({ status: page ? 200 : 404, contentType: 'text/html; charset=utf-8', body: page ?? '' })
    })
    await use(context)
    await context.close()
    await rm(profile, { recursive: true, force: true })
  },
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
    await expect.poll(() => worker.evaluate(() => typeof chrome.storage?.local)).toBe('object')
    await worker.evaluate(() => chrome.storage.local.set({ settings: { lang: 'fr' } }))
    await expect.poll(() => context.pages().length).toBeGreaterThan(1)
    await use(worker)
  },
  extensionId: async ({ worker }, use) => { await use(new URL(worker.url()).host) },
  connect: async ({ worker, api }, use) => {
    await use(async () => {
      const hash = await worker.evaluate(async () => {
        const token = `vlx_${'A'.repeat(43)}`
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
        await chrome.storage.local.set({ session: { token, connectedAt: Date.now() }, ended: false })
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      })
      api.hashes.add(hash)
      return hash
    })
  },
  visit: async ({ context, worker }, use) => {
    void worker
    await use(async (url = 'https://www.boutique.test/') => {
      const page = await context.newPage()
      await page.goto(url)
      await page.bringToFront()
      return page
    })
  },
  popup: async ({ context, worker, extensionId }, use) => {
    await use(async (over, incognito = false) => {
      await over.bringToFront()
      const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id)
      const page = await context.newPage()
      await page.setViewportSize({ width: 480, height: 600 })
      await page.addInitScript(tab => { Object.defineProperty(chrome.tabs, 'query', { value: async () => [tab] }) }, { id, url: over.url(), incognito })
      await page.goto(`chrome-extension://${extensionId}/popup.html`)
      return page
    })
  },
  message: async ({ context, extensionId }, use) => {
    await use(async (page, payload) => {
      void page
      const options = await context.newPage()
      await options.goto(`chrome-extension://${extensionId}/options.html`)
      const reply = await options.evaluate(message => chrome.runtime.sendMessage(message), payload)
      await options.close()
      return reply
    })
  },
})

export const icon = (page: Page) => page.locator('[data-veilix="icone"] button')
export const confirmForeign = (page: Page) => panel(page).getByRole('button', { name: /^Insérer sur/ }).click()
export const panel = (page: Page) => page.frameLocator('[data-veilix="panneau"] .volet:not(.volet--entre) iframe').locator('[role="dialog"]')
export const onglet = (view: Page, name: string) => view.getByRole('navigation').getByRole('button', { name })
export const message = (page: Page) => page.frameLocator('[data-veilix="message"] iframe').locator('[role="status"]').filter({ visible: true })
