import { test, expect, signIn, settle, horizontalOverflow, SAMPLE_ALIASES } from './fixtures'

test.beforeEach(async ({ page, api }) => {
  void api
  await signIn(page)
})

test('la liste s’affiche après un squelette de chargement', async ({ page, pageErrors }) => {
  await page.goto('/dashboard')
  await expect(page.getByRole('heading', { level: 1, name: 'Mes alias' })).toBeVisible()
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await settle(page)
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
  expect(pageErrors).toEqual([])
})

test('désactiver un alias est immédiat et peut être annulé', async ({ page, api }) => {
  await page.goto('/dashboard')
  const toggle = page.locator('#alias-toggle-1')
  await expect(toggle).toBeChecked()
  await page.locator('label:has(#alias-toggle-1)').click()
  await expect(toggle).not.toBeChecked()
  const note = page.locator('.vx-note')
  await expect(note).toContainText('Alias désactivé')
  expect(api.calls.some(call => call.method === 'PATCH' && call.path === '/alias/1/disable')).toBe(true)
  await note.getByRole('button', { name: 'Annuler' }).click()
  await expect(toggle).toBeChecked()
  await expect.poll(() => api.calls.some(call => call.path === '/alias/1/enable')).toBe(true)
})

test('une panne réseau rétablit l’état précédent', async ({ page, api }) => {
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  api.failures.set('/alias/2/disable', 1)
  await page.route('**/alias/2/disable', route => route.abort())
  await page.locator('label:has(#alias-toggle-2)').click()
  await expect(page.locator('.vx-note--error')).toBeVisible()
  await expect(page.locator('#alias-toggle-2')).toBeChecked()
})

test('filtrer par statut et par texte, avec l’état dans l’adresse', async ({ page }) => {
  await page.goto('/dashboard')
  await page.getByRole('group', { name: 'Statut des alias' }).getByRole('button', { name: /Désactivés/ }).click()
  await expect(page.locator('.alias-row')).toHaveCount(1)
  await expect(page).toHaveURL(/statut=disabled/)
  await page.getByRole('group', { name: 'Statut des alias' }).getByRole('button', { name: /Tous/ }).click()
  await page.getByRole('searchbox', { name: /Filtrer/ }).fill('banque')
  await expect(page.locator('.alias-row')).toHaveCount(1)
  await expect(page.locator('.alias-row__addr')).toHaveText('b3n8w5tr2f@alias.veilix.fr')
  await page.getByRole('searchbox', { name: /Filtrer/ }).fill('introuvable')
  await expect(page.getByRole('heading', { name: 'Aucun alias à afficher' })).toBeVisible()
  await page.getByRole('button', { name: 'Tout afficher' }).click()
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
})

test('un lien vers un alias le met en évidence, puis quitte l’adresse', async ({ page, pageErrors }) => {
  const last = SAMPLE_ALIASES[SAMPLE_ALIASES.length - 1]
  await page.goto(`/dashboard?alias=${last.id}`)
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await expect(page.locator('.alias-row[data-new]')).toHaveCount(1)
  await expect(page.locator('.alias-row[data-new] .alias-row__addr')).toHaveText(last.alias_email)
  await expect(page.locator('.alias-row[data-new]')).toBeInViewport()
  await expect(page).not.toHaveURL(/alias=/)
  expect(pageErrors).toEqual([])
})

test('trier par nombre d’envois bloqués', async ({ page }) => {
  await page.goto('/dashboard')
  await page.getByRole('combobox', { name: 'Trier les alias' }).selectOption('blocked')
  await expect(page.locator('.alias-row__addr').first()).toHaveText('x7k2m9pl4q@alias.veilix.fr')
})

test('les messages non remis sont signalés sur l’alias concerné', async ({ page, api, pageErrors }) => {
  api.aliases = api.aliases.map(alias => alias.id === 2 ? { ...alias, undelivered_count: 2 } : alias)
  await page.goto('/dashboard')
  const ligne = page.locator('.alias-row').filter({ hasText: 'b3n8w5tr2f@alias.veilix.fr' })
  await expect(ligne.locator('.alias-row__undelivered')).toHaveText('2 non remis, souvent à cause d’une pièce jointe d’un format bloqué')
  await expect(page.locator('.alias-row__undelivered')).toHaveCount(1)
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.reload()
  await expect(ligne.locator('.alias-row__undelivered')).toHaveText('2 undelivered, often because of an attachment in a blocked format')
  expect(pageErrors).toEqual([])
})

