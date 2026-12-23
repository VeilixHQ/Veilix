import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, icon, panel, test } from '../navigateur/socle.ts'

const DOCS = join(import.meta.dirname, '../../docs/captures')
const SITE = join(import.meta.dirname, '../../../veilix-frontend/public/extension')

const TEXTS = {
  fr: { title: 'Créer un compte', name: 'Prénom', password: 'Mot de passe', send: 'S’inscrire', shop: 'Boutique Exemple', labels: ['Boutique Exemple', 'Banque', 'Journal du matin', 'Billets de train'] },
  en: { title: 'Create an account', name: 'First name', password: 'Password', send: 'Sign up', shop: 'Example Shop', labels: ['Example Shop', 'Bank', 'Morning paper', 'Train tickets'] },
} as const

function form(lang: 'fr' | 'en', padding: number, center = false): string {
  const t = TEXTS[lang]
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>${t.shop}</title><style>
    *{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1c2430;background:#f6f7f9;padding:${padding}px;${center ? 'display:grid;justify-content:center' : ''}}
    main{width:${center ? '420px' : 'auto'}}p{margin:0 0 20px;font-weight:600;color:#5b6472}h1{font-size:24px;margin:0 0 20px}
    label{display:block;font-size:14px;font-weight:500;margin-bottom:16px}
    input{display:block;width:100%;height:46px;margin-top:6px;padding:0 14px;font:inherit;border:1px solid #c9ced6;border-radius:8px;background:#fff}
    button{width:100%;height:46px;border:0;border-radius:8px;background:#38414f;color:#fff;font:inherit;font-weight:600}</style>
    <main><p>${t.shop}</p><h1>${t.title}</h1><form><label>E-mail<input type="email" id="email"></label><label>${t.name}<input name="prenom"></label><label>${t.password}<input type="password"></label><button type="button">${t.send}</button></form></main></html>`
}

async function calm(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
}

for (const lang of ['fr', 'en'] as const) {
  test(`captures ${lang}`, async ({ api, pages, context, worker, connect, popup, extensionId }) => {
    await connect()
    await worker.evaluate(value => chrome.storage.local.set({ settings: { lang: value } }), lang)
    const [shop, ...others] = TEXTS[lang].labels
    others.reverse().forEach((label, index) => api.add({ label, status: index === 0 ? 'disabled' : 'active', forwarded_count: 4 + index * 7, sites: [`exemple-${index + 1}.test`] }))
    api.add({ label: shop, sites: ['boutique-exemple.test'], forwarded_count: 3 })

    for (const [file, width, height, padding, center] of [
      [join(SITE, `apercu-${lang}.png`), 460, 560, 32, false],
      [join(DOCS, `magasin-champ-${lang}.png`), 1280, 800, 90, true],
    ] as const) {
      pages.set('/', form(lang, padding, center))
      const page = await context.newPage()
      const session = await context.newCDPSession(page)
      await session.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: width === 460 ? 2 : 1, mobile: false })
      await page.goto('https://www.boutique-exemple.test/')
      await icon(page).click()
      await expect(panel(page)).toContainText('boutique-exemple.test')
      await expect(panel(page).locator('.ligne')).toHaveCount(1)
      await page.mouse.move(2, 2)
      await calm(page)
      const { data } = await session.send('Page.captureScreenshot', { format: 'png' })
      const { writeFile } = await import('node:fs/promises')
      await writeFile(file, Buffer.from(data, 'base64'))
      if (width === 1280) {
        const view = await popup(page)
        await expect(view.locator('.alias').first()).toBeVisible()
        await calm(view)
        await view.screenshot({ path: join(DOCS, `popup-${lang}.png`) })
        const options = await context.newPage()
        await options.setViewportSize({ width: 1280, height: 800 })
        await options.goto(`chrome-extension://${extensionId}/options.html`)
        await calm(options)
        await options.screenshot({ path: join(DOCS, `reglages-${lang}.png`), fullPage: true })
      }
    }
  })
}
