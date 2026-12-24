import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BrowserContext, Page } from '@playwright/test'
import { expect, icon, onglet, panel, test } from '../navigateur/socle.ts'

const ROOT = join(import.meta.dirname, '../..')
const DOCS = join(ROOT, 'docs/captures')
const SITE = join(ROOT, '../veilix-frontend/public/extension')

type Lang = 'fr' | 'en'
type Size = { width: number; height: number }

const TEXTS = {
  fr: {
    tabs: ['Alias', 'Créer', 'Protection', 'Réglages'], title: 'Créer un compte', name: 'Prénom', password: 'Mot de passe', send: 'S’inscrire', shop: 'Boutique Exemple', labels: ['Banque', 'Journal du matin', 'Billets de train', 'Assurance'],
    offer: 'Créer un alias',
    scenes: [
      ['Un alias dans chaque formulaire', 'Un clic crée une adresse réservée au site et l’insère dans le champ.'],
      ['Vos alias à portée de main', 'Retrouvez, copiez ou insérez la bonne adresse depuis la barre du navigateur.'],
      ['Une adresse sur mesure', 'Site, note, longueur\u00a0: choisissez, puis créez.'],
      ['Repérez ce qui fuit', 'Un expéditeur inhabituel écrit à un alias\u00a0? L’extension vous le montre.'],
      ['Une adresse dérange\u00a0? Coupez-la', 'Désactivez un alias sans toucher à votre boîte de réception.'],
    ],
    tile: 'Un alias dans chaque formulaire',
  },
  en: {
    tabs: ['Aliases', 'Create', 'Protection', 'Settings'], title: 'Create an account', name: 'First name', password: 'Password', send: 'Sign up', shop: 'Example Shop', labels: ['Bank', 'Morning paper', 'Train tickets', 'Insurance'],
    offer: 'Create an alias',
    scenes: [
      ['An alias in every form', 'One click creates an address used only on that site and inserts it into the field.'],
      ['Your aliases within reach', 'Find, copy or insert the right address from the browser toolbar.'],
      ['An address made to measure', 'Site, note, length: choose, then create.'],
      ['Spot what leaks', 'Is a new sender writing to an alias? The extension shows you.'],
      ['Unwanted email? Switch it off', 'Disable an alias without touching your inbox.'],
    ],
    tile: 'An alias in every form',
  },
} as const