test('supprimer un alias le retire de la liste', async ({ page, api }) => {
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Plus d’actions pour m6p1s4yz8b@alias.veilix.fr' }).click()
  await page.getByRole('menuitem', { name: /Supprimer/ }).click()
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length - 1)
  expect(api.calls.some(call => call.method === 'DELETE' && call.path === '/alias/3')).toBe(true)
  await expect(page.locator('.vx-note')).toContainText('Alias supprimé')
})

test.describe('clavier', () => {
  test.skip(({ isMobile }) => isMobile, 'raccourcis réservés aux claviers physiques')

  test('la palette retrouve et copie un alias', async ({ page, context, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox n’accorde pas la lecture du presse-papiers aux tests')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto('/dashboard')
    await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    await page.keyboard.press('Control+k')
    const input = page.getByRole('combobox', { name: 'Rechercher un alias ou une action' })
    await expect(input).toBeFocused()
    await input.fill('travail')
    await expect(page.getByRole('listbox', { name: 'Résultats' }).getByRole('option').first()).toContainText('q9d4h2vc7k@alias.veilix.fr')
    await page.keyboard.press('Enter')
    await expect(input).toBeHidden()
    await expect(page.locator('.vx-note')).toContainText('Adresse copiée')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('q9d4h2vc7k@alias.veilix.fr')
  })

  test('la palette se parcourt aux flèches et se ferme avec Échap', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    await page.keyboard.press('Control+k')
    const options = page.getByRole('listbox', { name: 'Résultats' }).getByRole('option')
    await expect(options.first()).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog.cmdk')).toHaveCount(0)
  })

  test('les raccourcis / , N et ? fonctionnent hors des champs', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    await page.keyboard.press('/')
    await expect(page.getByRole('searchbox', { name: /Filtrer/ })).toBeFocused()
    await page.keyboard.type('n')
    await expect(page.getByRole('searchbox', { name: /Filtrer/ })).toHaveValue('n')
    await page.getByRole('searchbox', { name: /Filtrer/ }).fill('')
    await page.locator('h1').click()
    await page.keyboard.press('n')
    await expect(page.getByRole('dialog', { name: 'Nouvel alias' })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Shift+?')
    await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toBeVisible()
  })

  const LAYOUTS = [
    { name: 'QWERTY', code: 'Slash' },
    { name: 'AZERTY Windows', code: 'KeyM' },
    { name: 'AZERTY Mac', code: 'Comma' },
  ]

  for (const layout of LAYOUTS) {
    test(`? ouvre l’aide des raccourcis dès l’arrivée et après un clic dans la liste (${layout.name})`, async ({ page }) => {
      const shortcuts = page.getByRole('dialog', { name: 'Raccourcis clavier' })
      async function pressQuestionMark() {
        await page.keyboard.down('Shift')
        await page.evaluate(code => {
          const target = document.activeElement ?? document.body
          target.dispatchEvent(new KeyboardEvent('keydown', { key: '?', code, shiftKey: true, bubbles: true, cancelable: true }))
        }, layout.code)
        await page.keyboard.up('Shift')
      }
      await page.goto('/dashboard')
      await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
      await pressQuestionMark()
      await expect(shortcuts).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(shortcuts).toHaveCount(0)
      await page.locator('.alias-row', { hasText: 'x7k2m9pl4q' }).locator('.ui-switch').click()
      await expect(page.getByRole('switch', { name: /x7k2m9pl4q/ })).toBeFocused()
      await pressQuestionMark()
      await expect(shortcuts).toBeVisible()
      await page.keyboard.press('Escape')
      await page.locator('.alias-row', { hasText: 'b3n8w5tr2f' }).click({ position: { x: 4, y: 4 } })
      await page.keyboard.press('?')
      await expect(shortcuts).toBeVisible()
    })
  }

  test('les raccourcis restent actifs après avoir basculé un alias, sauf dans un champ de saisie', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
    await page.locator('.alias-row', { hasText: 'x7k2m9pl4q' }).locator('.ui-switch').click()
    await page.keyboard.press('/')
    await expect(page.getByRole('searchbox', { name: /Filtrer/ })).toBeFocused()
    await page.keyboard.type('?')
    await expect(page.getByRole('searchbox', { name: /Filtrer/ })).toHaveValue('?')
    await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toHaveCount(0)
    await page.getByRole('searchbox', { name: /Filtrer/ }).fill('')
    await page.locator('h1').click()
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('combobox', { name: 'Rechercher un alias ou une action' })).toBeFocused()
  })
})

