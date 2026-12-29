import { createRequire } from 'node:module'
import type { Page } from '@playwright/test'
import { API_ORIGIN, SAMPLE_KEY_ID, expect, horizontalOverflow, settle, signIn, signInShared, storedKeyIds, test } from './fixtures'

const EMPREINTE = 'a'.repeat(64)
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function installerFausseExtension(page: Page, { connectee = false, reponse = 'confirmed', epinglee, espace = null }: { connectee?: boolean; reponse?: string; epinglee?: boolean; espace?: string | null } = {}) {
  await page.addInitScript(({ empreinte, connectee, reponse, epinglee, espace }) => {
    Object.assign(window, { epinglee })
    const envoyer = (message: object) => window.postMessage({ from: 'veilix-extension', ...message }, window.location.origin)
    window.addEventListener('message', event => {
      const { muette, empreinteNeuve } = window as unknown as { muette?: boolean; empreinteNeuve?: string }
      if (event.data?.from !== 'veilix-site' || muette) return
      if (event.data.type === 'toolbar') {
        const { epinglee } = window as unknown as { epinglee?: boolean }
        return epinglee === undefined ? undefined : envoyer({ type: 'toolbar', pinned: epinglee })
      }
      if (event.data.type === 'connected') return envoyer({ type: reponse })
      if (connectee || !window.location.pathname.endsWith('/connexion')) return envoyer({ type: 'present', connected: connectee, account: espace })
      envoyer({ type: 'offer', tokenHash: empreinteNeuve ?? empreinte, name: 'Chrome sur Windows' })
    })
  }, { empreinte: EMPREINTE, connectee, reponse, epinglee, espace })
}

async function etatDuPaiement(page: Page, etat: string | null) {
  await page.route(`${API_ORIGIN}/billing/status`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: etat, period_end: null, can_manage: etat !== null }) }))
}

const surOrdinateur = () => test.skip(test.info().project.name === 'mobile', 'extension sur ordinateur')

test('après le paiement, la page annonce l’extension et mène à l’espace', async ({ page, api, pageErrors }) => {
  surOrdinateur()
  void api
  await etatDuPaiement(page, 'trialing')
  await signIn(page)
  await page.goto('/paiement/retour?session_id=cs_test_faux')
  await expect(page).toHaveURL('/extension?abonnement=actif')
  await expect(page.getByText('Votre abonnement est en place.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Votre extension Veilix' })).toBeVisible()
  await expect(page.getByText('Bientôt disponible')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ouvrir mon espace' })).toHaveAttribute('href', '/dashboard')
  await page.goBack()
  await expect(page).not.toHaveURL(/paiement\/retour/)
  expect(pageErrors).toEqual([])
})

for (const [cas, connecte, etat] of [['sans compte', false, 'active'], ['sans abonnement', true, null], ['après une résiliation', true, 'canceled']] as const) {
  test(`une adresse recopiée n’annonce aucun abonnement (${cas})`, async ({ page, api, pageErrors }) => {
    void api
    await etatDuPaiement(page, etat)
    if (connecte) await signIn(page)
    await page.goto('/extension?abonnement=actif')
    await settle(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Votre extension Veilix' })).toBeVisible()
    await expect(page.getByText('Votre abonnement est en place.')).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })
}

test('sans paiement, la page ne parle pas d’abonnement', async ({ page, api }) => {
  void api
  await page.goto('/extension')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText('Votre abonnement est en place.')).toHaveCount(0)
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/)
  await expect(page.getByText('3 appareils avec le Pro, 10 avec le Pack de lancement')).toBeVisible()
})

