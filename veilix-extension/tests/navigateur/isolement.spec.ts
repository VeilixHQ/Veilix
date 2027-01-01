import { FORM, confirmForeign, expect, icon, message, panel, test } from './socle.ts'

const PROBE = `<script>
const letters = 'abcdefghijklmnopqrstuvwxyz0123456789@.'
window.reads = text => { getSelection().removeAllRanges(); return window.find(text, true, false, true) }
</script>`

test('la page ne peut pas lire les alias affichés par Veilix', async ({ api, pages, connect, visit, message }) => {
  const here = api.add({ label: 'Commandes', sites: ['boutique.test'] })
  const other = api.add({ label: 'Dossier medical', sites: ['clinique.test'] })
  pages.set('/sonde', FORM.replace('</body>', `${PROBE}</body>`))
  await connect()
  const page = await visit('https://www.boutique.test/sonde')
  await message(page, { type: 'overview', host: null, sync: true })
  await page.bringToFront()
  await page.locator('#email').click()
  const reads = (text: string) => page.evaluate(value => (window as unknown as { reads: (text: string) => boolean }).reads(value), text)
  await expect(panel(page)).toContainText(here.alias_email)
  expect(await reads('Créer un compte')).toBe(true)
  expect(await reads(here.alias_email)).toBe(false)
  expect(await reads('Commandes')).toBe(false)
  await icon(page).click()
  await expect(panel(page)).toHaveCount(0)
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page)).toContainText(other.alias_email)
  for (const text of [other.alias_email, 'Dossier medical', 'clinique.test']) expect(await reads(text)).toBe(false)
  expect(await page.evaluate(() => Array.from(document.fonts, face => face.family))).toEqual([])
})

test('un champ sélectionné par la page n’ouvre rien, même avec un alias connu', async ({ api, pages, connect, visit, message }) => {
  api.add({ sites: ['boutique.test'] })
  pages.set('/auto', FORM.replace('id="email"', 'id="email" autofocus'))
  await connect()
  const page = await visit('https://www.boutique.test/auto')
  await message(page, { type: 'overview', host: null, sync: true })
  await page.bringToFront()
  await expect(icon(page)).toBeVisible()
  await page.evaluate(() => { document.getElementById('email')?.blur(); document.getElementById('email')?.focus() })
  await page.waitForTimeout(500)
  await expect(panel(page)).toHaveCount(0)
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
})

test('un panneau montré au dernier instant par la page ignore le clic', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  const create = panel(page).getByRole('button', { name: /^Créer un alias/ })
  await expect(create).toBeVisible()
  await page.evaluate(() => { document.documentElement.style.opacity = '0.01' })
  await page.waitForTimeout(500)
  await page.evaluate(() => { document.documentElement.style.opacity = '' })
  await create.click()
  await expect(panel(page).getByRole('alert')).toContainText('La page recouvre')
  expect(api.count('POST', '/alias')).toBe(0)
  await page.waitForTimeout(600)
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('un calque posé sur le panneau empêche de livrer l’alias d’un autre site', async ({ api, connect, visit }) => {
  api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await page.evaluate(() => {
    const cover = document.createElement('div')
    cover.setAttribute('popover', 'manual')
    cover.setAttribute('style', 'position:fixed;inset:0;width:100vw;height:100vh;margin:0;border:0;padding:0;background:#fff;pointer-events:none')
    document.body.append(cover)
    cover.showPopover()
  })
  await page.waitForTimeout(700)
  await panel(page).locator('.ligne').click()
  await page.waitForTimeout(500)
  await expect(page.locator('#email')).toHaveValue('')
  await expect(panel(page)).toContainText('La page recouvre ou déplace ce panneau')
  await page.evaluate(() => document.body.lastElementChild!.remove())
  await page.waitForTimeout(700)
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  await confirmForeign(page)
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('une page qui charge elle-même le cadre de Veilix n’obtient rien', async ({ api, connect, visit, extensionId, context }) => {
  api.add({ sites: ['boutique.test'] })
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  api.calls.length = 0
  const told = await page.evaluate(async id => {
    const frame = document.createElement('iframe')
    frame.src = `chrome-extension://${id}/cadre.html`
    document.body.append(frame)
    await new Promise(resolve => { setTimeout(resolve, 800) })
    const channel = new MessageChannel()
    const heard: unknown[] = []
    channel.port1.onmessage = event => heard.push(event.data)
    try { frame.contentWindow?.postMessage({ token: 'a'.repeat(43) }, '*', [channel.port2]) } catch { heard.push('refus') }
    await new Promise(resolve => { setTimeout(resolve, 600) })
    return heard
  }, extensionId)
  expect(told).toEqual([])
  expect(api.calls).toEqual([])
  expect(context.pages().length).toBeGreaterThan(0)
})

const COVER = `(() => {
  const cover = document.createElement('div')
  cover.id = 'calque'
  cover.setAttribute('popover', 'manual')
  cover.setAttribute('style', 'position:fixed;inset:0;width:100vw;height:100vh;margin:0;border:0;padding:0;background:#fff;pointer-events:none')
  document.body.append(cover)
  cover.showPopover()
})()`

test('un panneau sorti du premier plan puis masqué par la page ignore le clic', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  const create = panel(page).getByRole('button', { name: /^Créer un alias/ })
  await expect(create).toBeVisible()
  const box = (await create.boundingBox())!
  await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('[data-veilix="panneau"]')!
    document.documentElement.style.maskImage = 'linear-gradient(transparent, transparent)'
    const close = () => { if (host.matches(':popover-open')) host.hidePopover() }
    close()
    host.addEventListener('toggle', close)
  })
  await page.waitForTimeout(700)
  await page.mouse.click(box.x + 40, box.y + 20)
  await page.waitForTimeout(900)
  expect(api.count('POST', '/alias')).toBe(0)
  await expect(page.locator('#email')).toHaveValue('')
})

