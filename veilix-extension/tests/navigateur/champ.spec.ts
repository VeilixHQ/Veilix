import { build } from 'esbuild'
import type { Page } from '@playwright/test'
import { FORM, confirmForeign, expect, icon, message, panel, test } from './socle.ts'

test('créer un alias depuis le champ, sans soumettre ni toucher aux autres champs', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    for (const type of ['submit', 'input', 'change']) document.addEventListener(type, event => { seen.push(`${type}:${(event.target as HTMLInputElement).name}`) }, true)
  })
  await icon(page).click()
  await expect(panel(page)).toContainText('Les e-mails arrivent dans votre boîte habituelle.')
  expect(api.count('POST', '/alias')).toBe(0)
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).dblclick()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  await expect(page.locator('#email')).toHaveValue(/@alias\.veilix\.fr$/)
  await expect(page.locator('[name=prenom]')).toHaveValue('Camille-Secret')
  await expect(page.locator('[name=mdp]')).toHaveValue('motdepasse-secret')
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(['input:email', 'change:email'])
  expect(api.count('POST', '/alias')).toBe(1)
  expect(api.calls.find(call => call.method === 'POST')?.body).toEqual({ site: 'www.boutique.test' })
  expect(page.url()).toBe('https://www.boutique.test/')
  expect(JSON.stringify(api.calls)).not.toMatch(/secret/i)
})

test('visiter une page n’envoie aucune requête', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.locator('#email').click()
  await page.waitForTimeout(500)
  expect(api.calls).toEqual([])
})

test('un alias connu est proposé à l’entrée dans le champ, y compris sur un sous-domaine', async ({ api, connect, visit, message }) => {
  await connect()
  const known = api.add({ label: 'Commandes', sites: ['boutique.test'] })
  api.add({ sites: ['autre-boutique.test'] })
  const page = await visit('https://compte.boutique.test/')
  await message(page, { type: 'overview', host: null, sync: true })
  await page.bringToFront()
  await page.locator('#email').click()
  await expect(panel(page)).toContainText('Commandes')
  await expect(panel(page).locator('.ligne')).toHaveCount(2)
  await expect(page.locator('#email')).toBeFocused()
  await panel(page).getByRole('button', { name: `${known.alias_email}, Insérer` }).click()
  await expect(page.locator('#email')).toHaveValue(known.alias_email)
  await expect(panel(page)).toContainText('Alias inséré')
  expect(api.count('POST', '/alias')).toBe(0)
  await panel(page).getByRole('button', { name: 'Retirer', exact: true }).click()
  await expect(page.locator('#email')).toHaveValue('')
  await expect(panel(page)).toContainText('Retiré du champ')
})

test('un domaine voisin ne reçoit pas l’alias d’un autre site', async ({ api, connect, visit }) => {
  await connect()
  api.add({ sites: ['boutique.test'] })
  const page = await visit('https://fausseboutique.test/')
  await icon(page).click()
  await expect(panel(page)).toContainText('Sera associé à fausseboutique.test')
})

test('choisir un autre alias, avec recherche, l’associe au site', async ({ api, connect, visit }) => {
  await connect()
  const bank = api.add({ label: 'Épicerie', sites: ['marche.test'] })
  api.add({ label: 'Journal' })
  api.add({ label: 'Épicerie fermée', status: 'disabled' })
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(2)
  await panel(page).getByRole('searchbox').fill('epicerie')
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await panel(page).locator('.ligne').click()
  await confirmForeign(page)
  await expect(page.locator('#email')).toHaveValue(bank.alias_email)
  await expect.poll(() => bank.sites).toEqual(['marche.test', 'boutique.test'])
})

test('un alias désactivé est signalé et ne peut pas être inséré', async ({ api, connect, visit }) => {
  await connect()
  api.add({ sites: ['boutique.test'], status: 'disabled' })
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toContainText('Désactivé, ne reçoit plus d’e-mails')
  await expect(panel(page).getByRole('button', { name: /Insérer$/ })).toHaveCount(0)
})