for (const [navigateur, agent] of [
  ['mobile', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Mobile/15E148 Safari/604.1'],
  ['Firefox', 'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0'],
  ['Chrome', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'],
]) {
  test(`avant l’accord des magasins, ${navigateur} affiche « Bientôt disponible » sans rien à installer`, async ({ page, api, pageErrors }) => {
    void api
    await page.addInitScript(agent => Object.defineProperty(navigator, 'userAgent', { value: agent }), agent)
    await page.goto('/extension?abonnement=actif')
    await expect(page.getByText('Bientôt disponible')).toBeVisible()
    await expect(page.getByText('L’extension arrive bientôt sur ordinateur.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Ouvrir mon espace' })).toBeVisible()
    await expect(page.getByText(/chrome:\/\/extensions|mode développeur|Télécharger|Ajouter à/)).toHaveCount(0)
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    expect(pageErrors).toEqual([])
  })
}

test('l’ancienne archive à installer à la main n’est plus servie', async ({ page }) => {
  expect((await page.request.get('/extension/veilix-chrome.zip')).status()).toBe(404)
})

test('les offres ne mentionnent l’extension qu’une fois acceptée par un magasin', async ({ page, api }) => {
  void api
  const charger = createRequire(__filename)
  const mentions = (liens: { chrome?: string; firefox?: string }) => {
    process.env.NEXT_PUBLIC_EXTENSION_CHROME_URL = liens.chrome ?? ''
    process.env.NEXT_PUBLIC_EXTENSION_FIREFOX_URL = liens.firefox ?? ''
    for (const chemin of ['../lib/offres', '../components/extension/navigateur']) delete charger.cache[charger.resolve(chemin)]
    const { PLANS } = charger('../lib/offres') as typeof import('../lib/offres')
    return Object.values(PLANS).flat().map(plan => plan.features.filter(texte => /extension/i.test(texte)))
  }
  const chrome = 'https://chromewebstore.google.com/detail/veilix/abc'
  const firefox = 'https://addons.mozilla.org/firefox/addon/veilix/'
  const partout = [
    ['Extension navigateur sur 3 appareils'],
    ['Extension navigateur sur 10 appareils'],
    ['Browser extension on 3 devices'],
    ['Browser extension on 10 devices'],
  ]
  expect(mentions({})).toEqual([[], [], [], []])
  expect(mentions({ firefox })).toEqual([
    ['Extension Firefox sur 3 appareils'],
    ['Extension Firefox sur 10 appareils'],
    ['Firefox extension on 3 devices'],
    ['Firefox extension on 10 devices'],
  ])
  expect(mentions({ chrome })).toEqual(partout)
  expect(mentions({ chrome, firefox })).toEqual(partout)
  delete process.env.NEXT_PUBLIC_EXTENSION_CHROME_URL
  delete process.env.NEXT_PUBLIC_EXTENSION_FIREFOX_URL
  await page.goto('/pricing')
  await expect(page.locator('.plan')).toHaveCount(2)
  await expect(page.locator('.plan').getByText(/extension/i)).toHaveCount(0)
})

test('extension déjà installée ou connectée : la page s’adapte', async ({ page, api }) => {
  void api
  await installerFausseExtension(page)
  await page.goto('/extension')
  await expect(page.getByRole('link', { name: 'Connecter l’extension' })).toHaveAttribute('href', '/extension/connexion')
})

test('extension connectée : rien à installer', async ({ page, api }) => {
  void api
  await installerFausseExtension(page, { connectee: true })
  await page.goto('/extension')
  await expect(page.getByText('L’extension est installée et connectée.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Télécharger l’extension' })).toHaveCount(0)
})

test('connexion : rien n’est envoyé avant la confirmation, puis un seul appareil', async ({ page, api, pageErrors }) => {
  await installerFausseExtension(page)
  await signIn(page)
  await page.goto('/extension/connexion')
  await expect(page.getByText('Chrome sur Windows')).toBeVisible()
  const envois = () => api.calls.filter(call => call.path === '/extension/devices' && call.method === 'POST')
  expect(envois()).toEqual([])
  await page.getByRole('button', { name: 'Connecter l’extension' }).dblclick()
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  expect(envois().map(call => call.body)).toEqual([{ token_hash: EMPREINTE, name: 'Chrome sur Windows' }])
  expect(page.url()).toMatch(/\/extension\/connexion$/)
  expect(pageErrors).toEqual([])
})