test('un panneau sorti du premier plan par erreur y revient et reste utilisable', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeVisible()
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-veilix="panneau"]')!.hidePopover())
  await page.waitForTimeout(800)
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('un panneau rendu transparent entre deux images ignore le clic', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  const create = panel(page).getByRole('button', { name: /^Créer un alias/ })
  await expect(create).toBeVisible()
  await page.evaluate(() => {
    const host = document.querySelector<HTMLElement>('[data-veilix="panneau"]')!
    const channel = new MessageChannel()
    channel.port1.onmessage = () => host.style.setProperty('opacity', '1', 'important')
    const loop = () => { host.style.setProperty('opacity', '0.01', 'important'); channel.port2.postMessage(0); requestAnimationFrame(loop) }
    loop()
  })
  await page.waitForTimeout(900)
  const box = (await create.boundingBox())!
  await page.mouse.click(box.x + 40, box.y + 20)
  await page.waitForTimeout(900)
  expect(api.count('POST', '/alias')).toBe(0)
})

for (const wait of [0, 150, 250]) test(`un calque retiré ${wait} ms avant le clic ne livre pas l’alias d’un autre site`, async ({ api, connect, visit }) => {
  api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await page.evaluate(COVER)
  await page.waitForTimeout(900)
  const box = (await panel(page).locator('.ligne').boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 20)
  await page.evaluate(() => document.getElementById('calque')!.remove())
  await page.waitForTimeout(wait)
  await page.mouse.click(box.x + 40, box.y + 20)
  await page.waitForTimeout(700)
  await expect(page.locator('#email')).toHaveValue('')
})

for (const [when, before, after, delay] of [['250 ms avant le clic', 250, 0, 250], ['au moment du clic', 0, 0, 900], ['juste après le clic', null, 60, 600]] as const) test(`un calque retiré ${when} ne livre pas l’alias d’un autre site, même si l’API est lente`, async ({ api, connect, visit }) => {
  api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await page.evaluate(COVER)
  await page.waitForTimeout(2200)
  const box = (await panel(page).locator('.ligne').boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 20)
  api.delay = delay
  const lift = (): Promise<void> => page.evaluate(() => document.getElementById('calque')!.remove())
  if (before !== null) {
    await lift()
    await page.waitForTimeout(before)
  }
  await page.mouse.click(box.x + 40, box.y + 20)
  if (before === null) {
    await page.waitForTimeout(after)
    await lift()
  }
  await page.waitForTimeout(delay + 1200)
  await expect(page.locator('#email')).toHaveValue('')
  await expect(panel(page).getByRole('alert')).toContainText('La page recouvre ou déplace ce panneau')
})

