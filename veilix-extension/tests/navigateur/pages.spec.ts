import type { Page } from '@playwright/test'
import { FORM, confirmForeign, expect, icon, message, onglet, panel, test } from './socle.ts'

const FIELD = '<input type="email" id="email">'
const html = (body: string, style = '', attributes = '') => `<!doctype html><html lang="fr" ${attributes}><head><meta charset="utf-8"><title>Essai</title>
<style>body{font:16px sans-serif;margin:0;padding:40px}input{width:320px;height:44px;box-sizing:border-box;font-size:16px}${style}</style></head><body>${body}</body></html>`

const uncovered = (page: Page) => page.evaluate(() => {
  const host = document.querySelector<HTMLElement>('[data-veilix="panneau"]')!
  const box = host.shadowRoot!.querySelector('.volet')!.getBoundingClientRect()
  return [[0.1, 0.1], [0.9, 0.1], [0.5, 0.5], [0.1, 0.9], [0.9, 0.9]].every(([x, y]) => document.elementFromPoint(box.x + box.width * x!, box.y + box.height * y!) === host)
})

const PLACES: Record<string, string> = {
  'une petite fenêtre modale': html(`<dialog id="d">${FIELD}</dialog><script>d.showModal()</script>`),
  'un volet natif': html(`<div popover id="p" style="padding:20px;width:400px">${FIELD}</div><script>p.showPopover()</script>`),
  'une zone rognée et agrandie': html(`<div style="transform:translate(80px,60px) scale(1.1);overflow:hidden;height:90px;width:380px">${FIELD}</div>`),
  'une page agrandie par le site': html(FIELD, 'html{position:relative;margin-top:50px;zoom:1.25}body{position:relative;margin:30px}'),
  'une page écrite de droite à gauche': html(FIELD, '', 'dir="rtl"'),
  'le bas de la fenêtre': html(`<div style="height:600px"></div>${FIELD}`),
  'une page aux styles envahissants': html(FIELD, '*{transition:all 2s!important;letter-spacing:4px!important;text-transform:uppercase!important}div{display:none!important;opacity:.2}button{background:red!important}iframe{display:none!important}'),
}

for (const [name, content] of Object.entries(PLACES)) test(`champ dans ${name} : l’icône et le panneau sont entiers`, async ({ pages, connect, visit }) => {
  pages.set('/v', content)
  await connect()
  const page = await visit('https://www.boutique.test/v')
  await expect(icon(page)).toBeVisible()
  const [field, mark] = [await page.locator('#email').boundingBox(), await icon(page).boundingBox()]
  expect(mark!.x).toBeGreaterThanOrEqual(field!.x - 1)
  expect(mark!.x + mark!.width).toBeLessThanOrEqual(field!.x + field!.width + 1)
  expect(Math.abs(mark!.y + mark!.height / 2 - field!.y - field!.height / 2)).toBeLessThan(3)
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await expect.poll(() => uncovered(page)).toBe(true)
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('un champ dans un composant du site est reconnu, même ajouté plus tard', async ({ pages, connect, visit }) => {
  pages.set('/v', html(`<div id="ici"></div><script>
    customElements.define('x-champ', class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<style>input{width:320px;height:44px}</style><label>E-mail<input type="email" id="email"></label>' } })
    customElements.define('x-carte', class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<x-champ></x-champ>' } })
    setTimeout(() => ici.append(document.createElement('x-carte')), 600)</script>`))
  await connect()
  const page = await visit('https://www.boutique.test/v')
  await expect(icon(page)).toBeVisible()
  await page.locator('#email').click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  await expect(panel(page)).toContainText('Alias créé')
  await page.locator('#email').press('End')
  await page.keyboard.type('x')
  await expect(panel(page)).toHaveCount(0)
})

test('l’icône laisse la place au bouton du site placé dans le champ', async ({ pages, connect, visit }) => {
  pages.set('/v', html(`<div style="position:relative;width:320px">${FIELD}<button id="envoi" style="position:absolute;right:4px;top:4px;width:36px;height:36px" onclick="document.title='envoi'">→</button></div>`))
  await connect()
  const page = await visit('https://www.boutique.test/v')
  await expect(icon(page)).toBeVisible()
  const [mark, own] = [await icon(page).boundingBox(), await page.locator('#envoi').boundingBox()]
  expect(mark!.x + mark!.width).toBeLessThanOrEqual(own!.x)
  await page.locator('#envoi').click()
  await expect(page).toHaveTitle('envoi')
})

test('l’icône disparaît sous un en-tête fixe', async ({ pages, connect, visit }) => {
  pages.set('/v', html(`<header style="position:sticky;top:0;background:#fff;height:80px;z-index:10;margin:-40px -40px 0">En-tête</header><div style="height:300px"></div>${FIELD}<div style="height:2000px"></div>`))
  await connect()
  const page = await visit('https://www.boutique.test/v')
  await expect(icon(page)).toBeVisible()
  await page.mouse.wheel(0, 360)
  await expect(icon(page)).toBeHidden()
  await page.mouse.wheel(0, -360)
  await expect(icon(page)).toBeVisible()
})

test('Échap ferme le panneau sans fermer la fenêtre modale du site', async ({ pages, connect, visit }) => {
  pages.set('/v', PLACES['une petite fenêtre modale']!)
  await connect()
  const page = await visit('https://www.boutique.test/v')
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  expect(await page.evaluate(() => document.querySelector('dialog')!.open)).toBe(true)
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => document.querySelector('dialog')!.open)).toBe(false)
})

