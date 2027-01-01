import type { Page } from '@playwright/test'
import { test, expect, settle, signIn, API_ORIGIN } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const FIN_ESSAI = Date.UTC(2027, 0, 4, 12) / 1000

const FAUX_STRIPE = `
window.Stripe = function (cle, options) {
  window.__stripe = { cle: cle, options: options, essais: (window.__stripe ? window.__stripe.essais : 0) + 1 }
  return {
    _registerWrapper: function () {},
    initCheckoutElementsSdk: function (reglages) {
      window.__caisse = Object.assign({}, reglages, { clientSecret: null })
      var session = null
      var ouverte = Promise.resolve(reglages.clientSecret).then(function (secret) {
        window.__caisse.clientSecret = secret
        var demande = /_(pro|pack)_(monthly|yearly)_/.exec(secret) || []
        var mensuel = demande[2] === 'monthly'
        var prix = demande[1] === 'pack' ? 4900 : mensuel ? 450 : 3600
        var sansEssai = window.__sansEssai || demande[1] === 'pack'
        var essai = sansEssai ? null : { trialEnd: ${FIN_ESSAI}, trialPeriodDays: window.__joursOfferts || 14 }
        session = {
          id: 'cs_test_faux',
          status: { type: 'open' },
          currency: 'eur',
          recurring: { interval: mensuel ? 'month' : 'year', intervalCount: 1, trial: essai, dueNext: { total: { minorUnitsAmount: prix } } },
          total: { total: { minorUnitsAmount: sansEssai ? prix : 0, amount: '' } },
        }
      })
      var changements = []
      window.__expirer = function () {
        session = Object.assign({}, session, { status: { type: 'expired' } })
        changements.forEach(function (rappel) { rappel(session) })
      }
      function element(type, opts) {
        var ecouteurs = {}
        var noeuds = []
        var emettre = function (nom, valeur) { (ecouteurs[nom] || []).forEach(function (rappel) { rappel(valeur) }) }
        return {
          on: function (nom, rappel) { (ecouteurs[nom] = ecouteurs[nom] || []).push(rappel) },
          mount: function (noeud) {
            if (type === 'carte') {
              var champ = document.createElement('p')
              champ.setAttribute('data-faux-stripe', '')
              champ.textContent = 'Carte de test'
              noeud.appendChild(champ)
              noeuds.push(champ)
              if (!window.__carteLente) ouverte.then(function () { setTimeout(function () { emettre('ready', { elementType: 'payment' }) }, 0) })
              return
            }
            var moyens = window.__express || []
            var rangee = document.createElement('div')
            rangee.style.cssText = 'display:grid;gap:8px;grid-auto-rows:48px;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))'
            noeud.appendChild(rangee)
            noeuds.push(rangee)
            moyens.forEach(function (moyen) {
              var bouton = document.createElement('button')
              bouton.type = 'button'
              bouton.textContent = moyen
              bouton.setAttribute('data-faux-express', moyen)
              bouton.addEventListener('click', function () {
                if (window.__expressAnnule) return emettre('cancel', { elementType: 'expressCheckout' })
                emettre('confirm', { elementType: 'expressCheckout', expressPaymentType: moyen, paymentFailed: function (motif) { window.__expressRefuse = motif } })
              })
              rangee.appendChild(bouton)
            })
            var disponibles = moyens.length ? { applePay: moyens.indexOf('apple_pay') >= 0, googlePay: moyens.indexOf('google_pay') >= 0, paypal: false, link: false, amazonPay: false, klarna: false } : undefined
            if (!window.__expressMuet) ouverte.then(function () { setTimeout(function () { emettre('ready', { elementType: 'expressCheckout', availablePaymentMethods: disponibles }) }, 0) })
          },
          destroy: function () { noeuds.forEach(function (cible) { cible.remove() }) },
          unmount: function () {},
        }
      }
      return {
        on: function (nom, rappel) { if (nom === 'change') changements.push(rappel) },
        createPaymentElement: function (opts) {
          window.__elementCarte = opts
          return element('carte', opts)
        },
        createExpressCheckoutElement: function (opts) {
          window.__elementExpress = opts
          return element('express', opts)
        },
        loadActions: function () {
          return ouverte.then(function () { return {
            type: 'success',
            actions: {
              getSession: function () { return session },
              confirm: function (args) {
                window.__confirmations = (window.__confirmations || []).concat([args])
                if (window.__issue === 'attente') return new Promise(function () {})
                if (window.__issue === 'succes' || args.expressCheckoutConfirmEvent) return Promise.resolve({ type: 'success', session: session })
                return Promise.resolve({ type: 'error', error: { message: 'Votre carte a été refusée.', code: 'paymentFailed', paymentFailed: { declineCode: 'generic_decline' } } })
              },
            },
          } })
        },
      }
    },
  }
}
window.Stripe.version = 'endive'
`

type Fenetre = {
  __stripe: { cle: string; options: { locale: string } }
  __caisse: { clientSecret: string; adaptivePricing: unknown; elementsOptions: { appearance: { variables: Record<string, string>; rules: Record<string, Record<string, string>> } } }
  __elementCarte: { wallets: unknown; layout: unknown }
  __elementExpress: { paymentMethods: Record<string, string>; paymentMethodOrder: string[]; buttonHeight: number; buttonType: Record<string, string>; layout: unknown }
  __confirmations?: { email?: string; expressCheckoutConfirmEvent?: unknown }[]
  __expirer: () => void
}

function texte(chaine: string) {
  const echappee = chaine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s\\u202f]')
  return new RegExp(`^${echappee}$`)
}