function form(lang: Lang): string {
  const t = TEXTS[lang]
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>${t.shop}</title><style>
    *{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1c2430;background:#fff;padding:32px}
    p{margin:0 0 20px;font-weight:600;color:#5b6472}h1{font-size:24px;margin:0 0 20px}
    label{display:block;font-size:14px;font-weight:500;margin-bottom:16px}
    input{display:block;width:100%;height:46px;margin-top:6px;padding:0 14px;font:inherit;border:1px solid #c9ced6;border-radius:8px;background:#fff}
    button{width:100%;height:46px;border:0;border-radius:8px;background:#38414f;color:#fff;font:inherit;font-weight:600}</style>
    <main><p>${t.shop}</p><h1>${t.title}</h1><form><label>E-mail<input type="email" id="email"></label><label>${t.name}<input name="prenom"></label><label>${t.password}<input type="password"></label><button type="button">${t.send}</button></form></main></html>`
}

async function calm(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(2, 2)
  await page.waitForTimeout(500)
}

async function shoot(context: BrowserContext, page: Page, size: Size, scale: number, prepare?: () => Promise<void>): Promise<Buffer> {
  await page.bringToFront()
  const session = await context.newCDPSession(page)
  await session.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: scale, mobile: false })
  await prepare?.()
  await calm(page)
  const { data } = await session.send('Page.captureScreenshot', { format: 'png' })
  await session.detach()
  return Buffer.from(data, 'base64')
}

async function base64(path: string): Promise<string> {
  return (await readFile(path)).toString('base64')
}

async function frame(content: string, size: Size): Promise<string> {
  const font = await base64(join(ROOT, 'dist/test-chrome/polices/instrument-sans.woff2'))
  return `<!doctype html><meta charset="utf-8"><style>
    @font-face{font-family:S;font-weight:400 700;src:url(data:font/woff2;base64,${font})}
    *{box-sizing:border-box;margin:0}body{width:${size.width}px;height:${size.height}px;overflow:hidden;background:#edf2fb;color:#0b1630;font-family:S,sans-serif}
    .scene{display:grid;grid-template-columns:1fr auto;align-items:center;gap:72px;height:100%;padding:0 104px 0 88px}
    .marque{width:52px}h1{margin:40px 0 20px;font-size:56px;line-height:1.08;letter-spacing:-.035em;font-weight:600;text-wrap:balance}
    p{font-size:23px;line-height:1.45;color:#3f4b68;text-wrap:pretty}
    .vue{display:block;border-radius:20px;border:1px solid #d7e3fc;box-shadow:0 2px 6px rgba(11,22,48,.08),0 24px 60px rgba(11,22,48,.16)}
    .tuile{display:flex;flex-direction:column;justify-content:center;gap:22px;height:100%;padding:0 36px}
    .nom{display:flex;align-items:center;gap:12px;font-size:27px;font-weight:600;letter-spacing:-.02em}.nom .marque{width:36px}
    .tuile h1{margin:0;font-size:35px}</style>${content}`
}

const image = (data: Buffer, width: number) => `<img class="vue" width="${width}" src="data:image/png;base64,${data.toString('base64')}">`

for (const lang of ['fr', 'en'] as const) {
  test(`captures ${lang}`, async ({ api, pages, context, worker, connect, popup, extensionId }) => {
    test.setTimeout(120_000)
    const t = TEXTS[lang]
    await connect()
    await worker.evaluate(value => chrome.storage.local.set({ settings: { lang: value, theme: 'light' } }), lang)
    ;[...t.labels].reverse().forEach((label, index) => api.add({ label, forwarded_count: 4 + index * 7, blocked_count: index, sites: [`exemple-${index + 1}.test`], leak_detected_at: index === 1 ? '2026-12-02T10:00:00' : null }))
    pages.set('/', form(lang))
    const page = await context.newPage()
    await page.setViewportSize({ width: 460, height: 560 })
    await page.goto('https://www.boutique-exemple.test/')
    await expect(icon(page)).toBeVisible()
    await page.locator('#email').click()
    await expect(panel(page)).toContainText(t.offer)
    const field = await shoot(context, page, { width: 460, height: 560 }, 2)
    await writeFile(join(SITE, `apercu-${lang}.png`), field)
    await panel(page).locator('.ligne').click()
    await expect(page.locator('#email')).toHaveValue(/@/)

    const view = await popup(page)
    const size = { width: 480, height: 600 }
    const [aliases, generate, protection, settings] = t.tabs
    await expect(view.locator('.alias').nth(1)).toBeVisible()
    const home = await shoot(context, view, size, 2)
    await onglet(view, generate).click()
    const composer = await shoot(context, view, size, 2)
    await onglet(view, protection).click()
    const watch = await shoot(context, view, size, 2)
    await onglet(view, settings).click()
    await writeFile(join(DOCS, `reglages-${lang}.png`), await shoot(context, view, size, 2))
    await onglet(view, aliases).click()
    const details = await shoot(context, view, size, 2, async () => {
      await view.locator('.section').last().locator('[data-actions]').nth(1).click()
      await expect(view.locator('.menu')).toBeVisible()
    })

    const options = await context.newPage()
    await options.setViewportSize({ width: 1280, height: 800 })
    await options.goto(`chrome-extension://${extensionId}/options.html#home`)
    await expect(options.locator('.alias').first()).toBeVisible()
    await calm(options)
    await options.screenshot({ path: join(DOCS, `grand-format-${lang}.png`) })

    const logo = `<img class="marque" src="data:image/svg+xml;base64,${Buffer.from(await options.locator('.marque').evaluate(mark => {
      mark.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      return mark.outerHTML
    })).toString('base64')}">`
    const stage = await context.newPage()
    const compose = async (content: string, size: Size, name: string) => {
      await stage.setViewportSize(size)
      await stage.setContent(await frame(content, size))
      await calm(stage)
      await stage.screenshot({ path: join(DOCS, `${name}-${lang}.png`) })
    }
    for (const [index, [data, width]] of ([[field, 500], [home, 500], [composer, 500], [watch, 500], [details, 500]] as const).entries()) {
      const [title, help] = t.scenes[index] ?? ['', '']
      await compose(`<div class="scene"><div>${logo}<h1>${title}</h1><p>${help}</p></div>${image(data, width)}</div>`, { width: 1280, height: 800 }, `magasin-${index + 1}`)
    }
    await compose(`<div class="tuile"><div class="nom">${logo}Veilix</div><h1>${t.tile}</h1></div>`, { width: 440, height: 280 }, 'magasin-tuile')
  })
}
