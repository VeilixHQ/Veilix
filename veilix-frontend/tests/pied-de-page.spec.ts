import { test, expect, SAMPLE_STATUS } from './fixtures'

for (const [langue, chemin] of [['français', '/securite'], ['anglais', '/en/transparency']]) {
  for (const etat of ['operational', 'degraded', 'downtime', 'maintenance']) {
    test(`en ${langue}, le pied de page ne bouge pas quand l’état « ${etat} » arrive`, async ({ page, api, isMobile }) => {
      void api
      let liberer = () => {}
      const attente = new Promise<void>(resoudre => { liberer = resoudre })
      await page.route('**/api/status', async route => {
        await attente
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: { ...SAMPLE_STATUS, state: etat } }) })
      })
      await page.goto(chemin)
      await page.evaluate(() => document.fonts.ready)
      await expect(page.locator('.vx-star__num')).toBeVisible()
      const lien = page.locator('.status-link')
      await lien.scrollIntoViewIfNeeded()
      const mesures = () => page.locator('.site-footer').evaluate(pied => [pied, ...pied.querySelectorAll('.site-footer__base a, .site-footer__base button')].map(el => {
        const boite = el.getBoundingClientRect()
        return [Math.round(boite.left), Math.round(boite.top - pied.getBoundingClientRect().top), Math.round(boite.height)]
      }))
      const largeurs = isMobile ? [320, 390, 430] : [900, 1100, 1280, 1440]
      const avant = []
      for (const width of largeurs) {
        await page.setViewportSize({ width, height: 900 })
        avant.push(await mesures())
      }
      await expect(lien).toHaveAttribute('data-state', 'unknown')
      await lien.scrollIntoViewIfNeeded()
      liberer()
      await expect(lien).toHaveAttribute('data-state', etat)
      for (const [i, width] of largeurs.entries()) {
        await page.setViewportSize({ width, height: 900 })
        expect(await mesures(), `à ${width} px`).toEqual(avant[i])
      }
    })
  }
}