async function servirStripe(page: Page, reglages: { express?: string[]; sansEssai?: boolean; issue?: 'succes' | 'attente'; expressAnnule?: boolean; carteLente?: boolean; expressMuet?: boolean } = {}) {
  await page.addInitScript(valeurs => {
    const fenetre = window as unknown as Record<string, unknown>
    fenetre.__express = valeurs.express ?? []
    fenetre.__sansEssai = valeurs.sansEssai ?? false
    fenetre.__issue = valeurs.issue ?? null
    fenetre.__expressAnnule = valeurs.expressAnnule ?? false
    fenetre.__carteLente = valeurs.carteLente ?? false
    fenetre.__expressMuet = valeurs.expressMuet ?? false
  }, reglages)
  await page.route('https://js.stripe.com/**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: FAUX_STRIPE }))
}

async function bloquerStripe(page: Page) {
  await page.route('https://js.stripe.com/**', route => route.abort())
}

function appelsCaisse(calls: { path: string; body: unknown }[]) {
  return calls.filter(call => call.path === '/billing/checkout').map(call => call.body)
}

function confirmations(page: Page) {
  return page.evaluate(() => (window as unknown as Fenetre).__confirmations ?? [])
}

async function pret(page: Page) {
  await expect(page.locator('[data-faux-stripe]')).toBeVisible()
  await expect(page.locator('.pay-fields')).not.toHaveAttribute('data-loading', /.*/)
}

function bouton(page: Page) {
  return page.locator('button[type="submit"]')
}

test('non connecté, retour à l’inscription de la même offre', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await page.goto('/paiement?offre=pack')
  await expect(page).toHaveURL(/\/access\?mode=new&plan=pack$/)
})

test('Pro mensuel : prix Stripe, essai, échéance, TVA et libellé du bouton', async ({ page, api, pageErrors }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-mensuel')
  await pret(page)
  await expect(page.getByRole('heading', { level: 1, name: 'S’abonner à Veilix' })).toBeVisible()
  const recap = page.locator('.pay-recap')
  await expect(recap.getByText('Pro, mensuelle')).toBeVisible()
  await expect(recap.locator('.pay-line').first().locator('dd')).toHaveText(texte('4,50 € par mois'))
  await expect(recap.locator('.pay-line--total dd')).toHaveText(texte('0 €'))
  await expect(recap.getByText('Non applicable, art. 293 B du CGI')).toBeVisible()
  await expect(recap.getByText('14 jours d’essai gratuit')).toBeVisible()
  await expect(recap.locator('.pay-schedule__text')).toHaveText(texte('Premier prélèvement de 4,50 € le 4 janvier 2027, puis chaque mois.'))
  await expect(bouton(page)).toHaveText('S’abonner et payer')
  const detail = page.locator('.pay-legal__price')
  await expect(detail).toHaveText(texte('0 € aujourd’hui, puis 4,50 € par mois à partir du 4 janvier 2027.'))
  await expect(bouton(page)).toHaveAccessibleDescription(texte('0 € aujourd’hui, puis 4,50 € par mois à partir du 4 janvier 2027.'))
  const [hautBouton, hautDetail] = await Promise.all([bouton(page), detail].map(async cible => (await cible.boundingBox())?.y ?? 0))
  expect(hautDetail).toBeGreaterThan(hautBouton)
  await expect(bouton(page)).toBeEnabled()
  await expect(page.getByText('Abonnement renouvelé automatiquement chaque mois, sans engagement.', { exact: false })).toBeVisible()
  await expect(page.locator('.pay-legal').getByRole('link', { name: /conditions générales/ })).toHaveAttribute('target', '_blank')
  const questions = page.locator('.pay-questions')
  await expect(questions.getByRole('button')).toHaveText(['Suis-je débité aujourd’hui\u00a0?', 'Comment arrêter\u00a0?', 'Que garde Veilix de mon paiement\u00a0?'])
  await questions.getByRole('button').first().click()
  await expect(questions.getByText('Si vous résiliez avant, rien n’est prélevé.')).toBeVisible()
  expect(appelsCaisse(api.calls).at(-1)).toEqual({ plan: 'pro', interval: 'monthly', lang: 'fr' })
  expect(pageErrors).toEqual([])
})

test('changer de rythme recrée la session et affiche l’économie réelle', async ({ page, api }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-mensuel')
  await pret(page)
  await expect(page.locator('.pay-option', { hasText: 'Annuelle' })).toContainText(/18[\s\u202f]€ de moins par an/)
  await page.getByRole('radio', { name: /Annuelle/ }).check()
  await expect(page).toHaveURL(/\/paiement\?offre=pro-annuel$/)
  await expect.poll(() => appelsCaisse(api.calls).at(-1)).toEqual({ plan: 'pro', interval: 'yearly', lang: 'fr' })
  await pret(page)
  await expect(page.locator('.pay-recap .pay-line').first().locator('dd')).toContainText(/36[\s\u202f]€ par an/)
  await expect(page.locator('.pay-line__saving')).toHaveText(/18[\s\u202f]€ de moins par an/)
  await expect(bouton(page)).toHaveText('S’abonner et payer')
  await expect(page.locator('.pay-legal__price')).toHaveText(texte('0 € aujourd’hui, puis 36 € par an à partir du 4 janvier 2027.'))
  await expect(page.locator('[data-faux-stripe]')).toHaveCount(1)
})

test('le Pack : prix annuel seul et places restantes calculées par le serveur', async ({ page, api }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await expect(page.locator('.pay-option', { hasText: 'Pack de lancement' })).toContainText('63 places restantes sur 100')
  await expect(page.getByText('Facturation annuelle uniquement')).toBeVisible()
  await expect(page.getByRole('radio', { name: /Mensuelle/ })).toHaveCount(0)
  await expect(bouton(page)).toHaveText('S’abonner et payer')
  await expect(page.locator('.pay-legal__price')).toHaveText(/^49[\s\u202f]€ aujourd’hui, puis 49[\s\u202f]€ par an à partir du .+\.$/)
  expect(appelsCaisse(api.calls).at(-1)).toEqual({ plan: 'pack', interval: 'yearly', lang: 'fr' })
})

test('les avantages : cinq visibles, puis tous, sans domaine personnalisé tant qu’il est fermé', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  const recap = page.locator('.pay-recap')
  const liste = recap.locator('.pay-benefits__list li')
  await expect(liste).toHaveCount(5)
  const plus = recap.getByRole('button', { name: /^Voir les \d+ avantages$/ })
  await expect(plus).toHaveAttribute('aria-expanded', 'false')
  await plus.click()
  await expect(recap.getByRole('button', { name: 'Afficher moins' })).toHaveAttribute('aria-expanded', 'true')
  expect(await liste.count()).toBeGreaterThan(5)
  await expect(recap.getByText(/domaine/i)).toHaveCount(0)
})