test('changer d’adresse remplace la valeur et ne laisse qu’un alias', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await expect(page.locator('#email')).not.toHaveValue(first)
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  await expect.poll(() => api.aliases.length).toBe(1)
})

test('un alias en attente de confirmation n’est pas inséré d’office', async ({ api, connect, visit }) => {
  await connect()
  api.created = 'pending'
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('attend la confirmation de votre boîte')
  await expect(page.locator('#email')).toHaveValue('')
  await expect(panel(page).getByRole('link', { name: /Confirmer ma boîte/ })).toHaveAttribute('href', /\/dashboard\?statut=pending$/)
  await panel(page).getByRole('button', { name: 'Insérer quand même' }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('hors ligne puis nouvelle tentative : un seul alias', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toContainText('Créer un alias')
  api.faults.push({ method: 'POST', path: /^\/alias$/, kind: 'lost', times: 1 }, { method: 'GET', path: /^\/alias$/, kind: 'offline', times: 0 })
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  expect(api.aliases.length).toBe(1)
})

test('erreur du serveur : message clair et reprise', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  api.faults.push({ method: 'POST', path: /^\/alias$/, kind: 'status', status: 403, detail: 'LIMIT_REACHED_PRO', times: 1 }, { method: 'POST', path: /^\/alias$/, kind: 'status', status: 503, times: 1 })
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page).getByRole('alert')).toContainText('Désactivez un alias pour en créer un autre')
  await expect(panel(page).getByRole('link', { name: /Voir les offres/ })).toBeVisible()
  const opened = page.context().waitForEvent('page')
  await panel(page).getByRole('button', { name: 'Tous mes alias' }).click()
  const manager = await opened
  await expect(manager).toHaveURL(/options\.html#aliases$/)
  await manager.close()
  await page.bringToFront()
  await page.keyboard.press('Escape')
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page).getByRole('alert')).toContainText('problème temporaire')
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('appareil déconnecté à distance : la connexion est redemandée', async ({ api, connect, visit }) => {
  const hash = await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  api.hashes.delete(hash)
  await icon(page).click()
  await expect(panel(page)).toContainText('Appareil déconnecté')
  await expect(panel(page).getByRole('button', { name: 'Connecter l’extension' })).toBeVisible()
})

test('non connecté : le panneau invite à se connecter', async ({ visit }) => {
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toContainText('Votre clé d’accès Veilix reste sur le site')
})

test('champs ajoutés, masqués et retirés : une seule icône par champ visible', async ({ pages, connect, visit }) => {
  pages.set('/dynamique', '<!doctype html><body style="padding:50px"><div id="zone"></div></body>')
  await connect()
  const page = await visit('https://www.boutique.test/dynamique')
  await expect(icon(page)).toHaveCount(0)
  await page.evaluate(() => {
    const zone = document.getElementById('zone') as HTMLElement
    zone.innerHTML = '<form><input type="email" id="a" style="width:300px;height:40px"><input name="courriel" id="b" style="width:300px;height:40px;display:none"><input name="ville" style="width:300px;height:40px"><input type="password" style="width:300px;height:40px"></form>'
  })
  const seen = page.locator('[data-veilix="icone"] button:visible')
  await expect(seen).toHaveCount(1)
  await page.evaluate(() => { (document.getElementById('b') as HTMLElement).style.display = 'block' })
  await expect(seen).toHaveCount(2)
  await page.evaluate(async () => {
    for (let i = 0; i < 30; i++) {
      document.body.append(document.createElement('p'))
      await new Promise(resolve => { setTimeout(resolve, 10) })
    }
  })
  await expect(page.locator('[data-veilix="icone"]')).toHaveCount(2)
  await page.evaluate(() => document.querySelector('form')?.remove())
  await expect(page.locator('[data-veilix="icone"]')).toHaveCount(0)
})