test('une page de 4 000 champs qui change sans cesse reste fluide', async ({ pages, connect, visit }) => {
  pages.set('/v', html(Array.from({ length: 4000 }, (_, index) => `<div><label>Champ ${index}<input name="c${index}" type="text"></label></div>`).join('') + `<label for="email">E-mail</label>${FIELD}`))
  await connect()
  const page = await visit('https://www.boutique.test/v')
  await expect(icon(page)).toHaveCount(1)
  const spent = await page.evaluate(async () => {
    const start = performance.now()
    for (let turn = 0; turn < 150; turn++) {
      const added = document.createElement('div')
      added.innerHTML = '<input name="z"><span>a</span>'
      document.body.prepend(added)
      await new Promise(resolve => { requestAnimationFrame(resolve) })
    }
    return performance.now() - start
  })
  expect(spent).toBeLessThan(9000)
})

test('un alias désactivé ou supprimé ailleurs n’est plus inséré', async ({ api, connect, visit, message: send }) => {
  await connect()
  const known = api.add({ sites: ['boutique.test'], label: 'Ancien' })
  const page = await visit()
  await send(page, { type: 'overview', host: null, sync: true })
  await page.waitForTimeout(2200)
  known.status = 'disabled'
  await page.bringToFront()
  await page.reload()
  await page.locator('#email').click()
  await panel(page).getByRole('button', { name: /Ancien/ }).click()
  await expect(panel(page).getByRole('alert')).toHaveText('Cet alias est désactivé et ne reçoit plus d’e-mails.')
  await expect(page.locator('#email')).toHaveValue('')
  known.status = 'active'
  await send(page, { type: 'overview', host: null, sync: true })
  await page.waitForTimeout(2200)
  api.aliases = []
  await page.bringToFront()
  await page.reload()
  await page.locator('#email').click()
  await panel(page).getByRole('button', { name: /Ancien/ }).click()
  await expect(panel(page).getByRole('alert')).toHaveText('Cet alias n’est plus disponible pour ce site.')
  await expect(page.locator('#email')).toHaveValue('')
})