test('Stripe reçoit la clé publique, l’apparence Veilix et les boutons express voulus', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  const reglages = await page.evaluate(() => {
    const fenetre = window as unknown as Fenetre
    return {
      cle: fenetre.__stripe.cle,
      locale: fenetre.__stripe.options.locale,
      secret: fenetre.__caisse.clientSecret,
      adaptatif: fenetre.__caisse.adaptivePricing,
      variables: fenetre.__caisse.elementsOptions.appearance.variables,
      champ: fenetre.__caisse.elementsOptions.appearance.rules['.Input'],
      portefeuilles: fenetre.__elementCarte.wallets,
      express: fenetre.__elementExpress,
    }
  })
  expect(reglages.cle).toBe('pk_test_veilix')
  expect(reglages.locale).toBe('fr')
  expect(reglages.secret).toMatch(/^cs_test_\d+_pack_yearly_secret_veilix$/)
  expect(reglages.adaptatif).toEqual({ allowed: false })
  expect(reglages.portefeuilles).toEqual({ applePay: 'never', googlePay: 'never', link: 'never' })
  expect(reglages.champ.padding).toBe('14px')
  expect(reglages.express.buttonHeight).toBe(48)
  expect(reglages.express.paymentMethodOrder).toEqual(['apple_pay', 'google_pay'])
  expect(reglages.express.paymentMethods).toEqual({ applePay: 'always', googlePay: 'always', paypal: 'never', link: 'never', amazonPay: 'never', klarna: 'never' })
  expect(reglages.express.buttonType).toEqual({ applePay: 'plain', googlePay: 'plain' })
  expect(reglages.express.layout).toEqual({ maxColumns: 2, maxRows: 0, overflow: 'never' })
  expect(reglages.variables.colorText).toMatch(/^#0b1630$/i)
  expect(reglages.variables.colorDanger).toMatch(/^#b8232a$/i)
  expect(reglages.variables.fontFamily).not.toMatch(/var\(/)
})

test('sans bouton express disponible, ni section express ni séparateur', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  await expect(page.locator('.pay-express')).toBeHidden()
  await expect(page.getByText('ou par carte')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Carte bancaire' })).toBeVisible()
  const espace = await page.locator('.pay-fields').evaluate(noeud => {
    const carte = noeud.querySelector('.pay-card')
    return carte ? carte.getBoundingClientRect().top - noeud.getBoundingClientRect().top : -1
  })
  expect(espace).toBeGreaterThanOrEqual(0)
  expect(espace).toBeLessThan(48)
})

async function etatDuPaiement(page: Page, etat: string | null) {
  await page.route(`${API_ORIGIN}/billing/status`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: etat, period_end: null, can_manage: etat !== null }) }))
}

test('avec Google Pay : prix et conditions avant le bouton, paiement puis page de retour', async ({ page, api, pageErrors }) => {
  void api
  await servirStripe(page, { express: ['google_pay'] })
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  const section = page.locator('.pay-express')
  await expect(section).toBeVisible()
  await expect(page.getByText('ou par carte')).toBeVisible()
  const info = section.locator('.pay-express__info')
  await expect(info).toHaveText(texte('0 € aujourd’hui, puis 36 € par an à partir du 4 janvier 2027.'))
  const conditions = section.getByRole('link', { name: /conditions générales/ })
  await expect(conditions).toHaveAttribute('href', '/conditions-utilisation')
  const googlePay = page.locator('[data-faux-express="google_pay"]')
  const [hautInfo, hautConditions, hautBouton] = await Promise.all([info, conditions, googlePay].map(async cible => (await cible.boundingBox())?.y ?? 0))
  expect(hautInfo).toBeLessThan(hautBouton)
  expect(hautConditions).toBeLessThan(hautBouton)
  await etatDuPaiement(page, 'trialing')
  await googlePay.click()
  await expect(page).toHaveURL('/extension?abonnement=actif')
  await expect(page.getByText('Votre abonnement est en place.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ouvrir mon espace' })).toHaveAttribute('href', '/dashboard')
  expect(pageErrors).toEqual([])
})

test('fermer la fenêtre express le dit, sans erreur', async ({ page, api }) => {
  void api
  await servirStripe(page, { express: ['google_pay'], expressAnnule: true })
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  await page.locator('[data-faux-express="google_pay"]').click()
  await expect(page.getByRole('status').filter({ hasText: 'Paiement annulé. Vous pouvez réessayer ou payer par carte.' })).toBeVisible()
  expect(await confirmations(page)).toEqual([])
})

test('l’e-mail est vérifié sous son champ, puis le refus de carte s’affiche sous la carte', async ({ page, api, pageErrors }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  const email = page.getByLabel('E-mail pour le reçu')
  await bouton(page).click()
  await expect(page.getByText('Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.')).toBeVisible()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toBeFocused()
  expect(await confirmations(page)).toEqual([])
  await email.fill('camille@exemple.fr')
  await expect(email).not.toHaveAttribute('aria-invalid', 'true')
  await bouton(page).click()
  const alerte = page.locator('.pay-card').getByRole('alert')
  await expect(alerte).toHaveText('Votre carte a été refusée. Essayez une autre carte ou contactez votre banque.')
  expect(await confirmations(page)).toEqual([{ email: 'camille@exemple.fr' }])
  await expect(bouton(page)).toBeEnabled()
  expect(pageErrors).toEqual([])
})

test('un double clic ne lance qu’une confirmation', async ({ page, api }) => {
  void api
  await servirStripe(page, { issue: 'attente' })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  await bouton(page).dblclick()
  await bouton(page).click({ force: true })
  await expect(bouton(page)).toContainText('Validation du paiement')
  await expect.poll(async () => (await confirmations(page)).length).toBe(1)
  await page.waitForTimeout(300)
  expect(await confirmations(page)).toHaveLength(1)
})

test('revenir sur la page par le bouton précédent réactive le paiement', async ({ page, api }) => {
  void api
  await servirStripe(page, { issue: 'attente' })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  await bouton(page).click()
  await expect(bouton(page)).toContainText('Validation du paiement')
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect(bouton(page)).not.toContainText('Validation du paiement')
  await bouton(page).click()
  await expect.poll(async () => (await confirmations(page)).length).toBe(2)
})

test('revenir en arrière après un changement de compte prépare un nouveau paiement', async ({ page, api }) => {
  await servirStripe(page, { issue: 'attente' })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  await bouton(page).click()
  await expect.poll(async () => (await confirmations(page)).length).toBe(1)
  await connecter(page, AUTRE_CLE, true)
  await page.waitForTimeout(300)
  expect(appelsCaisse(api.calls)).toHaveLength(1)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect.poll(() => appelsCaisse(api.calls).length).toBe(2)
  await expect(page.getByLabel('E-mail pour le reçu')).toHaveValue('')
})