test('une fois connectée, la page guide pour épingler l’extension et le confirme seule', async ({ page, api, pageErrors }) => {
  void api
  await installerFausseExtension(page, { epinglee: false })
  await signIn(page)
  await page.goto('/extension/connexion')
  await expect(page.getByRole('button', { name: 'Connecter l’extension' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Épinglez Veilix' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByRole('heading', { name: 'Épinglez Veilix' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'cliquez sur l’épingle' })).toBeVisible()
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  await page.evaluate(() => Object.assign(window, { epinglee: true }))
  await expect(page.getByText('Veilix est dans votre barre d’outils.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Épinglez Veilix' })).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('épingler : rien si c’est déjà fait, geste propre à chaque navigateur', async ({ page, api }) => {
  void api
  await installerFausseExtension(page, { connectee: true, epinglee: true })
  await page.goto('/extension')
  await expect(page.getByText('L’extension est installée et connectée.')).toBeVisible()
  await page.waitForTimeout(1800)
  await expect(page.getByRole('heading', { name: 'Épinglez Veilix' })).toHaveCount(0)
  await expect(page.getByText('Veilix est dans votre barre d’outils.')).toHaveCount(0)
  await installerFausseExtension(page, { connectee: true, epinglee: false })
  for (const [agent, geste] of [['Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0', 'choisissez de l’afficher'], ['Gecko/20100101 Firefox/145.0', 'roue dentée']]) {
    await page.addInitScript(valeur => Object.defineProperty(navigator, 'userAgent', { value: valeur, configurable: true }), `Mozilla/5.0 (X11; Linux x86_64) ${agent}`)
    await page.reload()
    await expect(page.getByRole('listitem').filter({ hasText: geste })).toBeVisible()
  }
})

test('connexion sans extension, puis sans accès au compte', async ({ page, api }) => {
  void api
  await page.goto('/extension/connexion')
  await expect(page.getByText('L’extension n’a pas été trouvée')).toBeVisible({ timeout: 8000 })
  await expect(page.getByRole('link', { name: 'Installer l’extension' })).toHaveAttribute('href', '/extension')
  await installerFausseExtension(page)
  await page.reload()
  await expect(page.getByText('Ouvrez d’abord votre espace Veilix.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Restaurer mon accès (nouvel onglet)' })).toHaveAttribute('href', '/access?mode=restore')
})

test('déjà reliée au même espace : la page le confirme', async ({ page, api }) => {
  void api
  await installerFausseExtension(page, { connectee: true, espace: '2026-11-01' })
  await signIn(page)
  await page.goto('/extension/connexion')
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  await expect(page.getByText('Dans un formulaire, cliquez dans le champ e-mail')).toBeVisible()
})

for (const chemin of ['/extension', '/extension/connexion']) {
  test(`reliée à un autre espace : ${chemin} prévient et dit quoi faire`, async ({ page, api, pageErrors }) => {
    void api
    await installerFausseExtension(page, { connectee: true, espace: '2026-10-02T08:00:00.123456' })
    await signIn(page)
    await page.goto(chemin)
    await expect(page.getByText('L’extension est reliée à un autre espace.')).toBeVisible()
    await expect(page.getByText('Déconnecter cet appareil')).toBeVisible()
    await expect(page.getByText(/L’extension est (installée et )?connectée\./)).toHaveCount(0)
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    expect(pageErrors).toEqual([])
  })
}

test('espace impossible à comparer : la page n’affirme rien et dit où regarder', async ({ page, api }) => {
  void api
  await installerFausseExtension(page, { connectee: true, espace: '2026-11-01' })
  await page.goto('/extension/connexion')
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  await expect(page.getByText('Pour savoir à quel espace, ouvrez ses réglages')).toBeVisible()
})

test('demande annulée dans l’extension : la page connecte avec la nouvelle empreinte, jamais l’ancienne', async ({ page, api }) => {
  await installerFausseExtension(page)
  await signIn(page)
  await page.goto('/extension/connexion')
  await expect(page.getByText('Chrome sur Windows')).toBeVisible()
  await page.evaluate(() => Object.assign(window, { empreinteNeuve: 'b'.repeat(64) }))
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  expect(api.calls.filter(appel => appel.method === 'POST' && appel.path === '/extension/devices').map(appel => (appel.body as { token_hash: string }).token_hash)).toEqual(['b'.repeat(64)])
})

test('extension retirée entre-temps : aucun appareil n’est enregistré', async ({ page, api }) => {
  await installerFausseExtension(page)
  await signIn(page)
  await page.goto('/extension/connexion')
  await expect(page.getByText('Chrome sur Windows')).toBeVisible()
  await page.evaluate(() => Object.assign(window, { muette: true }))
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('La connexion n’a pas abouti.')).toBeVisible({ timeout: 8000 })
  expect(api.devices).toEqual([])
})

test('appareil partagé : la page prévient, et se déconnecter libère aussi l’extension', async ({ page, api }) => {
  await installerFausseExtension(page)
  await signInShared(page)
  await page.goto('/extension/connexion')
  await expect(page.getByText('Cet appareil est partagé.')).toBeVisible()
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  await expect(page.getByText('Cet appareil est partagé.')).toBeVisible()
  expect(api.devices).toHaveLength(1)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect.poll(() => api.devices).toEqual([])
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(SAMPLE_KEY_ID)
})

for (const chemin of ['/dashboard', '/faq']) {
  test(`appareil partagé : quinze minutes sans activité sur ${chemin} libèrent aussi l’extension`, async ({ page, api }) => {
    await installerFausseExtension(page)
    await page.clock.install()
    await signInShared(page)
    await page.goto('/extension/connexion')
    await page.clock.runFor(1000)
    await page.getByRole('button', { name: 'Connecter l’extension' }).click()
    await expect.poll(() => api.devices.length).toBe(1)
    await expect(page.getByText('L’extension est connectée.')).toBeVisible()
    await page.goto(chemin)
    await page.clock.runFor(16 * 60 * 1000)
    await expect.poll(() => api.devices).toEqual([])
    expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  })
}

for (const [cas, pannes, essais] of [['une panne passagère est rattrapée', 2, 3], ['une panne durable n’est pas retentée sans fin', 9, 3]] as const) {
  test(`appareil partagé : ${cas} en libérant l’extension`, async ({ page, api }) => {
    await installerFausseExtension(page)
    await page.clock.install()
    await signInShared(page)
    await page.goto('/extension/connexion')
    await page.clock.runFor(1000)
    await page.getByRole('button', { name: 'Connecter l’extension' }).click()
    await expect.poll(() => api.devices.length).toBe(1)
    const chemin = `/extension/devices/${api.devices[0]!.id}`
    const demandes = () => api.calls.filter(call => call.method === 'DELETE' && call.path === chemin).length
    api.failures.set(chemin, pannes)
    await page.goto('/faq')
    await page.clock.runFor(16 * 60 * 1000)
    await expect.poll(async () => {
      await page.clock.runFor(10_000)
      return demandes()
    }).toBe(essais)
    await page.clock.runFor(60_000)
    expect(demandes()).toBe(essais)
    expect(api.devices).toHaveLength(pannes < essais ? 0 : 1)
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(SAMPLE_KEY_ID)
  })
}

test('appareil personnel : se déconnecter du site laisse l’extension connectée, sans avertissement', async ({ page, api }) => {
  await installerFausseExtension(page)
  await signIn(page)
  await page.goto('/extension/connexion')
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  await expect(page.getByText('Cet appareil est partagé.')).toHaveCount(0)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(api.devices).toHaveLength(1)
})

test('appareil redevenu personnel : se déconnecter d’un onglet resté ouvert ne libère pas l’extension', async ({ page, api }) => {
  await installerFausseExtension(page)
  await signIn(page)
  await page.goto('/extension/connexion')
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  await page.goto('/dashboard')
  await page.evaluate(keyId => {
    window.localStorage.setItem('veilix_extension', '90')
    window.sessionStorage.setItem('veilix_identity', JSON.stringify({ keyId, createdAt: Date.now(), savedAt: Date.now() }))
  }, SAMPLE_KEY_ID)
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  expect(api.calls.filter(call => call.method === 'DELETE' && call.path.startsWith('/extension/'))).toEqual([])
  expect(api.devices).toHaveLength(1)
})

test('limite d’appareils : en déconnecter un permet de connecter celui-ci', async ({ page, api }) => {
  api.devices = [1, 2, 3].map(id => ({ id, name: `Appareil ${id}`, created_at: '2026-12-20T09:00:00Z', last_used_on: '2026-12-22' }))
  await page.route(`${API_ORIGIN}/extension/devices`, route => {
    if (route.request().method() !== 'POST' || api.devices.length < 3) return route.fallback()
    return route.fulfill({ status: 403, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'DEVICE_LIMIT' }) })
  })
  await installerFausseExtension(page)
  await signIn(page)
  await page.goto('/extension/connexion')
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('Vous avez atteint la limite d’appareils de votre offre.')).toBeVisible()
  await expect(page.getByText('3 appareils sur 3')).toBeVisible()
  await page.getByRole('button', { name: 'Déconnecter Appareil 2' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Déconnecter' }).click()
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('L’extension est connectée.')).toBeVisible()
  expect(api.devices.map(device => device.name)).toEqual(['Appareil 1', 'Appareil 3', 'Chrome sur Windows'])
})