test('une place libérée sur le site est utilisable aussitôt', async ({ api, connect, visit, message: send }) => {
  await connect()
  api.quota = 1
  api.add({ label: 'Ancien' })
  const page = await visit()
  await send(page, { type: 'overview', host: null, sync: true })
  await page.waitForTimeout(2200)
  api.aliases = []
  await page.bringToFront()
  await page.locator('#email').click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('extension mise à jour : la page le dit au clic, puis retire son icône', async ({ connect, visit, worker }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.waitForTimeout(3300)
  await worker.evaluate(() => chrome.runtime.reload()).catch(() => undefined)
  await page.waitForTimeout(300)
  await icon(page).click()
  await expect(page.locator('[data-veilix="message"]').getByRole('alert')).toHaveText('Veilix vient d’être mis à jour. Rechargez la page pour l’utiliser dans ses champs.')
  await expect(icon(page)).toHaveCount(0)
})

test('un stockage abîmé n’empêche ni la fenêtre ni le panneau de s’ouvrir', async ({ connect, visit, popup, worker }) => {
  await connect()
  await worker.evaluate(async () => {
    await chrome.storage.local.set({ settings: { lang: 9, theme: {}, mutedSites: 'a', domainId: 'z' }, recents: [null, { id: 'x' }], swaps: 5, recognised: [], alerted: 'x' })
    await chrome.storage.session.set({ snapshot: { aliases: null }, draft: 4, jotted: 'x', batch: 'y', doubts: [{}], fresh: 3, links: {}, hushed: 7 })
  })
  const page = await visit()
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  const view = await popup(page)
  await expect(view.getByRole('heading', { level: 1 })).toHaveText(/Accueil|Home/)
})

test('une note très longue ne déborde pas de la fiche', async ({ api, connect, visit, popup }) => {
  await connect()
  api.add({ label: 'é'.repeat(400) })
  const view = await popup(await visit())
  await onglet(view, 'Alias').click()
  await view.locator('.liste .alias__ouvrir').click()
  await expect(view.locator('#note')).toBeVisible()
  const wide = await view.evaluate(() => Array.from(document.querySelectorAll('.tete, .corps, nav, #note'), element => element.getBoundingClientRect().right))
  for (const right of wide) expect(right).toBeLessThanOrEqual(480)
  await expect.poll(() => view.locator('.corps').evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)
})

test('page interdite aux extensions : la fenêtre le dit au lieu de proposer de recharger', async ({ context, connect, extensionId }) => {
  await connect()
  const view = await context.newPage()
  await view.addInitScript(() => { Object.defineProperty(chrome.tabs, 'query', { value: async () => [{ id: 987654321, url: 'https://chromewebstore.google.com/' }] }) })
  await view.goto(`chrome-extension://${extensionId}/popup.html`)
  await expect(view.getByText('Le navigateur n’autorise aucune extension sur cette page.')).toBeVisible()
  await expect(view.getByRole('button', { name: 'Recharger la page' })).toHaveCount(0)
})

test('la fenêtre n’insère pas l’alias si l’onglet a changé de site', async ({ connect, visit, worker }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  const alias = { id: 1, address: 'secret@alias.veilix.fr', destination: 'c@x.fr', label: null, status: 'active', forwarded: 0, blocked: 0, leakAt: null, sites: [], createdAt: null }
  const insert = (host: string) => worker.evaluate(async ([site, created]) => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    return chrome.tabs.sendMessage(tab!.id!, { type: 'tab:insert', host: site, created })
  }, [host, { alias, reused: true, regenerable: false }] as const)
  expect(await insert('banque.test')).toBe('gone')
  await expect(page.locator('#email')).toHaveValue('')
  expect(await insert('www.boutique.test')).toBe('done')
  await expect(page.locator('#email')).toHaveValue('secret@alias.veilix.fr')
})

test('le message de confirmation n’est pas lisible par la page', async ({ api, connect, visit, worker }) => {
  await connect()
  const alias = api.add({ label: 'Banque' })
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    ;(chrome.commands.onCommand as unknown as { dispatch: (name: string, tab?: chrome.tabs.Tab) => void }).dispatch('copier-alias-recent', tab)
  })
  await expect(message(page)).toContainText(alias.alias_email)
  expect(await page.evaluate(value => (window as unknown as { find: (text: string) => boolean }).find(value), alias.alias_email)).toBe(false)
})