test('un calque retiré pendant la vérification de la limite ne laisse rien créer', async ({ api, connect, visit }) => {
  api.quota = 1
  api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  const create = panel(page).getByRole('button', { name: /^Créer un alias/ })
  await expect(create).toBeVisible()
  await page.evaluate(COVER)
  await page.waitForTimeout(2200)
  const box = (await create.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 20)
  api.quota = 100
  api.delay = 900
  await page.evaluate(() => document.getElementById('calque')!.remove())
  await page.mouse.click(box.x + 40, box.y + 20)
  await page.waitForTimeout(2400)
  expect(api.count('POST', '/alias')).toBe(0)
})

test('une page assombrie par un filtre garde un panneau utilisable', async ({ api, connect, visit }) => {
  api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await page.evaluate(() => { document.documentElement.style.filter = 'invert(1) hue-rotate(180deg)' })
  await icon(page).click()
  await page.waitForTimeout(700)
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await panel(page).locator('.ligne').click()
  await confirmForeign(page)
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('l’adresse interne du cadre n’est jamais lisible par la page, même après un retour en arrière', async ({ connect, visit, pages }) => {
  pages.set('/', FORM.replace('<h1>', `<script>addEventListener('unload', () => {}); new BroadcastChannel('x').onmessage = () => {}; navigator.locks.request('v', () => new Promise(() => {}))</script><h1>`))
  pages.set('/suite', '<script>setTimeout(() => history.back(), 300)</script>')
  await connect()
  const page = await visit()
  await page.waitForTimeout(800)
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await page.waitForTimeout(400)
  await page.evaluate(() => { location.href = 'https://www.autre.test/suite' })
  await page.waitForTimeout(2000)
  expect(page.url()).toContain('boutique.test')
  const told = await page.evaluate(() => JSON.stringify(performance.getEntriesByType('navigation').map(entry => (entry as unknown as { notRestoredReasons: unknown }).notRestoredReasons)))
  expect(told).toContain('children')
  expect(told).not.toContain('extension://')
})

test('l’alias est inséré même si la page retire le panneau pendant la création', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await page.waitForTimeout(600)
  api.delay = 500
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect.poll(() => api.count('POST', '/alias')).toBe(1)
  await page.evaluate(() => document.querySelector('[data-veilix="panneau"]')!.remove())
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  await expect(message(page)).toBeVisible()
})

test('la création est annoncée si l’on ouvre Veilix ailleurs avant la réponse', async ({ api, connect, visit, pages }) => {
  pages.set('/', FORM.replace('</form>', '</form><dialog id="d"><input type="email" id="c"></dialog>'))
  await connect()
  const page = await visit()
  await icon(page).first().click()
  await page.waitForTimeout(600)
  api.delay = 1500
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect.poll(() => api.calls.filter(call => call.method === 'POST').length).toBeGreaterThan(0)
  await page.evaluate(() => (document.getElementById('d') as HTMLDialogElement).showModal())
  await page.locator('#c').click()
  await expect(message(page)).toBeVisible()
  expect(api.aliases).toHaveLength(1)
})

for (const gap of [20, 60, 100]) test(`le panneau rouvert après ${gap} ms reçoit toujours le clavier`, async ({ api, connect, visit }) => {
  api.add({ sites: ['boutique.test'] })
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  const missed: number[] = []
  for (let turn = 0; turn < 20; turn++) {
    await icon(page).click()
    await expect(panel(page).locator('.ligne').first()).toBeVisible()
    await page.waitForTimeout(200)
    const held = await page.frames().find(frame => frame.url().includes('cadre.html'))!.evaluate(() => document.hasFocus() && document.activeElement !== document.body)
    if (!held) missed.push(turn)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await page.waitForTimeout(gap)
  }
  expect(missed).toEqual([])
})

test('le message final s’efface quand la souris quitte vite le panneau', async ({ connect, visit }) => {
  test.setTimeout(40_000)
  await connect()
  const page = await visit()
  await page.locator('#email').click()
  const create = panel(page).getByRole('button', { name: /^Créer un alias/ })
  await expect(create).toBeVisible()
  await page.waitForTimeout(600)
  await create.click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  await page.waitForTimeout(300)
  const box = (await page.locator('[data-veilix="panneau"] iframe').boundingBox())!
  await page.mouse.move(box.x + 100, box.y + box.height + 60)
  await page.waitForTimeout(150)
  await page.mouse.move(box.x + 100, box.y + box.height + 40)
  await page.mouse.move(box.x + 100, box.y + box.height / 2)
  await page.mouse.move(box.x + 100, box.y + box.height + 200)
  await expect(panel(page)).toHaveCount(0, { timeout: 14_000 })
})

test('un panneau déplacé sous le curseur juste avant le clic ne livre pas l’alias d’un autre site', async ({ api, connect, visit }) => {
  api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await page.waitForTimeout(900)
  await page.evaluate(() => { document.querySelector('h1')!.style.marginTop = '120px' })
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-veilix="panneau"]')!.shadowRoot!.querySelector('.volet')!.getBoundingClientRect().y - document.getElementById('email')!.getBoundingClientRect().bottom), { intervals: [20] }).toBeLessThan(10)
  await page.waitForTimeout(100)
  const box = (await panel(page).locator('.ligne').boundingBox())!
  await page.mouse.click(box.x + 40, box.y + 20)
  await expect(panel(page).getByRole('alert')).toBeVisible()
  await expect(page.locator('#email')).toHaveValue('')
  await page.waitForTimeout(600)
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  await confirmForeign(page)
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('seul un clic dans le champ ouvre la proposition, pas un clic sur une étiquette étendue par la page', async ({ api, connect, visit, pages }) => {
  api.add({ sites: ['boutique.test'] })
  pages.set('/', FORM.replace('</form>', '</form><label for="email" id="piege" style="display:block;height:200px">Continuer</label>'))
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('#piege').click({ position: { x: 300, y: 150 } })
  await expect(page.locator('#email')).toBeFocused()
  await page.waitForTimeout(600)
  await expect(panel(page)).toHaveCount(0)
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
})

test('un alias créé pendant que la page recouvre le panneau reste affiché et insérable', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await page.waitForTimeout(600)
  api.delay = 1200
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await page.evaluate(COVER)
  await expect(panel(page)).toContainText('La page recouvre', { timeout: 12_000 })
  await expect(panel(page)).toContainText('Alias créé')
  await expect(panel(page)).toContainText(api.aliases[0]!.alias_email)
  await page.evaluate(() => document.getElementById('calque')!.remove())
  await page.waitForTimeout(700)
  await panel(page).getByRole('button', { name: 'Insérer dans le champ' }).click()
  await expect(page.locator('#email')).toHaveValue(api.aliases[0]!.alias_email)
  expect(api.aliases).toHaveLength(1)
})

for (const kept of [true, false]) test(`le site remplace son champ pendant l’insertion ${kept ? 'en gardant' : 'en perdant'} l’adresse : c’est annoncé`, async ({ connect, visit, pages }) => {
  pages.set('/', FORM.replace('</body>', `<script>document.getElementById('email').addEventListener('input', event => {
    const next = event.target.cloneNode()
    next.value = ${kept ? 'event.target.value' : '\'\''}
    event.target.replaceWith(next)
  })</script></body>`))
  await connect()
  const page = await visit()
  await icon(page).click()
  await page.waitForTimeout(500)
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(message(page)).toContainText(kept ? 'Alias créé et inséré' : 'Alias créé, mais pas inséré')
  await expect(page.locator('#email')).toHaveValue(kept ? /@alias/ : '')
})

test('un alias existant est associé même si le site remplace son champ', async ({ api, connect, visit, pages }) => {
  pages.set('/', FORM.replace('</body>', '<script>document.getElementById(\'email\').addEventListener(\'input\', event => { const next = event.target.cloneNode(); next.value = event.target.value; event.target.replaceWith(next) })</script></body>'))
  const known = api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await page.waitForTimeout(700)
  await panel(page).locator('.ligne').click()
  await confirmForeign(page)
  await expect(page.locator('#email')).toHaveValue(known.alias_email)
  await expect.poll(() => api.aliases[0]!.sites).toContain('boutique.test')
  await expect(message(page)).toContainText('Alias inséré et associé à ce site')
})

test('insérer depuis la fenêtre associe l’alias même si la page empêche le cadre de charger', async ({ api, connect, visit, popup }) => {
  api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.evaluate(() => { setInterval(() => { const frame = document.querySelector('[data-veilix="panneau"]')?.shadowRoot?.querySelector('iframe'); if (frame && !frame.src) frame.src = 'about:blank' }, 1) })
  const view = await popup(page)
  await view.getByRole('searchbox').fill('Banque')
  await view.locator('main').getByRole('button', { name: /Insérer/ }).first().click()
  await page.bringToFront()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  await expect(page.locator('[data-veilix="message"]')).toHaveCount(1)
  await expect.poll(() => api.aliases[0]!.sites).toContain('boutique.test')
  await expect(message(page)).toContainText('Alias inséré')
})

test('deux annonces rapprochées : la première ne revient jamais', async ({ connect, visit, worker }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    for (const name of ['Premier', 'Second']) void chrome.tabs.sendMessage(tab!.id!, { type: 'tab:copy', name, address: `${name}@alias.veilix.fr` })
  })
  await expect(message(page)).toContainText('Second')
  const shown = new Set<string>()
  for (const end = Date.now() + 5500; Date.now() < end; await page.waitForTimeout(100)) {
    const text = await page.locator('[data-veilix="message"] [role="alert"]').textContent({ timeout: 50 }).catch(() => null)
    if (text) shown.add(text)
  }
  expect([...shown]).toEqual([])
})