test('dans une fenêtre modale native, l’icône et le panneau restent utilisables', async ({ pages, connect, visit }) => {
  pages.set('/modale', '<!doctype html><dialog style="padding:40px;width:420px;height:420px"><input type="email" id="email" style="width:320px;height:44px"></dialog><script>document.querySelector("dialog").showModal()</script>')
  await connect()
  const page = await visit('https://www.boutique.test/modale')
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('un champ contrôlé par React garde l’alias dans son état', async ({ pages, connect, visit }) => {
  const bundle = await build({
    stdin: {
      contents: `import { createElement as e, useState } from 'react'
        import { createRoot } from 'react-dom/client'
        function App() {
          const [email, setEmail] = useState('')
          const [renders, setRenders] = useState(0)
          return e('form', { onSubmit: () => { document.title = 'ENVOYE' } },
            e('input', { id: 'email', type: 'email', value: email, style: { width: 320, height: 44 }, onChange: event => { setEmail(event.target.value); setRenders(renders + 1) } }),
            e('output', null, email + '|' + renders), e('button', { type: 'button', onClick: () => setRenders(renders + 1) }, 'rendre'))
        }
        createRoot(document.getElementById('racine')).render(e(App))`,
      resolveDir: import.meta.dirname,
    },
    bundle: true, write: false, minify: true, define: { 'process.env.NODE_ENV': '"production"' },
  })
  pages.set('/react', `<!doctype html><meta charset="utf-8"><div id="racine" style="padding:40px"></div><script>${bundle.outputFiles[0]?.text.replaceAll('</script', '<\\/script')}</script>`)
  await connect()
  const page = await visit('https://www.boutique.test/react')
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const value = await page.locator('#email').inputValue()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'rendre' }).click()
  await expect(page.locator('#email')).toHaveValue(value)
  await expect(page.locator('output')).toHaveText(`${value}|2`)
  expect(await page.title()).not.toBe('ENVOYE')
})

test('un site qui efface la valeur est signalé, l’adresse reste copiable', async ({ pages, connect, visit }) => {
  pages.set('/refus', '<!doctype html><input type="email" id="email" style="margin:40px;width:320px;height:44px"><script>document.querySelector("input").addEventListener("input",e=>{e.target.value=""})</script>')
  await connect()
  const page = await visit('https://www.boutique.test/refus')
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page).getByRole('alert')).toContainText('n’a pas accepté l’adresse')
  await expect(panel(page).getByRole('button', { name: 'Copier' })).toBeVisible()
})

test('la page ne peut ni cliquer à la place de l’utilisateur, ni parler au service', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await page.evaluate(() => {
    const host = document.querySelector('[data-veilix="icone"]') as HTMLElement
    host.shadowRoot?.querySelector('button')?.click()
    window.postMessage({ type: 'site:create', another: true }, '*')
    window.postMessage({ from: 'veilix-site', type: 'connected' }, '*')
  })
  await page.waitForTimeout(400)
  await expect(panel(page)).toHaveCount(0)
  expect(api.calls).toEqual([])
  expect(await page.evaluate(() => typeof (globalThis as { chrome?: { storage?: unknown } }).chrome?.storage)).toBe('undefined')
})

test('une politique de sécurité stricte n’empêche pas l’affichage', async ({ context, connect, visit }) => {
  await context.route('https://strict.test/', route => route.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': 'default-src \'none\'; style-src \'none\'; require-trusted-types-for \'script\'' }, body: '<!doctype html><input type="email" size="60">' }))
  await connect()
  const page = await visit('https://strict.test/')
  await icon(page).click()
  await expect(panel(page)).toBeVisible()
  await expect(page.locator('[data-veilix="panneau"] .volet')).toHaveCSS('border-top-left-radius', '16px')
})

test('clavier : fermer par Échap rend le champ', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await page.locator('#email').focus()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('#email')).toBeFocused()
})

test('ne plus proposer sur ce site retire l’icône', async ({ api, connect, visit, message }) => {
  await connect()
  api.add({ sites: ['boutique.test'] })
  const page = await visit()
  await message(page, { type: 'overview', host: null, sync: true })
  await page.bringToFront()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Masquer sur ce site' }).click()
  await expect(icon(page)).toHaveCount(0)
})