test('la prise en main guide un nouveau compte jusqu’au premier e-mail reçu', async ({ page, api }) => {
  api.aliases = []
  await page.goto('/dashboard')
  const guide = page.getByRole('region', { name: 'Bien démarrer' })
  await expect(guide).toContainText('1 étape sur 3 terminée')
  await guide.getByRole('button', { name: 'Créer mon premier alias' }).click()
  await expect(page.locator('.alias-row')).toHaveCount(1)
  await expect(guide).toContainText('2 étapes sur 3 terminées')
  await expect(guide.getByRole('button', { name: /Copier mon alias/ })).toBeVisible()
  expect(api.calls.filter(call => call.method === 'POST' && call.path === '/alias')).toHaveLength(1)
})

test('l’espace connecté s’affiche entièrement en anglais quand la langue est choisie', async ({ page, pageErrors }) => {
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/dashboard')
  await expect(page.getByRole('heading', { level: 1, name: 'My aliases' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('.skip-link')).toHaveText('Skip to content')
  await expect(page.getByRole('button', { name: 'New alias' })).toBeVisible()
  await page.locator('label:has(#alias-toggle-1)').click()
  await expect(page.locator('.vx-note')).toContainText('Alias disabled')
  await page.goto('/settings?onglet=donnees')
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Data and account' })).toHaveAttribute('aria-selected', 'true')
  const visible = await page.locator('main').innerText()
  expect(visible).not.toMatch(/\b(vos|votre|Paramètres|Mes alias|Télécharger)\b/)
  expect(pageErrors).toEqual([])
})

test('une adresse courte peut être demandée depuis les options de création', async ({ page, api, pageErrors }) => {
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.getByRole('button', { name: 'Créer avec options' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Nouvel alias' })
  const short = dialog.getByRole('switch', { name: 'Adresse courte' })
  await expect(short).not.toBeChecked()
  await expect(dialog.getByText('8\u00a0caractères au lieu de 12')).toBeVisible()
  await dialog.locator('label:has(#alias-short)').click()
  await expect(short).toBeChecked()
  await dialog.getByRole('button', { name: 'Créer l’alias' }).click()
  await expect.poll(() => api.calls.find(call => call.method === 'POST' && call.path === '/alias')?.body).toMatchObject({ short: true })
  expect(pageErrors).toEqual([])
})

test('sans l’option, aucune demande d’adresse courte n’est envoyée', async ({ page, api }) => {
  await page.goto('/dashboard')
  await expect(page.locator('.alias-row')).toHaveCount(SAMPLE_ALIASES.length)
  await page.getByRole('button', { name: 'Créer avec options' }).first().click()
  await page.getByRole('dialog', { name: 'Nouvel alias' }).getByRole('button', { name: 'Créer l’alias' }).click()
  await expect.poll(() => api.calls.some(call => call.method === 'POST' && call.path === '/alias')).toBe(true)
  const body = api.calls.find(call => call.method === 'POST' && call.path === '/alias')?.body as Record<string, unknown>
  expect(body).not.toHaveProperty('short')
})

test('sur mobile, ouvrir le menu du compte ferme le menu de navigation', async ({ page, api, pageErrors }) => {
  void api
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page)
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click()
  await expect(page.locator('.site-nav__sheet')).toBeVisible()
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await expect(page.locator('.site-nav__sheet')).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Se déconnecter' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Se déconnecter' })).toBeInViewport()
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click()
  await expect(page.locator('.site-nav__sheet')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Se déconnecter' })).toHaveCount(0)
  expect(pageErrors).toEqual([])
})