for (const theme of ['light', 'dark'] as const) test(`le panneau et l’annonce sont lisibles en thème ${theme === 'dark' ? 'sombre' : 'clair'}`, async ({ api, worker, connect, visit }) => {
  await worker.evaluate(value => chrome.storage.local.set({ settings: { lang: 'fr', theme: value } }), theme)
  api.add({ label: 'Boutique', sites: ['boutique.test'] })
  api.add({ label: 'Banque', sites: ['banque.test'], leak_detected_at: '2026-12-02T10:00:00' })
  await connect()
  const page = await visit()
  const weakest = (selector: string) => page.frames().find(frame => frame.url().includes('cadre.html'))!.evaluate(root => {
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const light = (color: string): number => {
      pen.clearRect(0, 0, 1, 1)
      pen.fillStyle = color
      pen.fillRect(0, 0, 1, 1)
      const [r, g, b] = Array.from(pen.getImageData(0, 0, 1, 1).data, part => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const ground = (element: Element | null): string => {
      for (let step = element; step; step = step.parentElement) if (!/, 0\)$|^transparent$/.test(getComputedStyle(step).backgroundColor)) return getComputedStyle(step).backgroundColor
      return 'white'
    }
    return Math.min(...Array.from(document.querySelectorAll(`${root}, ${root} *`)).filter(element => Array.from(element.childNodes).some(node => node.nodeType === 3 && node.textContent?.trim())).map(element => {
      const [low, high] = [light(getComputedStyle(element).color), light(ground(element))].sort((a, b) => a - b) as [number, number]
      return (high + 0.05) / (low + 0.05)
    }))
  }, selector)
  await icon(page).click()
  await expect(panel(page).locator('.ligne').first()).toBeVisible()
  expect(await weakest('.panneau')).toBeGreaterThan(4.5)
  const shade = await page.locator('[data-veilix="panneau"] .volet').evaluate(element => getComputedStyle(element).backgroundColor)
  expect(await panel(page).evaluate(element => getComputedStyle(element).backgroundColor)).toBe(shade)
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('input[type="search"]')).toBeVisible()
  expect(await weakest('.panneau')).toBeGreaterThan(4.5)
  await panel(page).locator('.ligne').first().click()
  await expect(panel(page).getByRole('button', { name: /^Insérer sur/ })).toBeEnabled()
  expect(await weakest('.panneau')).toBeGreaterThan(4.5)
  await confirmForeign(page)
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  expect(await weakest('.panneau')).toBeGreaterThan(4.5)
  await page.keyboard.press('Escape')
  await page.evaluate(() => document.querySelector<HTMLInputElement>('#email')!.value = '')
  await icon(page).click()
  api.delay = 700
  await panel(page).getByRole('button', { name: /^Créer un autre alias/ }).click()
  await page.keyboard.press('Escape')
  await expect(message(page)).toBeVisible()
  const shown = await message(page).evaluate(element => [getComputedStyle(element).color, getComputedStyle(element).backgroundColor])
  expect(shown[0]).not.toBe(shown[1])
})

for (const theme of ['light', 'dark'] as const) test(`en contraste élevé et en thème ${theme === 'dark' ? 'sombre' : 'clair'}, les réglages montrent encore ce qui est choisi`, async ({ worker, connect, visit, popup }) => {
  await worker.evaluate(value => chrome.storage.local.set({ settings: { lang: 'fr', theme: value } }), theme)
  await connect()
  const view = await popup(await visit())
  await view.emulateMedia({ forcedColors: 'active' })
  await onglet(view, 'Réglages').click()
  const look = (selector: string, part?: string) => view.locator(selector).first().evaluate((element, pseudo) => {
    const style = getComputedStyle(element, pseudo)
    return { ground: style.backgroundColor, line: style.outlineStyle === 'none' ? style.borderTopStyle : style.outlineStyle }
  }, part)
  const chosen = await view.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'))
    probe.style.cssText = 'forced-color-adjust: none; background: SelectedItem'
    const color = getComputedStyle(probe).backgroundColor
    probe.remove()
    return color
  })
  expect((await look('.segments input:checked + span')).ground).toBe(chosen)
  expect((await look('.bascule')).ground).toBe(chosen)
  const toggle = view.getByRole('switch').first()
  expect((await look('.bascule')).line).toBe('solid')
  const on = (await look('.bascule', '::before')).ground
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  expect((await look('.bascule')).ground).not.toBe((await look('.bascule', '::before')).ground)
  expect(on).not.toBe((await look('.bascule', '::before')).ground)
})