test('Entrée dans le champ e-mail valide le paiement par carte', async ({ page, api }) => {
  void api
  await servirStripe(page, { issue: 'succes' })
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  await etatDuPaiement(page, 'trialing')
  await page.getByLabel('E-mail pour le reçu').press('Enter')
  await expect(page).toHaveURL(/\/paiement\/retour\?session_id=cs_test_faux$/)
  await expect(page.getByText('Votre abonnement est en place.')).toBeVisible()
})

test('une session expirée bloque le bouton, puis se recharge en gardant l’e-mail', async ({ page, api }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  const avant = appelsCaisse(api.calls).length
  await page.evaluate(() => (window as unknown as Fenetre).__expirer())
  await expect(page.getByText('Cette session de paiement a expiré.')).toBeVisible()
  await expect(bouton(page)).toBeDisabled()
  await page.getByRole('button', { name: 'Recharger le paiement' }).click()
  await expect.poll(() => appelsCaisse(api.calls).length).toBe(avant + 1)
  await pret(page)
  await expect(page.getByText('Cette session de paiement a expiré.')).toHaveCount(0)
  await expect(page.getByLabel('E-mail pour le reçu')).toHaveValue('camille@exemple.fr')
  await expect(bouton(page)).toBeEnabled()
})

test('le Pack de lancement est payé aujourd’hui, sans essai annoncé', async ({ page, api, pageErrors }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  const recap = page.locator('.pay-recap')
  await expect(recap.locator('.pay-line--total dd')).toHaveText(texte('49 €'))
  await expect(page.locator('main')).not.toContainText(/essai/i)
  await expect(recap.locator('.pay-schedule__text')).toHaveText(/^Prochain prélèvement de 49[\s\u202f]€ le .+, puis chaque année\.$/)
  await expect(bouton(page)).toHaveText('S’abonner et payer')
  await expect(page.locator('.pay-legal__price')).toHaveText(/^49[\s\u202f]€ aujourd’hui, puis 49[\s\u202f]€ par an à partir du .+\.$/)
  await expect(page.locator('.pay-legal')).toContainText('Droit de rétractation de 14 jours à partir d’aujourd’hui, avec remboursement intégral')
  expect(appelsCaisse(api.calls).at(-1)).toMatchObject({ plan: 'pack' })
  expect(pageErrors).toEqual([])
})

test('le délai de rétractation part de la souscription, période offerte aux testeurs comprise', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-mensuel')
  await pret(page)
  const mentions = page.locator('.pay-legal')
  await expect(mentions).toContainText('Droit de rétractation de 14 jours à partir d’aujourd’hui, avec remboursement intégral')
  await page.addInitScript(() => { (window as unknown as { __joursOfferts: number }).__joursOfferts = 90 })
  await page.reload()
  await pret(page)
  await expect(mentions).toContainText('Droit de rétractation de 14 jours à partir d’aujourd’hui, avec remboursement intégral')
})

test('sans essai, le montant du jour, l’échéance et le bouton le disent', async ({ page, api }) => {
  void api
  await servirStripe(page, { sansEssai: true })
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  const recap = page.locator('.pay-recap')
  await expect(recap.locator('.pay-line--total dd')).toHaveText(texte('36 €'))
  await expect(recap.getByText('14 jours d’essai gratuit')).toHaveCount(0)
  await expect(recap.locator('.pay-schedule__text')).toHaveText(/^Prochain prélèvement de 36[\s\u202f]€ le .+, puis chaque année\.$/)
  await expect(bouton(page)).toHaveText('S’abonner et payer')
  await expect(page.locator('.pay-legal__price')).toHaveText(/^36[\s\u202f]€ aujourd’hui, puis 36[\s\u202f]€ par an à partir du .+\.$/)
})

test('pendant le chargement, le bouton est inactif et le squelette annoncé', async ({ page, api }) => {
  void api
  await page.route('https://js.stripe.com/**', () => undefined)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await expect(page.getByRole('status').filter({ hasText: 'Chargement du formulaire de paiement' })).toBeAttached()
  await expect(bouton(page)).toBeDisabled()
  await expect(bouton(page)).toHaveText('S’abonner et payer')
})

test('un abonnement déjà actif renvoie vers sa gestion, sans formulaire', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await page.route(`${API_ORIGIN}/billing/status`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: 'active', period_end: null, can_manage: true }) }))
  await page.route(`${API_ORIGIN}/billing/checkout`, route => route.fulfill({ status: 409, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'Un abonnement est déjà actif : gérez-le depuis votre tableau de bord.' }) }))
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await expect(page.getByText('Vous avez déjà un abonnement Veilix.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Gérer mon abonnement' })).toHaveAttribute('href', '/settings?onglet=abonnement')
  await expect(page.locator('[data-faux-stripe]')).toHaveCount(0)
})

test('une offre refusée par le serveur affiche sa raison et les offres', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await page.route(`${API_ORIGIN}/billing/checkout`, route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: CORS })
    : route.fulfill({ status: 409, headers: CORS, contentType: 'application/json', body: JSON.stringify({ detail: 'Le Pack de lancement est épuisé.' }) }))
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await expect(page.getByText('Le Pack de lancement est épuisé.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Voir les offres' })).toHaveAttribute('href', '/pricing')
  await expect(page.locator('[data-faux-stripe]')).toHaveCount(0)
})

test('paiement pas encore ouvert', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await page.route(`${API_ORIGIN}/billing/status`, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: false, subscription_status: null, period_end: null, can_manage: false }) }))
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await expect(page.getByText('Le paiement n’est pas encore ouvert.')).toBeVisible()
  await expect(page.locator('[data-faux-stripe]')).toHaveCount(0)
})

test('Stripe ne charge pas, puis Réessayer affiche le formulaire', async ({ page, api }) => {
  void api
  await bloquerStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await expect(page.getByText('Le formulaire de paiement n’a pas pu se charger.')).toBeVisible()
  await page.unroute('https://js.stripe.com/**')
  await servirStripe(page)
  await page.getByRole('button', { name: 'Réessayer' }).click()
  await pret(page)
  await expect(page.getByText('Le formulaire de paiement n’a pas pu se charger.')).toHaveCount(0)
})

