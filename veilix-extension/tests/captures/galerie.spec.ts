import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { FORM, expect, icon, panel, test } from '../navigateur/socle.ts'

const OUT = process.env.GALERIE ?? join(import.meta.dirname, '../../dist/galerie')

const still = async (page: Page) => {
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(2, 2)
  await page.waitForTimeout(450)
}

for (const theme of ['light', 'dark'] as const) {
  test(`galerie ${theme}`, async ({ api, pages, context, worker, connect, popup, extensionId }) => {
    test.setTimeout(120_000)
    const settings = (value: Record<string, unknown> = {}) => worker.evaluate(all => chrome.storage.local.set({ settings: all }), { lang: 'fr', theme, ...value })
    await settings()
    pages.set('/', FORM)
    const page = await context.newPage()
    await page.setViewportSize({ width: 460, height: 620 })
    const shot = async (view: Page, name: string, fullPage = false) => { await still(view); await view.screenshot({ path: join(OUT, `${theme}-${name}.png`), fullPage }) }
    await page.goto('https://www.boutique.test/')

    let view = await popup(page)
    await expect(view.locator('main')).toBeVisible()
    await shot(view, 'popup-accueil')
    await view.close()
    await page.bringToFront()
    await icon(page).click()
    await shot(page, 'panneau-connexion')
    await page.keyboard.press('Escape')

    await connect()
    view = await popup(page)
    await expect(view.locator('.chiffres')).toBeVisible()
    await shot(view, 'popup-vide')
    await view.close()

    await page.bringToFront()
    await page.reload()
    await expect(icon(page)).toBeVisible()
    await page.locator('#email').click()
    await expect(panel(page).locator('.ligne')).toBeVisible()
    await shot(page, 'proposition')
    await panel(page).locator('.ligne').click()
    await expect(panel(page).locator('.panneau__fait')).toBeVisible()
    await shot(page, 'proposition-inseree')
    await page.reload()
    await worker.evaluate(() => chrome.storage.session.remove('snapshot'))
    api.aliases = []
    await icon(page).click()
    await expect(panel(page).locator('.btn--primary')).toBeVisible()
    await shot(page, 'panneau-nouveau')
    await panel(page).locator('.btn--primary').click()
    await expect(panel(page).locator('.adresse')).toBeVisible()
    await shot(page, 'panneau-insere')

    const labels = ['Banque', 'Journal du matin', 'Billets de train', null, 'Club de lecture du quartier de la gare', 'Impôts', 'Forum photo', 'Assurance']
    labels.forEach((label, index) => api.add({ label, status: index === 1 ? 'disabled' : index === 2 ? 'pending' : 'active', forwarded_count: 4 + index * 7, blocked_count: index, sites: index % 3 === 2 ? [] : [`exemple-${index + 1}.test`] }))
    await worker.evaluate(() => chrome.storage.session.remove('snapshot'))
    await page.goto('about:blank')
    await page.goto('https://www.boutique.test/')
    await icon(page).click()
    await expect(panel(page).locator('.ligne')).toHaveCount(1)
    await shot(page, 'panneau-connu')
    await panel(page).getByRole('button', { name: 'Choisir un alias existant' }).click()
    await expect(panel(page).locator('.ligne').nth(3)).toBeVisible()
    await shot(page, 'panneau-choix')
    await page.keyboard.press('Escape')

    for (const alias of api.aliases.slice(0, 1)) alias.leak_detected_at = '2026-12-02T10:00:00'
    api.domains = [{ id: 7, domain: 'camille-exemple.fr', verified: true }]
    view = await popup(page)
    const tab = (name: string) => view.locator('.onglets').getByRole('button', { name })
    await expect(view.locator('.chiffres')).toBeVisible()
    await shot(view, 'accueil')
    await tab('Alias').click()
    await expect(view.locator('.alias').nth(4)).toBeVisible()
    await shot(view, 'alias')
    await view.getByRole('button', { name: 'Filtrer et trier' }).click()
    await view.locator('[data-actions]').nth(2).click()
    await expect(view.locator('.menu')).toBeVisible()
    await shot(view, 'alias-menu')
    await view.keyboard.press('Escape')
    await view.locator('[data-alias]').nth(1).click()
    await expect(view.locator('.tete--detail')).toBeVisible()
    await shot(view, 'detail')
    await view.getByRole('button', { name: 'Supprimer' }).click()
    await shot(view, 'detail-suppression')
    await tab('Générer').click()
    await shot(view, 'generer')
    await view.locator('.formulaire .btn--primary').click()
    await expect(view.locator('.heros__fait')).toBeVisible()
    await shot(view, 'genere')
    await tab('Protection').click()
    await shot(view, 'protection')
    await tab('Réglages').click()
    await shot(view, 'reglages')
    await view.close()

    const large = await context.newPage()
    await large.setViewportSize({ width: 1280, height: 800 })
    for (const name of ['home', 'aliases', 'generate', 'protection', 'settings']) {
      await large.goto('about:blank')
      await large.goto(`chrome-extension://${extensionId}/options.html#${name}`)
      await expect(large.locator('.carte').first()).toBeVisible()
      await shot(large, `grand-${name}`)
    }
    await large.setViewportSize({ width: 420, height: 800 })
    await shot(large, 'grand-etroit')
    await large.close()
  })
}