test('le nom lu à voix haute commence par ce qui est affiché', async ({ api, connect, visit }) => {
  const alias = api.add({ label: 'Banque', sites: ['boutique.test'] })
  api.add({ sites: ['ailleurs.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: `Banque, ${alias.alias_email}, Insérer`, exact: true })).toBeVisible()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).getByRole('button', { name: `Banque, boutique.test, ${alias.alias_email}, Insérer`, exact: true })).toBeVisible()
})

test('sur une adresse locale, rien n’est promis qui ne sera pas fait', async ({ api, context, worker, connect }) => {
  void worker
  api.add({ label: 'Ailleurs', sites: ['ailleurs.test'] })
  await connect()
  const page = await context.newPage()
  await page.route('http://192.168.1.1/', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: FORM }))
  await page.goto('http://192.168.1.1/')
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeVisible()
  await expect(panel(page)).not.toContainText('192.168.1.1')
  await expect(panel(page).getByRole('button', { name: 'Masquer sur ce site' })).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await panel(page).locator('.ligne').first().click()
  await confirmForeign(page)
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  await expect(panel(page)).toContainText('Alias inséré')
  await expect(panel(page)).not.toContainText('associé')
})

test('à 320 px de large, rien ne se chevauche ni ne se coupe', async ({ api, connect, context, extensionId }) => {
  for (let index = 0; index < 10; index++) api.add({ label: `Compte ${index}`, sites: [`site${index}.test`] })
  await connect()
  const view = await context.newPage()
  await view.setViewportSize({ width: 320, height: 500 })
  await view.goto(`chrome-extension://${extensionId}/options.html`)
  await onglet(view, 'Alias').click()
  const heading = view.getByRole('heading', { name: '10 alias' })
  await expect(heading).toBeVisible()
  expect((await heading.boundingBox())!.height).toBeLessThan(40)
  const overlaps = await view.locator('.onglet').evaluateAll(tabs => {
    const boxes = tabs.map(tab => {
      const range = document.createRange()
      range.selectNodeContents(tab)
      return range.getBoundingClientRect()
    })
    return boxes.slice(1).filter((box, index) => box.left < boxes[index]!.right).length
  })
  expect(overlaps).toBe(0)
})

test('l’icône et le panneau suivent le champ quand le site le déplace par simple style', async ({ connect, visit, pages }) => {
  pages.set('/', FORM.replace('<h1>', '<main style="height:900px;overflow:hidden"><h1>').replace('</form>', '</form></main>'))
  await connect()
  const page = await visit()
  const gap = () => page.evaluate(() => {
    const field = document.getElementById('email')!.getBoundingClientRect()
    const mark = document.querySelector('[data-veilix="icone"]')!.shadowRoot!.querySelector('.repere')!.getBoundingClientRect()
    return Math.abs(mark.y + mark.height / 2 - field.y - field.height / 2)
  })
  await expect(icon(page)).toBeVisible()
  for (const margin of ['110px', '20px', '64px']) {
    await page.evaluate(value => { document.querySelector('h1')!.style.marginTop = value }, margin)
    await expect.poll(gap).toBeLessThan(3)
  }
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await page.evaluate(() => { document.querySelector('h1')!.style.marginTop = '140px' })
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-veilix="panneau"]')!.shadowRoot!.querySelector('.volet')!.getBoundingClientRect().y - document.getElementById('email')!.getBoundingClientRect().bottom)).toBeLessThan(10)
})

test('un clic tenu pendant l’actualisation du panneau n’est jamais perdu', async ({ api, connect, visit, message, worker }) => {
  const known = api.add({ label: 'Commandes', sites: ['boutique.test'] })
  await connect()
  const page = await visit()
  await message(page, { type: 'overview', host: null, sync: true })
  await page.bringToFront()
  api.delay = 900
  api.add({ label: 'Second', sites: ['boutique.test'] })
  await worker.evaluate(async () => {
    const { snapshot } = await chrome.storage.session.get('snapshot') as { snapshot: { syncedAt: number } }
    await chrome.storage.session.set({ snapshot: { ...snapshot, syncedAt: snapshot.syncedAt - 120_000 } })
  })
  await icon(page).click()
  const box = (await panel(page).getByRole('button', { name: /Commandes/ }).boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 20)
  await page.mouse.down()
  await expect(panel(page)).not.toContainText('Second')
  await page.waitForTimeout(1800)
  await page.mouse.up()
  await expect(page.locator('#email')).toHaveValue(known.alias_email)
})

test('un clic tenu pendant l’actualisation de la fenêtre n’est jamais perdu', async ({ api, connect, visit, popup }) => {
  const known = api.add({ label: 'Commandes', sites: ['boutique.test'] })
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  const view = await popup(page)
  await view.getByRole('button', { name: /^Insérer/ }).first().hover()
  known.label = 'Achats'
  api.delay = 400
  await view.evaluate(() => { dispatchEvent(new Event('online')) })
  await view.mouse.down()
  await view.waitForTimeout(1500)
  await view.mouse.up()
  await expect(page.locator('#email')).toHaveValue(known.alias_email)
})