test('en anglais, la page, Stripe et la session sont en anglais', async ({ page, api }) => {
  await servirStripe(page)
  await signIn(page)
  await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
  await page.goto('/paiement?offre=pro-mensuel')
  await pret(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('heading', { level: 1, name: 'Subscribe to Veilix' })).toBeVisible()
  await expect(bouton(page)).toHaveText('Subscribe and pay')
  await expect(page.locator('.pay-legal__price')).toHaveText(texte('€0 today, then €4.50 per month from 4 January 2027.'))
  await expect(page.locator('.pay-recap').getByText('14-day free trial')).toBeVisible()
  await expect(page.getByText('Not applicable, art. 293 B of the French tax code')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as Fenetre).__stripe.options.locale)).toBe('en')
  expect(appelsCaisse(api.calls).at(-1)).toEqual({ plan: 'pro', interval: 'monthly', lang: 'en' })
  const francais = await page.locator('main').evaluate(noeud => /Abonnement|prélèvement|aujourd’hui|Récapitulatif/.test(noeud.textContent ?? ''))
  expect(francais).toBe(false)
})

test('le choix d’offre se fait au clavier', async ({ page, api }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-mensuel')
  await pret(page)
  await page.getByRole('radio', { name: /Mensuelle/ }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(page).toHaveURL(/\/paiement\?offre=pro-annuel$/)
  await expect.poll(() => appelsCaisse(api.calls).at(-1)).toEqual({ plan: 'pro', interval: 'yearly', lang: 'fr' })
  await expect(page.getByRole('radio', { name: /Annuelle/ })).toBeFocused()
})

test('mise en page : récapitulatif collant à droite, ou résumé repliable en haut sur mobile', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  await settle(page)
  const largeur = page.viewportSize()?.width ?? 0
  const colonne = await page.locator('.pay-col').boundingBox()
  const aside = await page.locator('.pay-aside').boundingBox()
  expect(colonne && aside).toBeTruthy()
  if (!colonne || !aside) return
  if (largeur >= 960) {
    expect(aside.x).toBeGreaterThan(colonne.x + colonne.width - 1)
    await expect(page.locator('.pay-summary')).toBeHidden()
    expect(await page.locator('.pay-aside__sticky').evaluate(noeud => getComputedStyle(noeud).position)).toBe('sticky')
  } else {
    const resume = page.locator('.pay-summary')
    await expect(resume).toBeVisible()
    const haut = await resume.boundingBox()
    expect(haut !== null && haut.y < colonne.y).toBe(true)
    await expect(resume.locator('.pay-summary__today')).toHaveText(texte('Aujourd’hui : 0 €'))
    await resume.locator('summary').click()
    await expect(resume.locator('.pay-benefits__list li').first()).toBeVisible()
    expect(aside.y).toBeGreaterThan(colonne.y + colonne.height - 1)
  }
  const champ = await page.getByLabel('E-mail pour le reçu').evaluate(noeud => ({ hauteur: noeud.getBoundingClientRect().height, police: parseFloat(getComputedStyle(noeud).fontSize) }))
  expect(champ.hauteur).toBeGreaterThanOrEqual(48)
  expect(champ.police).toBeGreaterThanOrEqual(16)
})

for (const largeur of [360, 390, 430]) {
  test(`aucun débordement horizontal à ${largeur} px`, async ({ page, api }) => {
    void api
    await servirStripe(page, { express: ['apple_pay', 'google_pay'] })
    await signIn(page)
    await page.setViewportSize({ width: largeur, height: 860 })
    for (const offre of ['pro-mensuel', 'pack']) {
      await page.goto(`/paiement?offre=${offre}`)
      await pret(page)
      await page.locator('.pay-summary summary').click()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
      const debordants = await page.locator('main *').evaluateAll(noeuds => noeuds.filter(noeud => noeud.getBoundingClientRect().right > window.innerWidth + 0.5).map(noeud => String(noeud.className)))
      expect(debordants).toEqual([])
    }
  })
}

test('barre de navigation du site, sans connexion ni inscription, et pied de page', async ({ page, api, pageErrors }) => {
  void api
  await servirStripe(page)
  await page.route(`${API_ORIGIN}/billing/session/**`, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ status: 'open', access: false, subscription_status: null }) })
  })
  await signIn(page)
  for (const chemin of ['/paiement?offre=pro-annuel', '/paiement/retour?session_id=cs_test_faux', '/extension?abonnement=actif']) {
    await page.goto(chemin)
    const nav = page.getByRole('navigation', { name: 'Navigation principale' })
    await expect(nav).toBeVisible()
    if ((page.viewportSize()?.width ?? 0) <= 960) await nav.getByRole('button', { name: 'Ouvrir le menu' }).click()
    const barre = page.locator('.site-nav')
    for (const [nom, href] of [['Fonctionnement', '/#fonctionnement'], ['Sécurité', '/securite'], ['Tarifs', '/pricing'], ['FAQ', '/faq']]) {
      await expect(barre.getByRole('link', { name: nom, exact: true }).filter({ visible: true })).toHaveAttribute('href', href)
    }
    await expect(barre.locator('a[href^="/access"]')).toHaveCount(0)
    const pied = page.getByRole('contentinfo')
    await expect(pied.getByRole('link', { name: 'Contact', exact: true })).toHaveAttribute('href', '/contact')
    await expect(pied.locator('a[href="/conditions-utilisation"]')).toBeVisible()
    await expect(page).toHaveURL(chemin)
  }
  expect(pageErrors).toEqual([])
})

test('le titre et le récapitulatif restent sous la barre de navigation', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  await settle(page)
  const bas = async () => page.locator('.site-nav__bar').evaluate(noeud => noeud.getBoundingClientRect().bottom)
  const premier = (page.viewportSize()?.width ?? 0) >= 960 ? '.pay-heading' : '.pay-summary'
  expect(await page.locator(premier).evaluate(noeud => noeud.getBoundingClientRect().top)).toBeGreaterThanOrEqual(await bas() + 16)
  if ((page.viewportSize()?.width ?? 0) < 960) return
  await page.locator('.pay-col').evaluate(noeud => { (noeud as HTMLElement).style.minHeight = '1600px' })
  await page.evaluate(() => window.scrollTo(0, 400))
  expect(await page.locator('.pay-aside__sticky').evaluate(noeud => noeud.getBoundingClientRect().top)).toBeGreaterThanOrEqual(await bas())
})

