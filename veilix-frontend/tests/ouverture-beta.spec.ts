import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { API_ORIGIN, expect, settle, test } from './fixtures'
import { betaRhythm } from '../lib/beta'
import { createSignupReader } from '../lib/signup-reader'
import { T } from '../lib/translations'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const LISTE_FR = T.fr.waitlist
const MINUIT = '2027-01-04T23:00:00'
const LANCEMENT = '2027-01-31T23:00:00'
const FERMEE = { private: { open: false, opens_at: '2026-11-30T23:00:00', signups_close_at: '2026-12-31T23:00:00', ends_at: '2027-01-15T23:00:00' }, public: { open: false, opens_at: MINUIT, signups_close_at: null, ends_at: LANCEMENT }, launch_at: LANCEMENT, public_beta_at: MINUIT, stage: 'closed', signup_open: false }
const OUVERTE = { ...FERMEE, public: { ...FERMEE.public, open: true }, stage: 'public_beta', signup_open: true }

type Reponse = typeof FERMEE | 'panne'

async function servirStatut(page: Page, choisir: (numero: number) => Reponse) {
  let demandes = 0
  await page.route(`${API_ORIGIN}/beta/status**`, route => {
    demandes += 1
    const reponse = choisir(demandes)
    return reponse === 'panne' ? route.abort() : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(reponse) })
  })
  return () => demandes
}

async function premiereReponse(page: Page, demandes: () => number) {
  await expect.poll(demandes).toBeGreaterThan(0)
  await settle(page)
}

async function avancer(page: Page, secondes: number) {
  for (let reste = secondes; reste > 0; reste -= 10) {
    await page.clock.runFor(Math.min(reste, 10) * 1000)
    await page.waitForTimeout(60)
  }
}

async function masquer(page: Page, cache: boolean) {
  await page.evaluate(valeur => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (valeur ? 'hidden' : 'visible') })
    document.dispatchEvent(new Event('visibilitychange'))
  }, cache)
}