test('l’alias reste dans le champ tant que la page ne change pas', async ({ pages, connect, visit }) => {
  pages.set('/deux', FORM.replace('id="email"', 'id="email" readonly').replace('</form>', '<input type="email" id="second"></form>'))
  await connect()
  const page = await visit('https://www.boutique.test/deux')
  await expect(icon(page)).toHaveCount(1)
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(page.locator('#second')).toHaveValue(/@alias/)
  await expect(page.locator('#email')).toHaveValue('')
})

test('un panneau rendu invisible par la page ignore les clics', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeVisible()
  await page.evaluate(() => { document.documentElement.style.opacity = '0.01' })
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await page.waitForTimeout(300)
  expect(api.count('POST', '/alias')).toBe(0)
  await expect(panel(page)).toContainText('La page recouvre ou déplace ce panneau')
  await page.evaluate(() => { document.documentElement.style.opacity = '' })
  await page.waitForTimeout(700)
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('la copie de secours ne passe pas par le document de la page', async ({ api, context, connect, visit, worker }) => {
  await context.route('http://clair.test/', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: FORM }))
  await connect()
  const alias = api.add({ label: 'Banque' })
  const page = await visit('http://clair.test/')
  await expect(icon(page)).toBeVisible()
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => seen.push((node as HTMLElement).outerHTML + ((node as HTMLTextAreaElement).value ?? ''))))).observe(document, { childList: true, subtree: true })
    document.addEventListener('copy', event => seen.push(`copie:${getSelection()}${event.clipboardData?.getData('text/plain')}`), true)
    window.addEventListener('copy', event => seen.push(`copie:${getSelection()}${event.clipboardData?.getData('text/plain')}`), true)
  })
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    ;(chrome.commands.onCommand as unknown as { dispatch: (name: string, tab?: chrome.tabs.Tab) => void }).dispatch('copier-alias-recent', tab)
  })
  await expect(message(page)).toHaveText(/^Copié\u00a0: .*@alias/)
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen.join())
  expect(seen).not.toContain(alias.alias_email)
  await page.locator('#email').focus()
  await page.keyboard.press('Control+V')
  await expect(page.locator('#email')).toHaveValue(alias.alias_email)
})

test('après l’insertion, le champ garde la main et la confirmation se ferme', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un alias/ })).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Mes autres alias' })).toHaveCount(0)
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  await expect(page.locator('#email')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('#email')).toBeFocused()
})

test('le panneau s’ouvre avec les alias déjà connus sans attendre le réseau', async ({ api, connect, visit, message }) => {
  await connect()
  const known = api.add({ sites: ['boutique.test'] })
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  await message(page, { type: 'overview', host: null, sync: true })
  await page.bringToFront()
  api.delay = 4000
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: `${known.alias_email}, Déjà utilisé sur boutique.test, Insérer` })).toBeVisible({ timeout: 1500 })
})

test('le panneau utilise les polices de Veilix même si la page interdit tout chargement', async ({ connect, visit, pages }) => {
  await connect()
  pages.set('/', '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Strict</title><input type="email" id="email">')
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toBeVisible()
  await expect.poll(() => page.frames()[1]!.evaluate(() => document.fonts.check('14px "Instrument Sans Variable"') && Array.from(document.fonts, face => `${face.family}:${face.status}`).join())).toContain('loaded')
})

test('un second clic sur l’icône referme le panneau', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toBeVisible()
  await icon(page).click()
  await expect(panel(page)).toHaveCount(0)
  await icon(page).click()
  await expect(panel(page)).toBeVisible()
})

test('quand la limite est atteinte, le panneau propose un alias existant', async ({ api, connect, visit }) => {
  await connect()
  api.add({ label: 'Banque', sites: ['banque.test'] })
  api.faults.push({ method: 'POST', path: /^\/alias$/, kind: 'status', status: 429, times: 1 })
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page).getByRole('alert')).toContainText('Limite quotidienne')
  await panel(page).getByRole('button', { name: 'Choisir un alias existant' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await expect(panel(page).locator('.ligne__site')).toHaveText('banque.test')
  await panel(page).locator('.ligne').click()
  await confirmForeign(page)
  await expect(panel(page)).toContainText('Alias inséré et associé à ce site')
})