test('abonnement absent, serveur en panne ou refus de l’extension', async ({ page, api }) => {
  await installerFausseExtension(page, { reponse: 'failed' })
  await signIn(page)
  let statut = 402
  await page.route(`${API_ORIGIN}/extension/devices`, route => route.request().method() === 'POST' && statut ? route.fulfill({ status: statut, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'PAYMENT_REQUIRED' }) }) : route.fallback())
  await page.goto('/extension/connexion')
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('Un abonnement actif est nécessaire')).toBeVisible()
  statut = 503
  await page.reload()
  await page.getByRole('button', { name: 'Connecter l’extension' }).click()
  await expect(page.getByText('La connexion n’a pas abouti.')).toBeVisible()
  statut = 0
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await expect.poll(() => api.devices.length).toBe(1)
  await expect(page.getByText('La connexion n’a pas abouti.')).toBeVisible()
  await expect(page.getByText('L’extension est connectée.')).toHaveCount(0)
})

test('un message d’une autre fenêtre ou mal formé est ignoré', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/extension/connexion')
  await page.evaluate(() => {
    window.postMessage({ from: 'veilix-extension', type: 'offer', tokenHash: 'court', name: 'Faux' }, window.location.origin)
    window.dispatchEvent(new MessageEvent('message', { data: { from: 'veilix-extension', type: 'confirmed' }, origin: 'https://pirate.test' }))
  })
  await expect(page.getByText('L’extension n’a pas été trouvée')).toBeVisible({ timeout: 8000 })
  await expect(page.getByText('Faux')).toHaveCount(0)
})

