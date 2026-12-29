import { API_ORIGIN, expect, settle, signIn, signInShared, test } from './fixtures'
import { paymentTarget } from '../lib/payment'

const CLES = ['veilix_paiement_email', 'veilix_paiement_offre']

test('seule la page de facturation de Stripe est acceptée comme destination', () => {
  expect(paymentTarget('https://billing.stripe.com/p/session/test_1')).toBe('https://billing.stripe.com/p/session/test_1')
  for (const refusee of [
    'http://billing.stripe.com/p',
    'https://billing.stripe.com.exemple.fr/p',
    'https://exemple.fr/?u=billing.stripe.com',
    'https://checkout.stripe.com/p',
    'https://billing.stripe.com:8443/p',
    'https://camille@billing.stripe.com/p',
    'https://camille:secret@billing.stripe.com/p',
    'https://billing.stripe.com@exemple.fr/p',
    'javascript:alert(1)',
    '//billing.stripe.com/p',
    '',
    null,
    { toString: () => 'https://billing.stripe.com/p' },
  ]) expect(paymentTarget(refusee), String(refusee)).toBeNull()
})

test('l’identifiant de session reste une seule partie de l’adresse appelée', async ({ page, api }) => {
  await signIn(page)
  await page.goto(`/paiement/retour?session_id=${encodeURIComponent('../status?x=1#y')}`)
  await expect.poll(() => api.calls.some(appel => appel.path.startsWith('/billing/session/'))).toBe(true)
  const appels = api.calls.filter(appel => appel.path.startsWith('/billing/session/')).map(appel => appel.path)
  expect(new Set(appels)).toEqual(new Set(['/billing/session/..%2Fstatus%3Fx%3D1%23y']))
})

async function remplir(page: import('@playwright/test').Page) {
  await page.evaluate(cles => cles.forEach(cle => window.sessionStorage.setItem(cle, 'camille@exemple.fr')), CLES)
}

const restes = (page: import('@playwright/test').Page) => page.evaluate(cles => cles.map(cle => window.sessionStorage.getItem(cle)).filter(Boolean), CLES)

test('se déconnecter efface l’adresse saisie pour le paiement', async ({ page, api }) => {
  void api
  await signIn(page)
  await page.goto('/dashboard')
  await settle(page)
  await remplir(page)
  await page.getByRole('button', { name: 'Mon compte' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('button', { name: /me déconnecter/ }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await restes(page)).toEqual([])
})

test('sur un appareil partagé, une session expirée efface aussi l’adresse du paiement', async ({ page, api }) => {
  void api
  await signInShared(page, { idleFor: 24 * 3600_000 })
  await remplir(page)
  await page.goto('/dashboard')
  await expect(page).not.toHaveURL(/dashboard/)
  expect(await restes(page)).toEqual([])
})

test('supprimer son compte efface l’adresse saisie pour le paiement', async ({ page, api }) => {
  void api
  await page.route(url => url.origin === API_ORIGIN && url.pathname === '/key/me', route => (
    route.request().method() === 'DELETE' ? route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }) : route.fallback()
  ))
  await signIn(page)
  await page.goto('/settings?onglet=donnees')
  await remplir(page)
  await page.getByRole('button', { name: 'Supprimer mon compte et mes données' }).click()
  await page.getByRole('radio', { name: 'Supprimer sans remboursement' }).check({ force: true })
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(await restes(page)).toEqual([])
})