test('la liste des alias reste lisible quand elle est longue', async ({ api, connect, visit }) => {
  await connect()
  for (let rank = 1; rank <= 9; rank++) api.add({ label: `Alias ${rank}`, sites: [`site-${rank}.test`], ...(rank === 4 ? { leak_detected_at: '2026-12-02T10:00:00' } : {}) })
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(9)
  const cut = await panel(page).locator('.ligne').evaluateAll(rows => rows.filter(row => row.scrollHeight > row.clientHeight).length)
  expect(cut).toBe(0)
  await page.setViewportSize({ width: 460, height: 620 })
  await expect.poll(() => panel(page).evaluate(box => box.getBoundingClientRect().bottom <= innerHeight)).toBe(true)
})

test('insérer depuis la fenêtre montre le champ rempli, même plus bas dans la page', async ({ api, connect, visit, popup }) => {
  await connect()
  const alias = api.add({ label: 'Commandes', sites: ['boutique.test'] })
  const page = await visit()
  await page.evaluate(() => {
    const space = document.createElement('div')
    space.style.height = '3000px'
    document.body.prepend(space)
    scrollTo(0, 0)
  })
  const view = await popup(page)
  await view.getByRole('button', { name: /^Insérer/ }).first().click().catch(() => undefined)
  await expect(page.locator('#email')).toHaveValue(alias.alias_email)
  await expect(page.locator('#email')).toBeInViewport()
})

test('retirer un alias tout juste créé permet de le supprimer', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  await panel(page).getByRole('button', { name: 'Retirer' }).click()
  await panel(page).getByRole('button', { name: 'Supprimer l’alias' }).click()
  await expect(panel(page)).toContainText('Cette action est définitive')
  expect(api.aliases.length).toBe(1)
  await panel(page).getByRole('button', { name: 'Supprimer' }).click()
  await expect(panel(page)).toContainText('Alias supprimé')
  expect(api.aliases.length).toBe(0)
  await expect(page.locator('#email')).toHaveValue('')
})

test('après l’insertion, le panneau laisse le champ suivant libre', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const field = (await page.locator('#email').boundingBox())!
  await expect.poll(async () => { const box = (await panel(page).boundingBox())!; return box.y + box.height }).toBeLessThanOrEqual(field.y)
})

test('rouvrir le panneau sur un champ rempli permet encore de retirer l’alias', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  await panel(page).getByRole('button', { name: 'Fermer' }).click()
  await icon(page).click()
  await expect(panel(page)).toContainText('Alias inséré')
  await expect(panel(page).getByRole('button', { name: 'Remplacer par une autre' })).toBeVisible()
  await panel(page).getByRole('button', { name: 'Retirer' }).click()
  await expect(page.locator('#email')).toHaveValue('')
})

test('une association refusée est dite, puis réessayée', async ({ api, connect, visit }) => {
  await connect()
  api.add({ label: 'Libre' })
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  api.faults.push({ method: 'PATCH', path: /^\/alias\/\d+/, kind: 'status', status: 500, times: 9 }, { method: 'PUT', path: /^\/alias\/\d+/, kind: 'status', status: 500, times: 9 })
  await panel(page).getByRole('button', { name: /Libre/ }).click()
  await confirmForeign(page)
  await expect(panel(page)).toContainText('pas encore associé à ce site')
  await expect(page.locator('#email')).not.toHaveValue('')
  api.faults.length = 0
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  await expect(panel(page)).toContainText('Alias inséré et associé à ce site')
})

test('remplacer puis passer au champ suivant : l’adresse du champ existe toujours', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  api.delay = 500
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await page.locator('input[type="password"]').click()
  await expect.poll(() => api.count('POST', '/alias')).toBe(2)
  await expect(page.locator('#email')).not.toHaveValue(first, { timeout: 12_000 })
  await expect(panel(page)).toContainText('la première est conservée')
  const kept = await page.locator('#email').inputValue()
  expect(api.aliases.map(alias => alias.alias_email).sort()).toEqual([first, kept].sort())
  await expect(page.locator('input[type="password"]')).toBeFocused()
})

