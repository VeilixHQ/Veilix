import { build } from 'esbuild'
import { FORM, expect, icon, panel, test } from './socle.ts'

test('créer un alias depuis le champ, sans soumettre ni toucher aux autres champs', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    for (const type of ['submit', 'input', 'change']) document.addEventListener(type, event => { seen.push(`${type}:${(event.target as HTMLInputElement).name}`) }, true)
  })
  await icon(page).click()
  await expect(panel(page)).toContainText('Aucun alias pour boutique.test')
  expect(api.count('POST', '/alias')).toBe(0)
  await panel(page).getByRole('button', { name: 'Créer un alias' }).dblclick()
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
  await expect(panel(page)).toContainText('Vos alias pour boutique.test')
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await expect(page.locator('#email')).toBeFocused()
  await panel(page).getByRole('button', { name: `Insérer ${known.alias_email}` }).click()
  await expect(page.locator('#email')).toHaveValue(known.alias_email)
  await expect(panel(page)).toContainText('Alias inséré')
  expect(api.count('POST', '/alias')).toBe(0)
  await panel(page).getByRole('button', { name: 'Retirer du champ' }).click()
  await expect(page.locator('#email')).toHaveValue('')
  await expect(panel(page)).toHaveCount(0)
})

test('un domaine voisin ne reçoit pas l’alias d’un autre site', async ({ api, connect, visit }) => {
  await connect()
  api.add({ sites: ['boutique.test'] })
  const page = await visit('https://fausseboutique.test/')
  await icon(page).click()
  await expect(panel(page)).toContainText('Aucun alias pour fausseboutique.test')
})

test('choisir un autre alias, avec recherche, l’associe au site', async ({ api, connect, visit }) => {
  await connect()
  const bank = api.add({ label: 'Épicerie', sites: ['marche.test'] })
  api.add({ label: 'Journal' })
  api.add({ label: 'Épicerie fermée', status: 'disabled' })
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Choisir un alias existant' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(2)
  await panel(page).getByRole('searchbox').fill('epicerie')
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
  await panel(page).locator('.ligne').click()
  await expect(page.locator('#email')).toHaveValue(bank.alias_email)
  await expect.poll(() => bank.sites).toEqual(['marche.test', 'boutique.test'])
})

test('un alias désactivé est signalé et ne peut pas être inséré', async ({ api, connect, visit }) => {
  await connect()
  api.add({ sites: ['boutique.test'], status: 'disabled' })
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toContainText('Désactivé, ne reçoit plus d’e-mails')
  await expect(panel(page).getByRole('button', { name: /^Insérer/ })).toHaveCount(0)
})

test('changer d’adresse remplace la valeur et ne laisse qu’un alias', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  const first = await page.locator('#email').inputValue()
  await panel(page).getByRole('button', { name: 'Changer d’adresse' }).click()
  await expect(page.locator('#email')).not.toHaveValue(first)
  await expect(page.locator('#email')).toHaveValue(/@alias/)
  await expect.poll(() => api.aliases.length).toBe(1)
})

test('un alias en attente de confirmation n’est pas inséré d’office', async ({ api, connect, visit }) => {
  await connect()
  api.created = 'pending'
  const page = await visit()
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  await expect(panel(page)).toContainText('attend la confirmation de votre boîte')
  await expect(page.locator('#email')).toHaveValue('')
  await panel(page).getByRole('button', { name: 'Insérer dans le champ' }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('hors ligne puis nouvelle tentative : un seul alias', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toContainText('Aucun alias')
  api.faults.push({ method: 'POST', path: /^\/alias$/, kind: 'lost', times: 1 }, { method: 'GET', path: /^\/alias$/, kind: 'offline', times: 0 })
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  await expect(panel(page)).toContainText('Alias créé et inséré')
  expect(api.aliases.length).toBe(1)
})

test('erreur du serveur : message clair et reprise', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  api.faults.push({ method: 'POST', path: /^\/alias$/, kind: 'status', status: 403, detail: 'LIMIT_REACHED_PRO', times: 1 })
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  await expect(panel(page).getByRole('alert')).toContainText('nombre d’alias de votre offre')
  await panel(page).getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('#email')).toHaveValue(/@alias/)
})