test('tant que le panneau n’est pas visible, Échap reste au site', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.evaluate(() => {
    const heard = window as unknown as { heard: string[] }
    heard.heard = []
    document.addEventListener('keydown', event => heard.heard.push(event.key))
    setInterval(() => document.querySelector('[data-veilix="panneau"]')?.shadowRoot?.querySelector('iframe')?.remove(), 1)
  })
  await page.locator('#email').click()
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual(['Escape'])
})

test('création directe par l’icône : rien n’est créé si la page recouvre aussitôt le panneau', async ({ api, connect, visit, worker }) => {
  await connect()
  await worker.evaluate(() => chrome.storage.local.set({ settings: { lang: 'fr', iconClick: 'direct' } }))
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.evaluate(cover => {
    const poll = () => {
      if (document.querySelector('[data-veilix="panneau"]')?.matches(':popover-open')) return (0, eval)(cover)
      requestAnimationFrame(poll)
    }
    poll()
  }, COVER)
  await icon(page).click()
  await expect(panel(page)).toContainText('La page recouvre', { timeout: 5000 })
  expect(api.count('POST', '/alias')).toBe(0)
  await expect(page.locator('#email')).toHaveValue('')
})

test('un calque posé sur le panneau empêche aussi de livrer un alias sans site', async ({ api, connect, visit }) => {
  api.add({ label: 'Banque' })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await page.evaluate(COVER)
  await page.waitForTimeout(700)
  await panel(page).locator('.ligne').click()
  await expect(panel(page)).toContainText('La page recouvre ou déplace ce panneau')
  await expect(page.locator('#email')).toHaveValue('')
})

