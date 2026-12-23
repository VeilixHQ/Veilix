import type { BrowserContext, Page } from '@playwright/test'
import { test, expect, signIn, signInShared, storedKeyIds, SAMPLE_ALIASES, SAMPLE_KEY_ID } from './fixtures'

const IDLE_LIMIT_MS = 15 * 60 * 1000

test('sur un appareil partagé, la clé n’est pas écrite sur le disque du navigateur', async ({ page, context, api }) => {
  void api
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  const shared = page.getByRole('radio', { name: /Appareil partagé ou public/ })
  await shared.click()
  await expect(shared).toBeChecked()
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: null, tab: SAMPLE_KEY_ID })
  await page.close()

  const next = await context.newPage()
  await next.goto('/transparence')
  expect(await storedKeyIds(next)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil partagé, la page Paramètres oublie la clé après 15 minutes d’inactivité', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()

  await page.clock.runFor(IDLE_LIMIT_MS)
  await expect(page.getByRole('heading', { name: 'Session inactive' })).toBeVisible()
  await page.clock.runFor(31 * 1000)

  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.getByText(SAMPLE_KEY_ID)).toHaveCount(0)
  expect(await page.content()).not.toContain(SAMPLE_KEY_ID)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('une déconnexion dans un autre onglet ferme la page Paramètres', async ({ page, context, api }) => {
  void api
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()

  const other = await context.newPage()
  await signInShared(other)
  await other.goto('/settings')
  await other.getByRole('button', { name: 'Mon compte' }).click()
  await other.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await other.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(other).toHaveURL(/\/$/)
  expect(await storedKeyIds(other)).toEqual({ indexedDb: null, tab: null })

  await expect(page.getByRole('heading', { name: 'Vous êtes déconnecté' })).toBeVisible()
  expect(await page.content()).not.toContain(SAMPLE_KEY_ID)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('un onglet partagé rouvert après 15 minutes d’inactivité n’est plus connecté', async ({ page, api }) => {
  void api
  await signInShared(page, { idleFor: IDLE_LIMIT_MS + 60 * 1000 })
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/access\?mode=restore/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil personnel, la connexion survit à la fermeture de l’onglet', async ({ page, context, api }) => {
  void api
  await signIn(page)
  await page.close()
  const next = await context.newPage()
  await next.goto('/settings?onglet=securite')
  await next.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(next.getByText(SAMPLE_KEY_ID)).toBeVisible()
})

for (const path of ['/faq', '/pricing', '/securite', '/en']) {
  test(`sur un appareil partagé, la page ${path} oublie la clé après 15 minutes d’inactivité`, async ({ page, api }) => {
    void api
    await page.clock.install()
    await signInShared(page)
    await page.goto(path)
    expect((await storedKeyIds(page)).tab).toBe(SAMPLE_KEY_ID)

    await page.clock.runFor(IDLE_LIMIT_MS - 60 * 1000)
    expect((await storedKeyIds(page)).tab).toBe(SAMPLE_KEY_ID)

    await page.clock.runFor(2 * 60 * 1000)
    await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  })
}

test('sur un appareil partagé, l’activité sur une page publique repousse l’oubli de la clé', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/faq')
  await page.clock.runFor(IDLE_LIMIT_MS - 60 * 1000)
  await page.mouse.move(200, 200)
  await page.mouse.move(240, 260)
  await page.clock.runFor(2 * 60 * 1000)
  expect((await storedKeyIds(page)).tab).toBe(SAMPLE_KEY_ID)
  await page.clock.runFor(IDLE_LIMIT_MS)
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('un onglet partagé rouvert sur une page publique après 15 minutes oublie la clé', async ({ page, api }) => {
  void api
  await signInShared(page, { idleFor: IDLE_LIMIT_MS + 60 * 1000 })
  await page.goto('/transparence')
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil déjà réglé en partagé, la restauration garde le mode partagé', async ({ page, api }) => {
  void api
  await page.goto('/robots.txt')
  await page.evaluate(() => window.localStorage.setItem('veilix_device', 'shared'))
  await page.goto('/access?mode=restore')
  await expect(page.getByRole('switch', { name: 'Appareil partagé ou public' })).toBeChecked()
  await page.route(url => url.pathname === '/key/verify', route => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ exists: true }),
  }))
  const words = [...Array(11).fill('abandon'), 'about']
  for (const [index, word] of words.entries()) await page.locator(`#restore-word-${index}`).fill(word)
  await page.getByRole('button', { name: 'Restaurer' }).click()
  await expect(page).toHaveURL(/\/dashboard/)
  const stored = await storedKeyIds(page)
  expect(stored.indexedDb).toBeNull()
  expect(stored.tab).toMatch(/^[0-9a-f]{32,}$/)
  const traces = await page.evaluate(keyId => {
    const found: string[] = []
    for (const key of Object.keys(window.localStorage)) if ((window.localStorage.getItem(key) ?? '').includes(keyId)) found.push(`localStorage.${key}`)
    for (const key of Object.keys(window.sessionStorage)) if ((window.sessionStorage.getItem(key) ?? '').includes(keyId)) found.push(`sessionStorage.${key}`)
    if (document.cookie.includes(keyId)) found.push('cookie')
    if (window.location.href.includes(keyId)) found.push('url')
    return found
  }, stored.tab as string)
  expect(traces).toEqual(['sessionStorage.veilix_identity'])
})