for (const [name, forged] of [['envoyé', false], ['envoyé par un script', true]] as const) test(`un formulaire ${name} pendant un remplacement garde une adresse qui fonctionne`, async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  api.delay = 500
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await page.evaluate(forged => {
    const form = document.querySelector('form')!
    form.addEventListener('submit', event => event.preventDefault())
    if (forged) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    else form.requestSubmit()
  }, forged)
  if (!forged) {
    await expect(message(page)).toContainText('Alias créé, mais pas inséré', { timeout: 12_000 })
    await expect(page.locator('#email')).toHaveValue(first)
  }
  await expect.poll(() => api.aliases.length).toBe(2)
  await page.waitForTimeout(900)
  expect(api.aliases.some(alias => alias.alias_email === first)).toBe(true)
})

for (const [name, body, send] of [
  ['un formulaire envoyé sans changer de page', FORM.replace('<form ', '<form onsubmit="event.preventDefault()" '), 'S’inscrire'],
  ['une adresse envoyée par un simple bouton', FORM.replace(/<\/?form[^>]*>/g, '').replace('<button>', '<button type="button">'), 'S’inscrire'],
] as const) test(`${name} : « Remplacer » garde l’adresse déjà transmise`, async ({ api, pages, connect, visit }) => {
  pages.set('/envoi', body)
  await connect()
  const page = await visit('https://www.boutique.test/envoi')
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  await page.getByRole('button', { name: send }).click()
  await expect(panel(page)).toHaveCount(0)
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await expect(page.locator('#email')).not.toHaveValue(first)
  await expect(panel(page)).toContainText('la première est conservée')
  expect(api.aliases.map(alias => alias.alias_email)).toContain(first)
  expect(api.aliases).toHaveLength(2)
})

const FRAME = '<!doctype html><button onclick="parent.postMessage(1, \'*\')">Je ne suis pas un robot</button>'
const LOOSE = FORM.replace(/<\/?form[^>]*>/g, '')

for (const [name, body, act] of [
  ['un envoi avec la touche Entrée, sans formulaire', LOOSE, async page => { await page.locator('[name=mdp]').press('Enter') }],
  ['un envoi lancé par le site', FORM.replace('<form ', '<form onsubmit="event.preventDefault()" '), async page => { await page.evaluate(() => document.querySelector('form')!.requestSubmit()) }],
  ['un bouton retiré dès l’appui', LOOSE.replace('<button>', '<button type="button" onpointerdown="this.replaceWith(\'Envoyé\')">'), async page => { await page.getByRole('button', { name: 'S’inscrire' }).click({ noWaitAfter: true }).catch(() => undefined) }],
  ['un clic dans un cadre d’un autre site', FORM.replace('</body>', '<iframe src="https://verification.test/cadre" style="position:absolute;top:60px;left:600px"></iframe></body>'), async page => { await page.frameLocator('iframe[src*="verification"]').getByRole('button').click() }],
  ['une copie de l’adresse depuis le champ', FORM, async page => {
    await page.locator('#email').click({ clickCount: 3 })
    await page.keyboard.press('Control+c')
  }],
  ['une coupe suivie d’un collage dans le champ', FORM, async page => {
    await page.locator('#email').click({ clickCount: 3 })
    await page.keyboard.press('Control+x')
    await page.keyboard.press('Control+v')
  }],
  ['un glisser de l’adresse hors du champ', FORM.replace('type="email"', 'type="text" inputmode="email"'), async page => {
    await page.locator('#email').click({ clickCount: 3 })
    const box = (await page.locator('#email').boundingBox())!
    await page.mouse.move(box.x + 30, box.y + 22)
    await page.mouse.down()
    await page.mouse.move(box.x + 120, box.y + 260, { steps: 12 })
    await page.mouse.up()
  }],
] as [string, string, (page: Page) => Promise<void>][]) test(`${name} : « Remplacer » garde l’adresse`, async ({ api, pages, connect, visit }) => {
  pages.set('/envoi', body)
  pages.set('/cadre', FRAME)
  await connect()
  const page = await visit('https://www.boutique.test/envoi')
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  await act(page)
  await page.waitForTimeout(100)
  await page.locator('[name=mdp]').click()
  await expect(panel(page)).toHaveCount(0)
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await expect(page.locator('#email')).not.toHaveValue(first)
  await expect(panel(page)).toContainText('la première est conservée')
  expect(api.aliases.map(alias => alias.alias_email)).toContain(first)
})