async function revenirSurLOnglet(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

const attendre = (page: Page) => page.getByRole('main').getByRole('link', { name: 'Me prévenir le 5\u00a0janvier' }).first()
const commencer = (page: Page) => page.getByRole('main').getByRole('link', { name: 'Essayer Pro 14 jours' })

test('une page laissée ouverte bascule toute seule à minuit, heure de Paris', async ({ page, api, pageErrors }) => {
  void api
  let ouverte = false
  await page.clock.install({ time: new Date('2027-01-04T22:50:00Z') })
  const demandes = await servirStatut(page, () => (ouverte ? OUVERTE : FERMEE))
  await page.goto('/pricing')
  await premiereReponse(page, demandes)
  await expect(attendre(page)).toBeVisible()
  await page.clock.runFor(9 * 60_000)
  await expect(attendre(page)).toBeVisible()
  ouverte = true
  await avancer(page, 120)
  await expect(commencer(page)).toBeVisible()
  await expect(attendre(page)).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('revenir sur un onglet ouvert la veille affiche l’ouverture sans recharger', async ({ page, api }) => {
  void api
  let ouverte = false
  await page.clock.install({ time: new Date('2027-01-03T20:00:00Z') })
  const demandes = await servirStatut(page, () => (ouverte ? OUVERTE : FERMEE))
  await page.goto('/pricing')
  await premiereReponse(page, demandes)
  await expect(attendre(page)).toBeVisible()
  ouverte = true
  await page.clock.setSystemTime(new Date('2027-01-05T08:00:00Z'))
  await revenirSurLOnglet(page)
  await expect(commencer(page)).toBeVisible()
})

test('une coupure du réseau au chargement ne bloque pas la page sur la liste d’attente', async ({ page, api }) => {
  void api
  await page.clock.install({ time: new Date('2027-01-05T08:00:00Z') })
  const demandes = await servirStatut(page, numero => (numero === 1 ? 'panne' : OUVERTE))
  await page.goto('/pricing')
  await premiereReponse(page, demandes)
  await expect(attendre(page)).toBeVisible()
  await avancer(page, 61)
  await expect(commencer(page)).toBeVisible()
})

test('tant que rien ne change, le site n’interroge pas le serveur en boucle', async ({ page, api }) => {
  void api
  await page.clock.install({ time: new Date('2026-12-29T10:00:00Z') })
  const demandes = await servirStatut(page, () => FERMEE)
  await page.goto('/pricing')
  await premiereReponse(page, demandes)
  await expect(attendre(page)).toBeVisible()
  await page.clock.runFor(30 * 60_000)
  for (let i = 0; i < 5; i += 1) await revenirSurLOnglet(page)
  expect(demandes()).toBeLessThanOrEqual(2)
})

for (const forme of ['#', '?']) {
  test(`après l’ouverture, un lien d’invitation privée mène à l’inscription pour tous (forme ${forme})`, async ({ page, api, pageErrors }) => {
    void api
    await servirStatut(page, () => OUVERTE)
    await page.goto(`/beta${forme}invitation=jeton-prive`)
    await settle(page)
    await expect(page.getByRole('heading', { name: 'Veilix est ouvert à tous' })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Essayer 14 jours' })).toHaveAttribute('href', '/access?mode=new')
    await expect(page.getByText(/bêta privée/i)).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })

  test(`pendant la bêta privée, le lien d’invitation ouvre le formulaire (forme ${forme})`, async ({ page, api }) => {
    void api
    await servirStatut(page, () => ({ ...FERMEE, private: { ...FERMEE.private, open: true } }))
    await page.goto(`/beta${forme}invitation=jeton-prive`)
    await settle(page)
    await page.getByRole('textbox', { name: 'Votre adresse e-mail' }).fill('lea@exemple.fr')
    await page.getByRole('checkbox').check()
    await page.getByRole('main').locator('button[type="submit"]').click()
    await expect.poll(() => api.calls.find(call => call.path === '/beta/signup')?.body).toMatchObject({ invitation: 'jeton-prive' })
  })
}

test('un onglet masqué à minuit, rouvert juste après, affiche l’ouverture', async ({ page, api }) => {
  void api
  let ouverte = false
  await page.clock.install({ time: new Date('2027-01-04T22:59:30Z') })
  const demandes = await servirStatut(page, () => (ouverte ? OUVERTE : FERMEE))
  await page.goto('/pricing')
  await premiereReponse(page, demandes)
  await masquer(page, true)
  await avancer(page, 38)
  ouverte = true
  await masquer(page, false)
  await avancer(page, 61)
  await expect(commencer(page)).toBeVisible()
})

test('une demande restée sans réponse est abandonnée puis refaite', async ({ page, api }) => {
  void api
  await page.clock.install({ time: new Date('2027-01-05T08:00:00Z') })
  let demandes = 0
  await page.route(`${API_ORIGIN}/beta/status**`, route => {
    demandes += 1
    return demandes === 1 ? undefined : route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(OUVERTE) })
  })
  await page.goto('/pricing')
  await premiereReponse(page, () => demandes)
  await avancer(page, 91)
  await expect(commencer(page)).toBeVisible()
})

test('un clic pendant une lenteur du serveur ne laisse personne devant le code de la bêta privée', async ({ page, api }) => {
  void api
  let liberer = () => {}
  const attente = new Promise<void>(resolve => { liberer = resolve })
  await page.route(`${API_ORIGIN}/beta/status**`, async route => {
    await attente
    await route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(OUVERTE) })
  })
  await page.goto('/access')
  await page.getByRole('button', { name: /Générer ma clé/ }).click()
  await expect(page.getByLabel('Code personnel')).toBeVisible()
  liberer()
  await expect(page.getByLabel('Code personnel')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /conditions/i })).toBeVisible()
})

test('le lien direct vers la saisie du code reste sur le code après l’ouverture', async ({ page, api }) => {
  void api
  await servirStatut(page, () => OUVERTE)
  await page.goto('/access?mode=code')
  await settle(page)
  await expect(page.getByLabel('Code personnel')).toBeVisible()
})

for (const [cas, fin, visible] of [['encore valable', '2999-01-15T23:00:00', true], ['terminée', '2020-01-15T23:00:00', false]] as const) {
  test(`le bouton du code bêta suit la fin de la bêta privée (${cas})`, async ({ page, api }) => {
    void api
    await servirStatut(page, () => ({ ...OUVERTE, private: { ...OUVERTE.private, ends_at: fin } }))
    await page.goto('/access')
    await settle(page)
    await expect(page.getByRole('button', { name: /Générer ma clé/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'J’ai un code d’accès bêta' })).toHaveCount(visible ? 1 : 0)
  })
}

test('sans information sur la bêta privée, le bouton du code reste masqué', async ({ page, api }) => {
  void api
  await page.goto('/access')
  await settle(page)
  await expect(page.getByRole('button', { name: /Générer ma clé/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'J’ai un code d’accès bêta' })).toHaveCount(0)
})