test('paramètres : liste des appareils et appareils en pause', async ({ page, api }) => {
  api.devices = [1, 2, 3, 4].map(id => ({ id, name: `Appareil ${id}`, created_at: '2026-12-20T09:00:00Z', last_used_on: id === 1 ? '2026-12-22' : null }))
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  const panneau = page.getByRole('region', { name: 'Extension navigateur' })
  await expect(panneau.getByText('4 appareils sur 3')).toBeVisible()
  await expect(panneau.getByRole('link', { name: 'Découvrir l’extension' })).toHaveAttribute('href', '/extension')
  await expect(panneau.getByText('En pause')).toHaveCount(1)
  await expect(panneau.getByText('dernier usage le 22/12/2026')).toBeVisible()
  await panneau.getByRole('button', { name: 'Déconnecter Appareil 1' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Déconnecter' }).click()
  await expect(panneau.getByText('3 appareils sur 3')).toBeVisible()
  await expect(panneau.getByText('En pause')).toHaveCount(0)
})

test('tableau de bord : les sites associés s’affichent et se cherchent', async ({ page, api }) => {
  api.aliases = api.aliases.map(alias => alias.id === 2 ? { ...alias, sites: ['banque-exemple.fr'] } : alias)
  await signIn(page)
  await page.goto('/dashboard')
  await expect(page.getByText('Utilisé sur banque-exemple.fr')).toBeVisible()
})

test('la page Transparence liste les données de l’extension', async ({ page, api }) => {
  void api
  for (const [chemin, appareils, sites] of [['/transparence', 'Appareils de l’extension', 'Sites associés à un alias'], ['/en/transparency', 'Extension devices', 'Sites linked to an alias']]) {
    await page.goto(chemin)
    await expect(page.locator('tr', { hasText: appareils })).toContainText('SHA-256')
    await expect(page.locator('tr', { hasText: sites })).toContainText('AES-256-GCM')
  }
})