test('une adresse copiée dans le panneau n’est plus supprimée par un remplacement', async ({ api, connect, context, visit, message, worker }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await connect()
  await worker.evaluate(() => chrome.storage.local.set({ settings: { lang: 'fr', insert: 'ask' } }))
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await panel(page).getByRole('button', { name: 'Copier' }).click()
  await expect(panel(page).getByRole('button', { name: 'Remplacer par une autre' })).toHaveCount(0)
  const { id } = api.aliases[0]!
  await expect.poll(async () => (await message(page, { type: 'regenerate', id, host: 'www.boutique.test', choice: null }) as { value?: { kept?: boolean } }).value?.kept).toBe(true)
  expect(api.aliases.map(alias => alias.id)).toContain(id)
})

test('après un envoi, « Retirer » ne propose plus de supprimer l’alias', async ({ api, pages, connect, visit }) => {
  pages.set('/envoi', FORM.replace('<form ', '<form onsubmit="event.preventDefault()" '))
  await connect()
  const page = await visit('https://www.boutique.test/envoi')
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  await page.getByRole('button', { name: 'S’inscrire' }).click()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Retirer', exact: true }).click()
  await expect(panel(page)).toContainText('Retiré du champ')
  await expect(panel(page).getByRole('button', { name: 'Supprimer l’alias' })).toHaveCount(0)
  expect(api.aliases).toHaveLength(1)
})

test('extension révoquée depuis le site : l’alias d’un autre site n’est plus inséré', async ({ api, connect, visit, message }) => {
  api.add({ label: 'Banque', sites: ['banque.test'] })
  const hash = await connect()
  await message(await visit(), { type: 'overview', host: null, sync: true })
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Mes autres alias' }).click()
  const choice = panel(page).getByRole('button', { name: /^Banque/ })
  await expect(choice).toBeVisible()
  await page.waitForTimeout(2100)
  api.hashes.delete(hash)
  await choice.click()
  await expect(panel(page)).toContainText('Appareil déconnecté')
  await expect(page.locator('#email')).toHaveValue('')
})

test('panneau fermé puis rouvert sans rien envoyer : « Remplacer » supprime encore l’ancienne adresse', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  await page.locator('input[type="password"]').click()
  await expect(panel(page)).toHaveCount(0)
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await expect(panel(page)).toContainText('la première est supprimée')
  expect(api.aliases).toHaveLength(1)
})

test('un événement fabriqué par la page ne passe pas pour une copie', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  await page.evaluate(() => { for (const type of ['copy', 'cut', 'dragstart']) document.querySelector('#email')!.dispatchEvent(new Event(type, { bubbles: true, composed: true })) })
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await expect(page.locator('#email')).not.toHaveValue(first)
  await expect.poll(() => api.aliases.map(alias => alias.alias_email)).not.toContain(first)
})

test('adresse copiée à la main dans le panneau : elle n’est plus remplaçable, même après l’insertion', async ({ api, connect, visit, worker, context }) => {
  await context.grantPermissions(['clipboard-read'])
  await connect()
  await worker.evaluate(() => chrome.storage.local.set({ settings: { lang: 'fr', insert: 'ask' } }))
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page).getByRole('button', { name: 'Remplacer par une autre' })).toBeVisible()
  await panel(page).locator('.adresse').click()
  await page.keyboard.press('Control+c')
  await expect(panel(page).getByRole('button', { name: 'Remplacer par une autre' })).toHaveCount(0)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(api.aliases[0]!.alias_email)
  await panel(page).getByRole('button', { name: 'Insérer dans le champ' }).click()
  await expect(page.locator('#email')).toHaveValue(api.aliases[0]!.alias_email)
  await expect(panel(page)).toContainText('Alias inséré')
  await expect(panel(page).getByRole('button', { name: 'Remplacer par une autre' })).toHaveCount(0)
})