test('quitter le paiement recharge la page : Stripe ne reste pas ouvert ailleurs', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  if ((page.viewportSize()?.width ?? 0) <= 960) await page.getByRole('button', { name: 'Ouvrir le menu' }).click()
  await page.locator('.site-nav').getByRole('link', { name: 'Tarifs', exact: true }).filter({ visible: true }).click()
  await expect(page).toHaveURL(/\/pricing$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => new URL(performance.getEntriesByType('navigation')[0].name).pathname)).toBe('/pricing')
  expect(await page.evaluate(() => 'Stripe' in window)).toBe(false)
})

test('arrivée par navigation interne, la page se recharge pour appliquer sa propre CSP', async ({ page, api }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/pricing')
  await settle(page)
  await page.evaluate(() => (window as unknown as { next: { router: { push: (href: string) => void } } }).next.router.push('/paiement?offre=pack'))
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('navigation')[0].name).catch(() => '')).toMatch(/\/paiement\?offre=pack$/)
  await pret(page)
})

test.describe('page de retour', () => {
  async function session(page: Page, reponses: object[]) {
    const compteur = { appel: 0 }
    let appel = 0
    await page.route(`${API_ORIGIN}/billing/session/**`, route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      const reponse = reponses[Math.min(appel++, reponses.length - 1)]
      compteur.appel = appel
      if ('erreur' in reponse) return route.fulfill({ status: 500, headers: CORS, contentType: 'application/json', body: '{}' })
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(reponse) })
    })
    return compteur
  }

  test('activation attendue puis confirmée par le webhook, stockage vidé', async ({ page, api }) => {
    void api
    await session(page, [{ status: 'complete', access: false, subscription_status: null }, { status: 'complete', access: true, subscription_status: 'trialing' }])
    await etatDuPaiement(page, 'trialing')
    await signIn(page)
    await page.evaluate(() => {
      sessionStorage.setItem('veilix_paiement_email', 'camille@exemple.fr')
      sessionStorage.setItem('veilix_paiement_offre', 'pack')
    })
    await page.goto('/paiement/retour?session_id=cs_test_faux')
    await expect(page.getByText('Paiement reçu, activation en cours.')).toBeVisible()
    await expect(page).toHaveURL('/extension?abonnement=actif', { timeout: 8000 })
    await expect(page.getByText('Votre abonnement est en place.')).toBeVisible()
    expect(await page.evaluate(() => [sessionStorage.getItem('veilix_paiement_email'), sessionStorage.getItem('veilix_paiement_offre')])).toEqual([null, null])
  })

  test('activation lente : message rassurant et nouvelle vérification', async ({ page, api }) => {
    void api
    await page.clock.install()
    const compteur = await session(page, [{ status: 'complete', access: false, subscription_status: null }])
    await signIn(page)
    await page.goto('/paiement/retour?session_id=cs_test_faux')
    await expect(page.getByText('Paiement reçu, activation en cours.')).toBeVisible()
    for (let essai = 2; essai <= 20; essai++) {
      await page.clock.runFor(2100)
      await expect.poll(() => compteur.appel).toBe(essai)
    }
    await expect(page.getByText('L’activation prend plus de temps que prévu.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Vérifier de nouveau' })).toBeVisible()
  })

  for (const { langue, closed, titre, aide, offres } of [
    { langue: 'fr', closed: 'sold_out', titre: 'Le Pack de lancement est épuisé.', aide: /dernière place a été prise pendant votre paiement.*remboursé en totalité/, offres: 'Voir les offres' },
    { langue: 'fr', closed: 'trial_used', titre: 'Cette carte a déjà servi à un essai gratuit.', aide: /rien n’a été débité/, offres: 'Voir les offres' },
    { langue: 'fr', closed: 'ended', titre: 'Cet abonnement est terminé.', aide: /support@veilix\.fr/, offres: 'Voir les offres' },
    { langue: 'en', closed: 'sold_out', titre: 'The Launch pack is sold out.', aide: /last seat was taken during your payment.*refunded in full/, offres: 'See plans' },
    { langue: 'en', closed: 'trial_used', titre: 'This card has already been used for a free trial.', aide: /nothing was charged/, offres: 'See plans' },
    { langue: 'en', closed: 'ended', titre: 'This subscription has ended.', aide: /support@veilix\.fr/, offres: 'See plans' },
  ]) {
    test(`abonnement non actif (${closed}, ${langue}) : la page le dit et cesse de vérifier`, async ({ page, api, pageErrors }) => {
      void api
      const compteur = await session(page, [{ status: 'complete', access: false, subscription_status: null, closed: null }, { status: 'complete', access: false, subscription_status: 'canceled', closed }])
      await signIn(page)
      await page.evaluate(valeur => {
        window.localStorage.setItem('veilix_lang', valeur)
        sessionStorage.setItem('veilix_paiement_offre', 'pack')
      }, langue)
      await page.goto('/paiement/retour?session_id=cs_test_faux')
      await expect(page.getByText(titre)).toBeVisible({ timeout: 8000 })
      await expect(page.locator('main')).toContainText(aide)
      await expect(page.getByRole('link', { name: offres })).toHaveAttribute('href', '/pricing')
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
      expect(await page.evaluate(() => sessionStorage.getItem('veilix_paiement_offre'))).toBeNull()
      const appels = compteur.appel
      await page.waitForTimeout(2500)
      expect(compteur.appel).toBe(appels)
      expect(pageErrors).toEqual([])
    })
  }

  test('paiement non finalisé : reprendre la même offre', async ({ page, api }) => {
    void api
    await session(page, [{ status: 'open', access: false, subscription_status: null }])
    await signIn(page)
    await page.evaluate(() => sessionStorage.setItem('veilix_paiement_offre', 'pro-mensuel'))
    await page.goto('/paiement/retour?session_id=cs_test_faux')
    await expect(page.getByText('Le paiement n’a pas été finalisé.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Reprendre le paiement' })).toHaveAttribute('href', '/paiement?offre=pro-mensuel')
  })

  test('session expirée', async ({ page, api }) => {
    void api
    await session(page, [{ status: 'expired', access: false, subscription_status: null }])
    await signIn(page)
    await page.goto('/paiement/retour?session_id=cs_test_faux')
    await expect(page.getByText('Aucun montant n’a été prélevé. Reprenez le paiement pour continuer.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Reprendre le paiement' })).toHaveAttribute('href', '/paiement?offre=pro-annuel')
  })

  test('erreur de vérification, puis nouvelle tentative réussie', async ({ page, api }) => {
    void api
    await session(page, [{ erreur: true }, { status: 'complete', access: true, subscription_status: 'active' }])
    await etatDuPaiement(page, 'active')
    await signIn(page)
    await page.goto('/paiement/retour?session_id=cs_test_faux')
    await expect(page.getByText('Impossible de vérifier ce paiement pour le moment.')).toBeVisible()
    await page.getByRole('button', { name: 'Vérifier de nouveau' }).click()
    await expect(page.getByText('Votre abonnement est en place.')).toBeVisible()
  })

  test('sans identifiant de session, retour au paiement', async ({ page, api }) => {
    void api
    await signIn(page)
    await page.goto('/paiement/retour')
    await expect(page).toHaveURL(/\/paiement\?offre=pro-annuel$/)
  })

  test('sans identité, retour à l’accès', async ({ page, api }) => {
    void api
    await page.goto('/paiement/retour?session_id=cs_test_faux')
    await expect(page).toHaveURL(/\/access/)
  })

  test('en anglais', async ({ page, api }) => {
    void api
    await etatDuPaiement(page, 'trialing')
    await signIn(page)
    await page.evaluate(() => window.localStorage.setItem('veilix_lang', 'en'))
    await page.goto('/paiement/retour?session_id=cs_test_faux')
    await expect(page.getByText('Your subscription is set up.')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  })
})