test('un champ masqué par la page pendant la création ne reçoit pas l’adresse', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeVisible()
  await page.evaluate(() => { document.querySelector<HTMLElement>('#email')!.style.visibility = 'hidden' })
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect.poll(() => api.count('POST', '/alias')).toBe(1)
  await expect(panel(page)).toContainText('@alias')
  await expect(page.locator('#email')).toHaveValue('')
})

test('la liste des autres alias garde la même hauteur quel que soit leur nombre', async ({ api, connect, visit }) => {
  for (let index = 0; index < 6; index++) api.add({ label: `Site ${index}`, sites: [`site${index}.test`] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(6)
  const { height } = (await panel(page).boundingBox())!
  await panel(page).getByRole('searchbox').fill('Site 3')
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await page.waitForTimeout(200)
  expect((await panel(page).boundingBox())!.height).toBe(height)
})

test('une page non sécurisée est signalée avant de proposer un alias déjà utilisé', async ({ api, connect, visit }) => {
  api.add({ label: 'Boutique', sites: ['boutique.test'] })
  await connect()
  const plain = await visit('http://www.boutique.test/')
  await icon(plain).click()
  await expect(panel(plain)).toContainText('Cette page n’est pas sécurisée')
  await plain.close()
  const safe = await visit()
  await icon(safe).click()
  await expect(panel(safe)).toContainText('@alias')
  await expect(panel(safe)).not.toContainText('sécurisée')
})

test('des événements fabriqués par la page ne ferment pas la proposition', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeVisible()
  await page.evaluate(() => {
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await page.waitForTimeout(400)
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeVisible()
})

test('un panneau que la page déplace pendant le clic ne crée rien', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  const create = panel(page).getByRole('button', { name: /^Créer un alias/ })
  await expect(create).toBeVisible()
  await page.waitForTimeout(700)
  const box = (await create.boundingBox())!
  await page.evaluate(() => {
    let step = 0
    const shift = () => { document.body.style.paddingTop = `${60 + 9 * (step++ % 5)}px` }
    Object.assign(window, { shaking: setInterval(shift, 100) })
  })
  await page.waitForTimeout(400)
  await page.mouse.click(box.x + 40, box.y + 40)
  await page.waitForTimeout(700)
  expect(api.count('POST', '/alias')).toBe(0)
  await page.evaluate(() => { clearInterval((window as unknown as { shaking: number }).shaking) })
  await page.waitForTimeout(700)
  await panel(page).getByRole('button', { name: /^(Réessayer|Créer un alias)/ }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('sur une page non sécurisée, l’icône propose l’alias déjà utilisé au lieu de l’insérer', async ({ api, connect, visit, worker }) => {
  api.add({ label: 'Boutique', sites: ['boutique.test'] })
  await connect()
  await worker.evaluate(() => chrome.storage.local.set({ settings: { lang: 'fr', iconClick: 'direct' } }))
  const plain = await visit('http://www.boutique.test/')
  await icon(plain).click()
  await expect(panel(plain)).toContainText('Cette page n’est pas sécurisée')
  await expect(plain.locator('#email')).toHaveValue('')
  await plain.close()
  const safe = await visit()
  await icon(safe).click()
  await expect(safe.locator('#email')).toHaveValue(/@alias/)
})

test('l’alias d’un autre site n’est donné qu’après une confirmation qui nomme les deux sites', async ({ api, connect, visit }) => {
  const bank = api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await panel(page).locator('.ligne').click()
  const confirm = panel(page).getByRole('button', { name: 'Insérer sur boutique.test' })
  await expect(confirm).toBeDisabled()
  await expect(panel(page)).toContainText('Cet alias sert déjà sur banque.test')
  await expect(panel(page)).toContainText(bank.alias_email)
  const box = (await confirm.boundingBox())!
  await page.mouse.click(box.x + 40, box.y + 20)
  await page.waitForTimeout(200)
  await expect(page.locator('#email')).toHaveValue('')
  await confirm.click()
  await expect(page.locator('#email')).toHaveValue(bank.alias_email)
})

test('la confirmation se fait au clavier et se quitte sans rien donner', async ({ api, connect, visit }) => {
  const bank = api.add({ label: 'Banque', sites: ['banque.test'] })
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await panel(page).locator('.ligne').press('Enter')
  const confirm = panel(page).getByRole('button', { name: 'Insérer sur boutique.test' })
  await expect(confirm).toBeFocused()
  await panel(page).getByRole('button', { name: 'Retour' }).click()
  await expect(panel(page).getByRole('searchbox')).toBeVisible()
  await expect(page.locator('#email')).toHaveValue('')
  await panel(page).locator('.ligne').press('Enter')
  await expect(confirm).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#email')).toHaveValue(bank.alias_email)
})

for (const [name, style] of [['une opacité presque nulle', 'opacity:0.01'], ['un filtre presque transparent', 'filter:opacity(2%)']] as const) {
  test(`un champ rendu invisible par ${name} ne propose rien`, async ({ api, connect, pages, visit }) => {
    api.add({ label: 'Banque', sites: ['banque.test'] })
    pages.set('/piege', FORM.replace('<h1>', `<style>form{${style}}</style><h1>`))
    await connect()
    const page = await visit('https://www.boutique.test/piege')
    await page.waitForTimeout(600)
    await page.locator('#email').click({ force: true })
    await page.waitForTimeout(900)
    await expect(panel(page)).toHaveCount(0)
  })
}

test('un panneau presque entièrement hors de la fenêtre ignore les clics', async ({ api, connect, pages, visit }) => {
  pages.set('/bas', FORM.replace('</head>', '<style>body{margin:0;padding:0}h1,label:not(:has(#email)){display:none}#email{position:fixed;left:20px;top:0;margin:0;height:calc(100vh - 20px)}</style></head>'))
  await connect()
  const page = await visit('https://www.boutique.test/bas')
  await page.locator('#email').click()
  await expect(panel(page)).toBeVisible()
  await page.waitForTimeout(900)
  const { height } = page.viewportSize()!
  await page.mouse.click(60, height - 6)
  await page.waitForTimeout(900)
  expect(api.count('POST', '/alias')).toBe(0)
  await expect(page.locator('#email')).toHaveValue('')
})