test('appareil déconnecté à distance : la connexion est redemandée', async ({ api, connect, visit }) => {
  const hash = await connect()
  const page = await visit()
  await expect(icon(page)).toBeVisible()
  api.hashes.delete(hash)
  await icon(page).click()
  await expect(panel(page)).toContainText('Connexion terminée')
  await expect(panel(page).getByRole('button', { name: 'Connecter l’extension' })).toBeVisible()
})

test('non connecté : le panneau invite à se connecter', async ({ visit }) => {
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toContainText('Votre clé reste sur le site')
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
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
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
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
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
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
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
  await expect(panel(page)).toHaveCSS('border-top-left-radius', '16px')
})

test('clavier : fermer par Échap rend le champ', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await page.locator('#email').focus()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: 'Créer un alias' })).toBeFocused()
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
  await page.locator('#email').click()
  await panel(page).getByRole('button', { name: 'Ne plus proposer sur ce site' }).click()
  await expect(icon(page)).toHaveCount(0)
})

test('l’alias reste dans le champ tant que la page ne change pas', async ({ pages, connect, visit }) => {
  pages.set('/deux', FORM.replace('id="email"', 'id="email" readonly').replace('</form>', '<input type="email" id="second"></form>'))
  await connect()
  const page = await visit('https://www.boutique.test/deux')
  await expect(icon(page)).toHaveCount(1)
  await icon(page).click()
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  await expect(page.locator('#second')).toHaveValue(/@alias/)
  await expect(page.locator('#email')).toHaveValue('')
})

test('un panneau rendu invisible par la page ignore les clics', async ({ api, connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: 'Créer un alias' })).toBeVisible()
  await page.evaluate(() => { document.documentElement.style.opacity = '0.01' })
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  await page.waitForTimeout(300)
  expect(api.count('POST', '/alias')).toBe(0)
  await page.evaluate(() => { document.documentElement.style.opacity = '' })
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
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
  await expect(page.getByText('Alias récent copié')).toBeVisible()
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen.join())
  expect(seen).not.toContain(alias.alias_email)
  await page.locator('#email').focus()
  await page.keyboard.press('Control+V')
  await expect(page.locator('#email')).toHaveValue(alias.alias_email)
})

test('après l’insertion, Continuer ferme le panneau et rend le champ', async ({ connect, visit }) => {
  await connect()
  const page = await visit()
  await icon(page).click()
  await expect(panel(page).getByRole('button', { name: 'Créer un alias' })).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Choisir un alias existant' })).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  const done = panel(page).getByRole('button', { name: 'Continuer' })
  await expect(done).toBeFocused()
  await done.press('Enter')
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
  await expect(panel(page).getByRole('button', { name: `Insérer ${known.alias_email}` })).toBeVisible({ timeout: 1500 })
})

test('le panneau utilise les polices de Veilix même si la page interdit tout chargement', async ({ connect, visit, pages }) => {
  await connect()
  pages.set('/', '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Strict</title><input type="email" id="email">')
  const page = await visit()
  await icon(page).click()
  await expect(panel(page)).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.fonts.check('14px "Veilix Sans"') && Array.from(document.fonts, face => `${face.family}:${face.status}`).join())).toContain('loaded')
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
  await panel(page).getByRole('button', { name: 'Créer un alias' }).click()
  await expect(panel(page).getByRole('alert')).toContainText('Limite quotidienne')
  await panel(page).getByRole('button', { name: 'Choisir un alias existant' }).click()
  await expect(panel(page).locator('.ligne')).toHaveCount(1)
})