async function retenirCaisse(page: Page, reponse: { status: number; corps: unknown }) {
  let liberer = () => {}
  const attente = new Promise<void>(resoudre => { liberer = resoudre })
  await page.route(`${API_ORIGIN}/billing/checkout`, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await attente
    await route.fulfill({ status: reponse.status, headers: CORS, contentType: 'application/json', body: JSON.stringify(reponse.corps) })
  })
  return () => liberer()
}

test('Stripe démarre pendant que le serveur prépare la session', async ({ page, api, pageErrors }) => {
  void api
  await servirStripe(page, { express: ['google_pay'] })
  const liberer = await retenirCaisse(page, { status: 200, corps: { client_secret: 'cs_test_1_pack_yearly_secret_veilix', publishable_key: 'pk_test_veilix' } })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await expect(page.locator('[data-faux-stripe]')).toBeAttached()
  await expect(bouton(page)).toBeDisabled()
  await expect(page.locator('.pay-express')).toHaveAttribute('data-attente', /.*/)
  liberer()
  await pret(page)
  await expect(page.locator('.pay-express')).not.toHaveAttribute('data-attente', /.*/)
  await expect(bouton(page)).toBeEnabled()
  expect(pageErrors).toEqual([])
})

test('un refus du serveur après le démarrage de Stripe affiche sa raison, sans autre erreur', async ({ page, api }) => {
  void api
  await servirStripe(page)
  const liberer = await retenirCaisse(page, { status: 409, corps: { detail: 'Le Pack de lancement est épuisé.' } })
  await page.addInitScript(() => {
    const fenetre = window as unknown as { __vus: string[] }
    fenetre.__vus = []
    window.addEventListener('unhandledrejection', () => fenetre.__vus.push('rejet'))
    new MutationObserver(() => {
      if (document.body?.innerText.includes('n’a pas pu se charger')) fenetre.__vus.push('echec')
    }).observe(document, { childList: true, subtree: true })
  })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await expect(page.locator('[data-faux-stripe]')).toBeAttached()
  liberer()
  await expect(page.getByText('Le Pack de lancement est épuisé.')).toBeVisible()
  await expect(page.locator('[data-faux-stripe]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __vus: string[] }).__vus)).toEqual([])
})

test('les boutons express s’affichent sans attendre le formulaire de carte', async ({ page, api }) => {
  void api
  await servirStripe(page, { express: ['google_pay'], carteLente: true })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await expect(page.locator('.pay-express[data-visible]:not([data-attente])')).toBeVisible()
  await expect(page.locator('.pay-fields')).toHaveAttribute('data-loading', /.*/)
  await expect(bouton(page)).toBeDisabled()
  await page.locator('[data-faux-express="google_pay"]').click()
  await expect(page).toHaveURL(/\/paiement\/retour\?session_id=cs_test_faux$/)
})

test('la place des boutons express est réservée dès le chargement, sans saut du formulaire', async ({ page, api, isMobile }) => {
  void api
  await servirStripe(page, { express: isMobile ? ['google_pay'] : ['apple_pay', 'google_pay'] })
  const liberer = await retenirCaisse(page, { status: 200, corps: { client_secret: 'cs_test_1_pro_yearly_secret_veilix', publishable_key: 'pk_test_veilix' } })
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await expect(page.locator('[data-faux-stripe]')).toBeAttached()
  await expect(page.getByRole('heading', { name: 'Paiement express' })).toBeVisible()
  await expect(page.getByText('ou par carte')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const carte = page.locator('.pay-card')
  const avant = (await carte.boundingBox())?.y ?? 0
  liberer()
  await pret(page)
  await expect(page.locator('.pay-express')).not.toHaveAttribute('data-attente', /.*/)
  const apres = (await carte.boundingBox())?.y ?? 0
  expect(Math.abs(apres - avant)).toBeLessThanOrEqual(2)
})

test('si les boutons express ne répondent jamais, leur emplacement disparaît', async ({ page, api }) => {
  void api
  await page.clock.install()
  await servirStripe(page, { express: ['google_pay'], expressMuet: true })
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await pret(page)
  await expect(page.locator('.pay-express')).toHaveAttribute('data-attente', /.*/)
  await page.clock.runFor(10_000)
  await expect(page.locator('.pay-express')).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Carte bancaire' })).toBeVisible()
  await expect(bouton(page)).toBeEnabled()
})

test('le script Stripe est demandé avant la réponse de l’état du paiement', async ({ page, api }) => {
  void api
  await servirStripe(page)
  const demandes: string[] = []
  page.on('request', requete => { if (requete.url().startsWith('https://js.stripe.com/')) demandes.push(requete.url()) })
  let liberer = () => {}
  const attente = new Promise<void>(resoudre => { liberer = resoudre })
  await page.route(`${API_ORIGIN}/billing/status`, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await attente
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: null, period_end: null, can_manage: false, publishable_key: 'pk_test_veilix' }) })
  })
  await signIn(page)
  await page.goto('/paiement?offre=pro-annuel')
  await expect.poll(() => demandes.length).toBe(1)
  liberer()
  await pret(page)
  expect(new Set(demandes).size).toBe(1)
  expect(await page.locator('script[src^="https://js.stripe.com/"]').getAttribute('src')).toBe(demandes[0])
})