test('après l’ouverture, le lien reçu par e-mail permet encore de quitter la liste', async ({ page, api }) => {
  await servirStatut(page, () => OUVERTE)
  await page.goto('/beta#retrait=34.fedcba9876543210fedcba9876543210')
  await settle(page)
  await expect(page.getByText('Me prévenir')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: LISTE_FR.leaveTitle })).toHaveCount(1)
  await page.getByRole('button', { name: LISTE_FR.leaveBtn }).click()
  await expect(page.getByText(LISTE_FR.leaveDoneTitle)).toBeVisible()
  expect(api.calls.some(call => call.body && JSON.stringify(call.body).includes('34.fedcba'))).toBe(true)
})

test('une invitation privée laissée ouverte depuis décembre mène à l’inscription pour tous', async ({ page, api }) => {
  void api
  let ouverte = false
  await page.clock.install({ time: new Date('2026-12-31T20:00:00Z') })
  await servirStatut(page, () => (ouverte ? OUVERTE : { ...FERMEE, private: { ...FERMEE.private, open: true } }))
  await page.goto('/beta#invitation=jeton-prive')
  await expect(page.getByRole('textbox', { name: 'Votre adresse e-mail' })).toBeVisible()
  ouverte = true
  await page.clock.setSystemTime(new Date('2027-01-05T08:00:00Z'))
  await revenirSurLOnglet(page)
  await expect(page.getByRole('heading', { name: 'Veilix est ouvert à tous' })).toBeVisible()
})

test('une invitation privée ouverte pendant une panne passagère bascule dès que le site répond', async ({ page, api }) => {
  void api
  let panne = true
  await page.clock.install({ time: new Date('2027-01-05T08:00:00Z') })
  await servirStatut(page, () => (panne ? 'panne' : OUVERTE))
  await page.goto('/beta#invitation=jeton-prive')
  await expect(page.getByRole('alert').first()).toBeVisible()
  panne = false
  await avancer(page, 61)
  await expect(page.getByRole('heading', { name: 'Veilix est ouvert à tous' })).toBeVisible()
})

test('le serveur du site connaît l’ouverture avant même le premier affichage', async () => {
  let reponse: 'ouverte' | 'fermee' | 'panne' = 'fermee'
  let heure = 0
  let demandes = 0
  const lire = createSignupReader(async () => {
    demandes += 1
    if (reponse === 'panne') throw new Error('panne')
    return reponse === 'ouverte'
  }, () => heure)
  expect(await lire()).toBe(false)
  expect(await lire()).toBe(false)
  expect(demandes).toBe(1)
  reponse = 'ouverte'
  heure += 10 * 60_000
  expect(await lire()).toBe(true)
  reponse = 'panne'
  heure += 10 * 60_000
  expect(await lire()).toBe(true)
  reponse = 'fermee'
  heure += 10 * 60_000
  expect(await lire()).toBe(false)
})

test('le 5 janvier, un testeur qui a encore son code privé lit les règles de la bêta privée', async ({ page, api }) => {
  void api
  await servirStatut(page, () => ({ ...OUVERTE, private: { ...OUVERTE.private, ends_at: '2999-01-15T23:00:00' } }))
  await page.goto('/access')
  await page.getByRole('button', { name: 'J’ai un code d’accès bêta' }).click()
  await page.getByLabel('Code personnel').fill('VEILIX-PRIV-ABCDE-FGHIJ')
  await expect(page.getByRole('region', { name: 'Conditions de participation à la bêta' })).toContainText(betaRhythm('private', 'fr'))
  await expect(page.getByRole('link', { name: 'Rejoindre la bêta' })).toHaveAttribute('href', '/beta')
})

test('aucun texte du site ne devient faux le jour de l’ouverture', () => {
  const dossiers = ['lib', 'lib/content', 'app', 'components']
  const fichiers = dossiers.flatMap(dossier => readdirSync(dossier, { recursive: dossier !== 'lib', encoding: 'utf8' }).filter(nom => /\.(tsx?|json)$/.test(nom)).map(nom => join(dossier, nom)))
  const perime = /est en bêta|is in beta|en préparation|in the works|est en bêta privée|is in private beta|ouvre sa bêta publique le|opens its public beta on|ouvre à tous en bêta publique le|opens to everyone in public beta on/i
  const fautifs = fichiers.filter(fichier => perime.test(readFileSync(fichier, 'utf8').replace(/&nbsp;|\u00a0/g, ' ')))
  expect(fautifs).toEqual([])
})