test('une adresse sélectionnée le reste quand la liste se met à jour', async ({ api, connect, visit, popup }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  api.delay = 1000
  const view = await popup(page)
  await view.locator('.bande__adresse').click()
  const before = await view.locator('.bande__adresse').elementHandle()
  expect(await view.evaluate(() => getSelection()!.toString())).toBe(first)
  await expect.poll(() => before!.evaluate(node => node.isConnected)).toBe(false)
  expect(await view.evaluate(() => getSelection()!.toString())).toBe(first)
})

test('adresse copiée depuis l’extension : « Remplacer » dans la page la conserve', async ({ api, connect, visit, popup }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  const view = await popup(page)
  await view.locator('.bande__adresse').click()
  await view.keyboard.press('Control+c')
  await view.close()
  await page.bringToFront()
  await page.locator('input[type="password"]').click()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Remplacer par une autre' }).click()
  await expect(panel(page)).toContainText('la première est conservée')
  expect(api.aliases.map(alias => alias.alias_email)).toContain(first)
})

test('passer au champ suivant pendant la création n’empêche pas l’insertion', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  api.delay = 500
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await page.locator('input[type="password"]').focus()
  await expect(page.locator('#email')).toHaveValue(/@alias/, { timeout: 12_000 })
  await expect(panel(page)).toContainText('Alias créé')
  await expect(page.locator('input[type="password"]')).toBeFocused()
})

test('écrire son adresse ou fermer pendant la création : l’alias est annoncé, jamais imposé', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  api.delay = 500
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await page.locator('#email').click()
  await page.keyboard.type('moi@exemple.fr')
  await expect(message(page)).toContainText('Alias créé, mais pas inséré', { timeout: 12_000 })
  await expect(page.locator('#email')).toHaveValue('moi@exemple.fr')
  await page.locator('#email').fill('')
  await expect(message(page)).toHaveCount(0, { timeout: 12_000 })
  api.faults.push({ method: 'POST', path: /^\/alias$/, kind: 'status', status: 503, times: 1 })
  await panel(page).getByRole('button', { name: /^Créer un autre alias/ }).click()
  await panel(page).getByRole('button', { name: 'Fermer' }).click()
  await expect(message(page)).toContainText('Alias non créé', { timeout: 12_000 })
  await expect(page.locator('#email')).toHaveValue('')
})

test('depuis un alias en attente ou une offre pleine, on revient à la liste', async ({ api, connect, visit }) => {
  await connect()
  api.quota = 2
  api.add({ sites: ['boutique.test'], status: 'pending' })
  api.add({ label: 'Banque' })
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: /En attente.*, Insérer$/ }).click()
  await expect(panel(page)).toContainText('attend la confirmation de votre boîte')
  await panel(page).getByRole('button', { name: 'Retour' }).click()
  await panel(page).getByRole('button', { name: /^Créer un autre alias/ }).click()
  await expect(panel(page)).toContainText('Toutes les places de votre offre sont prises')
  await panel(page).getByRole('button', { name: 'Retour' }).click()
  await expect(panel(page).getByRole('button', { name: /^Créer un autre alias/ })).toBeVisible()
})

test('une création en attente se ferme d’un clic', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  api.delay = 1500
  await panel(page).getByRole('button', { name: /^Créer un alias/ }).click()
  await expect(panel(page)).toContainText('Création de l’alias')
  await panel(page).getByRole('button', { name: 'Fermer' }).click()
  await expect(panel(page)).toHaveCount(0)
  await expect(message(page)).toContainText('Alias créé, mais pas inséré', { timeout: 12_000 })
  await expect(page.locator('#email')).toHaveValue('')
})