for (const chemin of ['/paiement?offre=pack', '/paiement/retour?session_id=cs_test_faux']) {
  test(`${chemin.split('?')[0]} : le contenu arrive affiché dans la page, sans bloc caché à dévoiler`, async ({ request }) => {
    const html = await (await request.get(chemin)).text()
    expect(html).toContain('class="pay-heading"')
    expect(html).not.toContain('$RC("B:')
  })
}

test('la page de paiement ne précharge aucune autre page du site', async ({ page, api }) => {
  void api
  await servirStripe(page)
  const pages: string[] = []
  page.on('request', requete => { if (requete.headers()['rsc'] || requete.url().includes('_rsc=')) pages.push(requete.url()) })
  await signIn(page)
  pages.length = 0
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(600)
  expect(pages).toEqual([])
})

test('la session est demandée sans attendre l’état du paiement', async ({ page, api }) => {
  await servirStripe(page)
  let liberer = () => {}
  const attente = new Promise<void>(resoudre => { liberer = resoudre })
  await page.route(`${API_ORIGIN}/billing/status`, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await attente
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ open: true, subscription_status: null, period_end: null, can_manage: false, publishable_key: 'pk_test_veilix' }) })
  })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await expect.poll(() => api.calls.filter(appel => appel.path === '/billing/checkout').length).toBe(1)
  liberer()
  await pret(page)
  expect(api.calls.filter(appel => appel.path === '/billing/checkout')).toHaveLength(1)
})

test('recharger un paiement expiré demande une session neuve', async ({ page, api }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.evaluate(() => (window as unknown as Fenetre).__expirer())
  await page.getByRole('button', { name: 'Recharger le paiement' }).click()
  await expect.poll(() => appelsCaisse(api.calls)).toEqual([
    { plan: 'pack', interval: 'yearly', lang: 'fr' },
    { plan: 'pack', interval: 'yearly', lang: 'fr', renew: true },
  ])
})

const AUTRE_CLE = 'b7e1d4c2a9f8463d8c1e6f3b5a2d4c3e'

async function connecter(page: Page, keyId: string | null, annoncer: boolean) {
  await page.evaluate(({ keyId, annoncer }) => new Promise<void>((resoudre, rejeter) => {
    const ouverture = indexedDB.open('veilix', 1)
    ouverture.onerror = () => rejeter(ouverture.error)
    ouverture.onsuccess = () => {
      const tx = ouverture.result.transaction('identity', 'readwrite')
      if (keyId) tx.objectStore('identity').put({ keyId, createdAt: Date.now() }, 'current')
      else tx.objectStore('identity').delete('current')
      tx.oncomplete = () => {
        ouverture.result.close()
        if (annoncer) {
          const canal = new BroadcastChannel('veilix-identity')
          canal.postMessage({ keyId, tab: 'autre-onglet' })
          canal.close()
        }
        resoudre()
      }
    }
  }), { keyId, annoncer })
}

test('un autre compte ouvert dans un second onglet prépare un nouveau paiement, sans l’e-mail précédent', async ({ page, api, context, pageErrors }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  const second = await context.newPage()
  await second.goto('/robots.txt')
  await connecter(second, AUTRE_CLE, true)
  await expect.poll(() => api.calls.filter(appel => appel.path === '/billing/checkout').length).toBe(2)
  await pret(page)
  await expect(page.getByLabel('E-mail pour le reçu')).toHaveValue('')
  expect(await confirmations(page)).toEqual([])
  expect(pageErrors).toEqual([])
})

test('le même compte annoncé par un autre onglet ne recharge pas le paiement', async ({ page, api, context }) => {
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  const second = await context.newPage()
  await second.goto('/robots.txt')
  await connecter(second, 'a3f9c2d1e8b7461c9d0e5f2a7b3c1c2d', true)
  await page.waitForTimeout(500)
  expect(appelsCaisse(api.calls)).toHaveLength(1)
  await expect(page.getByLabel('E-mail pour le reçu')).toHaveValue('camille@exemple.fr')
})

test('se déconnecter dans un autre onglet ferme le paiement ouvert', async ({ page, api, context }) => {
  void api
  await servirStripe(page)
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  const second = await context.newPage()
  await second.goto('/robots.txt')
  await connecter(second, null, true)
  await expect(page).not.toHaveURL(/\/paiement/)
  await expect(page.locator('[data-faux-stripe]')).toHaveCount(0)
})

test('au moment de payer, le compte est relu : un autre compte ne confirme rien, puis peut payer', async ({ page, api }) => {
  await servirStripe(page, { issue: 'succes' })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await page.getByLabel('E-mail pour le reçu').fill('camille@exemple.fr')
  await connecter(page, AUTRE_CLE, false)
  await bouton(page).click()
  await expect.poll(() => appelsCaisse(api.calls).length).toBe(2)
  await pret(page)
  expect(await confirmations(page)).toEqual([])
  await page.getByLabel('E-mail pour le reçu').fill('dominique@exemple.fr')
  await expect(bouton(page)).toBeEnabled()
  await bouton(page).click()
  await expect(page).toHaveURL(/\/paiement\/retour|\/extension/)
})

test('avec Google Pay aussi, un autre compte ne confirme rien', async ({ page, api }) => {
  await servirStripe(page, { express: ['google_pay'] })
  await signIn(page)
  await page.goto('/paiement?offre=pack')
  await pret(page)
  await connecter(page, AUTRE_CLE, false)
  await page.locator('[data-faux-express="google_pay"]').click()
  await expect.poll(() => appelsCaisse(api.calls).length).toBe(2)
  await pret(page)
  expect(await page.evaluate(() => (window as unknown as Record<string, unknown>).__expressRefuse)).toEqual({ reason: 'fail' })
  expect(await confirmations(page)).toEqual([])
  await expect(page).toHaveURL(/\/paiement\?offre=pack/)
})