test('sur un appareil neuf, l’interrupteur d’appareil partagé reste désactivé', async ({ page, api }) => {
  void api
  await page.goto('/access?mode=restore')
  await expect(page.getByRole('switch', { name: 'Appareil partagé ou public' })).not.toBeChecked()
})

async function tabStorage(page: Page) {
  return page.evaluate(() => Object.fromEntries(Object.keys(window.sessionStorage).map(key => [key, window.sessionStorage.getItem(key) ?? ''])))
}

async function reopenTab(context: BrowserContext, saved: Record<string, string>, closedFor: number) {
  const next = await context.newPage()
  await next.addInitScript(({ entries, shift }) => {
    if (window.sessionStorage.getItem('veilix_restored')) return
    window.sessionStorage.setItem('veilix_restored', '1')
    for (const [key, value] of Object.entries(entries)) {
      window.sessionStorage.setItem(key, key === 'veilix_tab_closed' ? String(Number(value) - shift) : value)
    }
  }, { entries: saved, shift: closedFor })
  return next
}

test('sur un appareil partagé, un onglet fermé puis rouvert n’est plus connecté', async ({ page, context, api }) => {
  void api
  await signInShared(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.goto('/robots.txt')
  const saved = await tabStorage(page)
  expect(JSON.parse(saved.veilix_identity ?? '{}').keyId).toBe(SAMPLE_KEY_ID)
  await page.close()

  const reopened = await reopenTab(context, saved, 30 * 1000)
  await reopened.goto('/dashboard')
  await expect(reopened).toHaveURL(/\/access\?mode=restore/)
  expect(await storedKeyIds(reopened)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil partagé, un rechargement immédiat garde la connexion', async ({ page, api }) => {
  void api
  await signInShared(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.reload()
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('button', { name: 'Afficher ma clé' }).click()
  await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()
  expect((await storedKeyIds(page)).tab).toBe(SAMPLE_KEY_ID)
})

for (const path of ['/settings?onglet=securite', '/dashboard']) {
  test(`sur un appareil partagé, après une veille de deux heures, le premier geste sur ${path} ferme la session`, async ({ page, api }) => {
    void api
    await page.clock.install()
    await signInShared(page)
    await page.goto(path)
    if (path === '/dashboard') await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    else {
      await page.getByRole('button', { name: 'Afficher ma clé' }).click()
      await expect(page.getByText(SAMPLE_KEY_ID)).toBeVisible()
      await page.getByRole('button', { name: 'Fermer' }).click()
    }
    const now = await page.evaluate(() => Date.now())
    await page.clock.setSystemTime(now + 2 * 60 * 60 * 1000)
    await page.mouse.move(200, 200)
    await page.mouse.move(260, 240)

    await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
    expect(await page.content()).not.toContain(SAMPLE_KEY_ID)
    expect(await page.content()).not.toContain('x7k2m9pl4q@alias.veilix.fr')
    expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  })
}

test('sur un appareil partagé, revenir sur un onglet resté en veille ferme la session sans geste', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await expect(page.getByRole('button', { name: 'Afficher ma clé' })).toBeVisible()
  const now = await page.evaluate(() => Date.now())
  await page.clock.setSystemTime(now + 20 * 60 * 1000)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('pendant l’avertissement d’inactivité, bouger la souris ne prolonge pas la session', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/settings?onglet=securite')
  await expect(page.getByRole('button', { name: 'Afficher ma clé' })).toBeVisible()
  await page.clock.runFor(IDLE_LIMIT_MS)
  await expect(page.getByRole('heading', { name: 'Session inactive' })).toBeVisible()
  await page.mouse.move(200, 200)
  await page.mouse.move(260, 240)
  await page.clock.runFor(31 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
})

test('sur un appareil partagé, la recherche du tableau de bord ne reste pas dans l’adresse', async ({ page, api }) => {
  void api
  await signInShared(page)
  await page.goto('/dashboard?q=banque')
  const search = page.getByRole('searchbox', { name: /Filtrer/ })
  await expect(page).toHaveURL(/\/dashboard$/)
  await search.fill('assurance')
  await page.getByRole('group', { name: 'Statut des alias' }).getByRole('button', { name: /Désactivés/ }).click()
  await expect(page).toHaveURL(/\/dashboard\?statut=disabled$/)
})

test('sur un appareil personnel, la recherche n’est pas écrite dans l’adresse et disparaît à la déconnexion', async ({ page, context, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await page.getByRole('searchbox', { name: /Filtrer/ }).fill('banque')
  await expect(page.locator('.alias-row')).toHaveCount(1)
  await expect(page).not.toHaveURL(/q=/)
  const other = await context.newPage()
  await other.goto('/dashboard')
  await other.getByRole('button', { name: 'Mon compte' }).click()
  await other.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await other.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page.getByRole('heading', { name: 'Vous êtes déconnecté' })).toBeVisible()
  await expect(page).not.toHaveURL(/q=/)
})

test('sur un appareil partagé, le tableau de bord expiré ne garde aucun alias dans la page', async ({ page, api }) => {
  void api
  await page.clock.install()
  await signInShared(page)
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.clock.runFor(IDLE_LIMIT_MS + 31 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.locator('.alias-row')).toHaveCount(0)
  const content = await page.content()
  for (const alias of SAMPLE_ALIASES) {
    expect(content).not.toContain(alias.alias_email)
    expect(content).not.toContain(alias.destination_email)
  }
})

for (const where of ['/settings?onglet=securite', '/dashboard']) {
  test(`sur un appareil personnel, une déconnexion dans un autre onglet ferme ${where}`, async ({ page, context, api }) => {
    void api
    await signIn(page)
    await page.goto(where)
    if (where === '/dashboard') await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    else await expect(page.getByRole('button', { name: 'Afficher ma clé' })).toBeVisible()

    const other = await context.newPage()
    await other.goto('/dashboard')
    await other.getByRole('button', { name: 'Mon compte' }).click()
    await other.getByRole('menuitem', { name: 'Se déconnecter' }).click()
    await other.getByRole('button', { name: /me déconnecter/ }).click()
    await expect(other).toHaveURL(/\/$/)
    expect(await storedKeyIds(other)).toEqual({ indexedDb: null, tab: null })

    await expect(page.getByRole('heading', { name: 'Vous êtes déconnecté' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Afficher ma clé' })).toHaveCount(0)
    const content = await page.content()
    expect(content).not.toContain(SAMPLE_KEY_ID)
    expect(content).not.toContain('x7k2m9pl4q@alias.veilix.fr')
  })
}

test('sur un appareil personnel, se déconnecter efface la clé de ce navigateur', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await storedKeyIds(page)).toEqual({ indexedDb: null, tab: null })
  await page.goBack()
  await expect(page).toHaveURL(/\/access\?mode=restore/)
})

test('sur un appareil partagé, le keyId n’est écrit qu’à un seul endroit', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/settings?onglet=securite')
  await page.getByRole('radio', { name: /Appareil partagé ou public/ }).click()
  await expect.poll(() => storedKeyIds(page)).toEqual({ indexedDb: null, tab: SAMPLE_KEY_ID })
  const traces = await page.evaluate(keyId => {
    const found: string[] = []
    for (const key of Object.keys(window.localStorage)) if ((window.localStorage.getItem(key) ?? '').includes(keyId)) found.push(`localStorage.${key}`)
    for (const key of Object.keys(window.sessionStorage)) if ((window.sessionStorage.getItem(key) ?? '').includes(keyId)) found.push(`sessionStorage.${key}`)
    if (document.cookie.includes(keyId)) found.push('cookie')
    if (window.location.href.includes(keyId)) found.push('url')
    return found
  }, SAMPLE_KEY_ID)
  expect(traces).toEqual(['sessionStorage.veilix_identity'])
})
