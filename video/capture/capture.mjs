import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('/opt/node-tools/node_modules/playwright')
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { respond } from './mock-api.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const BASE = process.env.BASE || 'http://localhost:3200'
const API = 'http://127.0.0.1:8000'
const SCALE = 2
const STRINGS = {
  fr: { options: 'Créer avec options', note: 'Boutique' },
  en: { options: 'Create with options', note: 'Shop' },
}

async function box(locator) {
  const b = await locator.first().boundingBox()
  return b ? { x: Math.round(b.x * SCALE), y: Math.round(b.y * SCALE), w: Math.round(b.width * SCALE), h: Math.round(b.height * SCALE) } : undefined
}

async function shoot(page, dir, name, rects, found) {
  await page.waitForTimeout(450)
  await page.screenshot({ path: join(dir, `${name}.png`) })
  const entry = {}
  for (const [key, locator] of Object.entries(found)) {
    const r = await box(locator)
    if (r) entry[key] = r
  }
  rects[name] = entry
}

const browser = await chromium.launch()
for (const lang of ['fr', 'en']) {
  const dir = join(root, 'public/ui', lang)
  mkdirSync(dir, { recursive: true })
  const state = { blocked: 0, created: false }
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: SCALE, locale: lang === 'fr' ? 'fr-FR' : 'en-US', reducedMotion: 'no-preference', permissions: ['clipboard-read', 'clipboard-write'] })
  await context.route(url => url.origin === API, async route => {
    const cors = { 'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(respond(request.method(), new URL(request.url()).pathname, state, lang)) })
  })
  await context.route('**/_vercel/**', route => route.fulfill({ status: 200, body: '' }))
  await context.addInitScript(value => window.localStorage.setItem('veilix_lang', value), lang)
  const page = await context.newPage()
  await page.goto(BASE + '/robots.txt')
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('veilix', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('identity')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('identity', 'readwrite')
      tx.objectStore('identity').put({ keyId: 'a3f9c2d1e8b7461c9d0e5f2a7b3c1c2d', createdAt: Date.now() }, 'current')
      tx.oncomplete = () => resolve()
    }
  }))
  await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.alias-row').first().waitFor()
  const rects = {}
  const s = STRINGS[lang]
  const optionsButton = page.getByRole('button', { name: s.options })
  await shoot(page, dir, 'liste', rects, { generate: optionsButton })
  await optionsButton.click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  const note = dialog.getByRole('textbox').first()
  await note.pressSequentially(s.note, { delay: 40 })
  const submit = dialog.locator('button[type="submit"]')
  await shoot(page, dir, 'libelle', rects, { label: note, generate: submit })
  await submit.click()
  await page.locator('.alias-row').filter({ hasText: 'x7k2m9pl4q' }).waitFor()
  await page.waitForTimeout(500)
  const created = page.locator('.alias-row').filter({ hasText: 'x7k2m9pl4q' })
  await created.evaluate(e => window.scrollBy(0, e.getBoundingClientRect().top - 250))
  const toast = page.locator('[role="status"], .ui-toast, .toast').filter({ hasText: /x7k2m9pl4q/ })
  await shoot(page, dir, 'cree', rects, { alias: created, copy: toast })
  await toast.first().getByRole('button').first().click()
  await toast.first().waitFor({ state: 'hidden' })
  await shoot(page, dir, 'copie', rects, { alias: created })
  for (const blocked of [12, 47, 112]) {
    state.blocked = blocked
    await page.reload({ waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    const row = page.locator('.alias-row').filter({ hasText: 'x7k2m9pl4q' })
    await row.waitFor()
    await row.evaluate(e => window.scrollBy(0, e.getBoundingClientRect().top - 250))
    await shoot(page, dir, `bloques-${blocked}`, rects, { alias: row, blocked: row.getByText(new RegExp(`\\b${blocked}\\b`)) })
  }
  writeFileSync(join(dir, 'rects.json'), JSON.stringify(rects, null, 2))
  await context.close()
}
await browser.close()
