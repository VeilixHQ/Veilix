import type { Page } from '@playwright/test'
import { SAMPLE_KEY_ID, expect, horizontalOverflow, signIn, signInShared, storedKeyIds, test } from './fixtures'
import type { ApiState } from './fixtures'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
const RETRACTATION = '/billing/retractation'
const RIEN = { eligible: false, reason: 'none' }
const CONTRAT = { eligible: true, reason: null, offer: 'pro-annuel', subscribed_on: '2027-01-05', last_day: '2027-02-02', refundable: 3600, currency: 'eur' }
const FAIT = { status: 'done', submitted_at: '2027-01-20T09:30:00Z', refunded: 3600, currency: 'eur', receipt_sent: true }

async function repondre(page: Page, methode: string, chemin: string, statut: number, corps: unknown, fois = Infinity) {
  let reste = fois
  await page.route(url => url.pathname === chemin, async route => {
    if (route.request().method() !== methode || reste <= 0) return route.fallback()
    reste -= 1
    await route.fulfill({ status: statut, json: corps, headers: CORS })
  })
}

function envois(api: ApiState) {
  return api.calls.filter(appel => (appel.path === RETRACTATION && appel.method === 'POST') || appel.method === 'DELETE').map(appel => `${appel.method} ${appel.path}`)
}

async function ouvrir(page: Page, langue = 'fr') {
  await signIn(page)
  await page.evaluate(valeur => window.localStorage.setItem('veilix_lang', valeur), langue)
  await page.goto('/settings?onglet=donnees')
  await page.getByRole('button', { name: langue === 'fr' ? 'Supprimer mon compte et mes données' : 'Delete my account and data' }).click()
}

async function seRetracter(page: Page) {
  await page.getByRole('radio', { name: 'Me rétracter et être remboursé, puis supprimer mon compte' }).check({ force: true })
  await page.getByLabel('Nom et prénom').fill('Camille Martin')
  await page.getByLabel('E-mail pour recevoir l’accusé de réception').fill('camille@exemple.fr')
  await page.getByRole('button', { name: 'Confirmer la rétractation et supprimer mon compte' }).click()
}

test('une suppression de compte retardée par le prestataire de paiement est expliquée', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', RETRACTATION, 200, RIEN)
  await page.route(url => url.pathname === '/key/me', async route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    await route.fulfill({ status: 502, json: { detail: 'Paiement indisponible pour le moment. Réessayez plus tard.' }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
  })
  await signIn(page)
  await page.goto('/settings?onglet=donnees')
  await page.getByRole('button', { name: 'Supprimer mon compte et mes données' }).click()
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('Votre compte n’est pas encore supprimé')).toBeVisible()
  await expect(page.getByText('Paiement indisponible')).toHaveCount(0)
  await expect(page).toHaveURL(/settings/)
})

for (const { langue, ouvrir, texte, lien, adresse } of [
  { langue: 'fr', ouvrir: 'Supprimer mon compte et mes données', texte: 'Si vous avez un abonnement, il s’arrête tout de suite, sans remboursement.', lien: 'Demander ma rétractation', adresse: '/retractation' },
  { langue: 'en', ouvrir: 'Delete my account and data', texte: 'If you have a subscription, it ends immediately, with no refund.', lien: 'Request my withdrawal', adresse: '/en/withdrawal' },
]) {
  test(`avant de supprimer, la fin de l’abonnement et la rétractation sont annoncées (${langue})`, async ({ page, api }) => {
    await repondre(page, 'GET', RETRACTATION, 200, { ...CONTRAT, eligible: false, reason: 'expired', refundable: 0 })
    await signIn(page)
    await page.evaluate(valeur => window.localStorage.setItem('veilix_lang', valeur), langue)
    await page.goto('/settings?onglet=donnees')
    await expect(page.getByText(texte, { exact: false })).toHaveCount(0)
    await page.getByRole('button', { name: ouvrir }).click()
    await expect(page.getByText(texte, { exact: false })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: lien })).toHaveAttribute('href', adresse)
    expect(api.calls.some(call => call.method === 'DELETE')).toBe(false)
  })
}

test('pendant le délai, deux choix sont proposés et rien n’est choisi d’avance', async ({ page, api, pageErrors }) => {
  await ouvrir(page)
  const choix = page.getByRole('group', { name: /Un remboursement de 36,00\s€ est possible jusqu’au 2 février 2027/ })
  await expect(choix.getByRole('radio')).toHaveCount(2)
  for (const option of await choix.getByRole('radio').all()) await expect(option).not.toBeChecked()
  await expect(page.locator('.leave-confirm').getByRole('button', { name: /Supprimer|Confirmer/ })).toHaveCount(0)
  expect(await horizontalOverflow(page)).toBe(0)
  expect(envois(api)).toEqual([])
  expect(pageErrors).toEqual([])
})

test('le formulaire de rétractation nomme le contrat et tient dans son cadre', async ({ page, api }) => {
  void api
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Me rétracter et être remboursé, puis supprimer mon compte' }).check({ force: true })
  const cadre = page.locator('.leave-confirm')
  await expect(cadre).toContainText('Pro annuel')
  await expect(cadre).toContainText('5 janvier 2027')
  const depassement = await cadre.evaluate(element => Math.max(...[...element.querySelectorAll('*')].map(enfant => enfant.getBoundingClientRect().right)) - element.getBoundingClientRect().right)
  expect(depassement).toBeLessThanOrEqual(1)
})

test('se rétracter rembourse d’abord, supprime ensuite et garde l’accusé à l’écran', async ({ page, api, pageErrors }) => {
  await ouvrir(page)
  await seRetracter(page)
  await expect(page.getByText('Votre compte est supprimé')).toBeVisible()
  await expect(page.locator('main')).toContainText(/36,00\s€ vous sont remboursés/)
  await expect(page.locator('main')).toContainText('Un accusé de réception vient d’être envoyé à camille@exemple.fr.')
  await expect(page.getByRole('button', { name: 'Télécharger l’accusé' })).toBeVisible()
  expect(envois(api)).toEqual([`POST ${RETRACTATION}`, 'DELETE /key/me'])
  expect((await storedKeyIds(page)).indexedDb).toBeNull()
  await page.getByRole('link', { name: 'Retour à l’accueil' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(pageErrors).toEqual([])
})

test('supprimer sans remboursement n’envoie aucune rétractation', async ({ page, api }) => {
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Supprimer sans remboursement' }).check({ force: true })
  await expect(page.locator('.leave-confirm')).toContainText('Vous gardez le droit de vous rétracter jusqu’au 2 février 2027')
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect(envois(api)).toEqual(['DELETE /key/me'])
})

test('un remboursement traité à la main est annoncé avant toute suppression', async ({ page, api }) => {
  await repondre(page, 'POST', RETRACTATION, 200, { ...FAIT, status: 'received', refunded: 0 })
  await ouvrir(page)
  await seRetracter(page)
  await expect(page.getByText('Votre rétractation est reçue')).toBeVisible()
  await expect(page.locator('.leave-confirm')).toContainText('Votre compte n’est pas encore supprimé')
  expect(envois(api).filter(envoi => envoi.startsWith('DELETE'))).toEqual([])
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('Votre compte est supprimé')).toBeVisible()
  await expect(page.locator('main')).toContainText('Notre équipe termine le traitement')
  expect(envois(api).filter(envoi => envoi.startsWith('DELETE'))).toEqual(['DELETE /key/me'])
})

test('si la suppression échoue après le remboursement, seule la suppression est relancée', async ({ page, api }) => {
  await repondre(page, 'DELETE', '/key/me', 502, { detail: 'Paiement indisponible' }, 1)
  await ouvrir(page)
  await seRetracter(page)
  await expect(page.getByText('Votre rétractation est enregistrée')).toBeVisible()
  await expect(page.getByText('Votre compte n’est pas encore supprimé\u00a0: notre prestataire de paiement ne répond pas.')).toBeVisible()
  await expect(page.getByText('Vous pouvez le supprimer maintenant')).toHaveCount(0)
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('Votre compte est supprimé')).toBeVisible()
  expect(envois(api)).toEqual([`POST ${RETRACTATION}`, 'DELETE /key/me'])
})

for (const [cas, statut, message] of [['perdue', 0, 'La réponse n’est pas arrivée'], ['refusée', 502, 'Votre demande n’a pas été envoyée']] as const) {
  test(`une rétractation ${cas} ne supprime pas le compte`, async ({ page, api }) => {
    if (statut) await repondre(page, 'POST', RETRACTATION, statut, { detail: 'Indisponible' })
    else await page.route(url => url.pathname === RETRACTATION, route => route.request().method() === 'POST' ? route.abort() : route.fallback())
    await ouvrir(page)
    await seRetracter(page)
    await expect(page.getByText(message)).toBeVisible()
    await expect(page.getByLabel('Nom et prénom')).toHaveValue('Camille Martin')
    expect(envois(api)).toEqual([])
    expect((await storedKeyIds(page)).indexedDb).not.toBeNull()
  })
}

test('une rétractation déjà faite dans un autre onglet ne redemande rien', async ({ page, api }) => {
  await repondre(page, 'POST', RETRACTATION, 409, { detail: 'Déjà reçue' })
  await ouvrir(page)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await repondre(page, 'GET', RETRACTATION, 200, { eligible: false, reason: 'received' })
  await seRetracter(page)
  await expect(page.getByText('Votre rétractation est déjà reçue')).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Supprimer définitivement' })).toBeVisible()
  expect(envois(api)).toEqual([])
})

test('un double clic n’envoie qu’une rétractation', async ({ page, api }) => {
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Me rétracter et être remboursé, puis supprimer mon compte' }).check({ force: true })
  await page.getByLabel('Nom et prénom').fill('Camille Martin')
  await page.getByLabel('E-mail pour recevoir l’accusé de réception').fill('camille@exemple.fr')
  await page.getByRole('button', { name: 'Confirmer la rétractation et supprimer mon compte' }).dblclick()
  await expect(page.getByText('Votre compte est supprimé')).toBeVisible()
  expect(envois(api)).toEqual([`POST ${RETRACTATION}`, 'DELETE /key/me'])
})

for (const [cas, etat] of [['pendant l’essai', { ...CONTRAT, refundable: 0 }], ['si l’abonnement ne peut pas être vérifié', null]] as const) {
  test(`sans montant à rendre, l’écran reste simple (${cas})`, async ({ page, api }) => {
    void api
    await repondre(page, 'GET', RETRACTATION, etat ? 200 : 502, etat ?? { detail: 'Indisponible' })
    await ouvrir(page)
    await expect(page.getByRole('button', { name: 'Supprimer définitivement' })).toBeVisible()
    await expect(page.getByRole('radio')).toHaveCount(0)
    await expect(page.locator('.leave-confirm').getByRole('link', { name: 'Demander ma rétractation' })).toBeVisible()
  })
}

test('le choix existe aussi en anglais', async ({ page, api, pageErrors }) => {
  void api
  await ouvrir(page, 'en')
  await page.getByRole('radio', { name: 'Withdraw and get a refund, then delete my account' }).check({ force: true })
  await expect(page.getByRole('button', { name: 'Confirm withdrawal and delete my account' })).toBeVisible()
  await page.getByRole('radio', { name: 'Delete without a refund' }).check({ force: true })
  await expect(page.getByRole('button', { name: 'Delete permanently' })).toBeVisible()
  await expect(page.locator('.leave-confirm')).not.toContainText(/remboursement|rétract/)
  expect(pageErrors).toEqual([])
})

for (const statut of ['canceled', 'unpaid', null]) {
  test(`un compte sans abonnement payé peut toujours être supprimé (${statut ?? 'jamais abonné'})`, async ({ page, api }) => {
    await page.route(url => url.pathname === '/key/me', route => route.request().method() === 'GET' ? route.fulfill({ status: 402, json: { detail: 'PAYMENT_REQUIRED' }, headers: CORS }) : route.fallback())
    await repondre(page, 'GET', '/billing/status', 200, { open: true, subscription_status: statut, period_end: null, can_manage: statut !== null, publishable_key: 'pk_test_veilix' })
    await repondre(page, 'GET', RETRACTATION, 200, RIEN)
    await signIn(page)
    await page.goto('/pricing?paiement=requis')
    await page.getByRole('link', { name: 'Supprimer mon compte' }).click()
    await expect(page).toHaveURL(/onglet=donnees/)
    await page.getByRole('button', { name: 'Supprimer mon compte et mes données' }).click()
    await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
    await expect(page).toHaveURL(/\/$/)
    expect(envois(api)).toEqual(['DELETE /key/me'])
  })
}

const AUTRE_CLE = 'b7e1d4c8a2f6493e8d0c5b1a9f3e7d62'

async function changerDeCle(page: Page) {
  await page.evaluate(keyId => new Promise<void>((resolve, reject) => {
    const ouverture = indexedDB.open('veilix', 1)
    ouverture.onerror = () => reject(ouverture.error)
    ouverture.onsuccess = () => {
      const tx = ouverture.result.transaction('identity', 'readwrite')
      tx.objectStore('identity').put({ keyId, createdAt: Date.now() }, 'current')
      tx.oncomplete = () => {
        const canal = new BroadcastChannel('veilix-identity')
        canal.postMessage({ keyId, tab: 'autre' })
        canal.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    }
  }), AUTRE_CLE)
}

async function retenir(page: Page, methode = 'POST', chemin = RETRACTATION) {
  let liberer = () => {}
  const attente = new Promise<void>(resolve => { liberer = resolve })
  await page.route(url => url.pathname === chemin, async route => {
    if (route.request().method() === methode) await attente
    await route.fallback()
  })
  return liberer
}

test('la suppression vise le compte affiché, même si une autre clé est ouverte pendant l’envoi', async ({ page, api }) => {
  void api
  const liberer = await retenir(page)
  const cles: string[] = []
  page.on('request', requete => { if (requete.method() === 'DELETE') cles.push(requete.headers()['x-veilix-key-id']) })
  await ouvrir(page)
  const envoi = page.waitForRequest(requete => requete.method() === 'POST' && requete.url().endsWith(RETRACTATION))
  await seRetracter(page)
  await envoi
  await changerDeCle(page)
  liberer()
  await expect(page.getByRole('heading', { name: 'Votre compte est supprimé' })).toBeVisible()
  await expect(page.locator('main')).toContainText('camille@exemple.fr')
  expect(cles).toEqual([SAMPLE_KEY_ID])
  expect((await storedKeyIds(page)).indexedDb).toBe(AUTRE_CLE)
})

test('les onglets attendent la fin de l’envoi', async ({ page, api }) => {
  const liberer = await retenir(page)
  await ouvrir(page)
  await seRetracter(page)
  for (const onglet of await page.getByRole('tab').all()) await expect(onglet).toBeDisabled()
  await expect(page.getByRole('tab', { name: 'Données et compte' })).toHaveAttribute('aria-selected', 'true')
  liberer()
  await expect(page.getByRole('heading', { name: 'Votre compte est supprimé' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Télécharger l’accusé' })).toBeVisible()
  expect(envois(api)).toEqual([`POST ${RETRACTATION}`, 'DELETE /key/me'])
})

for (const raison of ['none', 'ended']) {
  test(`après une réponse perdue, un remboursement déjà fait est annoncé (${raison})`, async ({ page, api }) => {
    await repondre(page, 'POST', RETRACTATION, 409, { detail: 'Terminé' })
    await ouvrir(page)
    await expect(page.getByRole('radio')).toHaveCount(2)
    await repondre(page, 'GET', RETRACTATION, 200, { eligible: false, reason: raison })
    await seRetracter(page)
    await expect(page.getByText('Cet abonnement est déjà terminé')).toBeVisible()
    await expect(page.locator('.leave-confirm')).not.toContainText('sans remboursement')
    await expect(page.locator('.leave-confirm')).toBeFocused()
    expect(envois(api)).toEqual([])
  })
}

test('un délai fini entre-temps est expliqué', async ({ page, api }) => {
  void api
  await repondre(page, 'POST', RETRACTATION, 409, { detail: 'Délai terminé' })
  await ouvrir(page)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await repondre(page, 'GET', RETRACTATION, 200, { ...CONTRAT, eligible: false, reason: 'expired', refundable: 0 })
  await seRetracter(page)
  await expect(page.getByText('Cette rétractation n’est plus possible')).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
})

test('une suppression dont la réponse se perd se termine au nouvel essai', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', RETRACTATION, 200, RIEN)
  let essais = 0
  await page.route(url => url.pathname === '/key/me', route => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    essais += 1
    return essais === 1 ? route.abort() : route.fulfill({ status: 401, json: { detail: 'Unauthorized' }, headers: CORS })
  })
  await ouvrir(page)
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('La réponse n’est pas arrivée\u00a0: votre compte est peut-être déjà supprimé.')).toBeVisible()
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page).toHaveURL(/\/$/)
  expect((await storedKeyIds(page)).indexedDb).toBeNull()
})

test('le clavier suit l’ouverture et l’annulation', async ({ page, api }) => {
  void api
  await ouvrir(page)
  await expect(page.locator('.leave-confirm')).toBeFocused()
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('button', { name: 'Supprimer mon compte et mes données' })).toBeFocused()
})

test('un envoi refusé reste expliqué si une autre clé est ouverte entre-temps', async ({ page, api }) => {
  await repondre(page, 'POST', RETRACTATION, 502, { detail: 'Indisponible' })
  const liberer = await retenir(page)
  await ouvrir(page)
  const envoi = page.waitForRequest(requete => requete.method() === 'POST' && requete.url().endsWith(RETRACTATION))
  await seRetracter(page)
  await envoi
  await changerDeCle(page)
  liberer()
  await expect(page.getByRole('heading', { name: 'Suppression non terminée' })).toBeFocused()
  await expect(page.locator('main')).toContainText('Votre demande n’a pas été envoyée')
  await expect(page.locator('main')).toContainText('rouvrez ce compte avec sa clé')
  expect(envois(api)).toEqual([])
  await page.getByRole('main').getByRole('link', { name: 'Retour à l’accueil' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('une suppression refusée reste expliquée si une autre clé est ouverte entre-temps', async ({ page, api }) => {
  await repondre(page, 'DELETE', '/key/me', 502, { detail: 'Indisponible' })
  const liberer = await retenir(page, 'DELETE', '/key/me')
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Supprimer sans remboursement' }).check({ force: true })
  const envoi = page.waitForRequest(requete => requete.method() === 'DELETE')
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await envoi
  await changerDeCle(page)
  liberer()
  await expect(page.getByRole('heading', { name: 'Suppression non terminée' })).toBeVisible()
  await expect(page.locator('main')).toContainText('notre prestataire de paiement ne répond pas')
  expect(envois(api)).toEqual([])
  expect((await storedKeyIds(page)).indexedDb).toBe(AUTRE_CLE)
})

test('l’état relu après un refus est celui du compte affiché', async ({ page, api }) => {
  void api
  await repondre(page, 'POST', RETRACTATION, 409, { detail: 'Déjà reçue' })
  const liberer = await retenir(page)
  await ouvrir(page)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await repondre(page, 'GET', RETRACTATION, 200, { eligible: false, reason: 'received' })
  const envoi = page.waitForRequest(requete => requete.method() === 'POST' && requete.url().endsWith(RETRACTATION))
  await seRetracter(page)
  await envoi
  const lectures: string[] = []
  page.on('request', requete => { if (requete.method() === 'GET' && requete.url().endsWith(RETRACTATION)) lectures.push(requete.headers()['x-veilix-key-id']) })
  await changerDeCle(page)
  liberer()
  await expect(page.locator('main')).toContainText('Votre rétractation est déjà reçue')
  expect(lectures).toEqual([SAMPLE_KEY_ID])
})

test('un accusé reçu puis une autre clé ouverte rappellent que le compte existe encore', async ({ page, api }) => {
  await repondre(page, 'POST', RETRACTATION, 200, { ...FAIT, status: 'received', refunded: 0 })
  await ouvrir(page)
  await seRetracter(page)
  await expect(page.getByText('Votre rétractation est reçue')).toBeVisible()
  await changerDeCle(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Accusé de réception' })).toBeVisible()
  await expect(page.locator('main')).toContainText('Votre compte n’est pas encore supprimé.')
  await expect(page.locator('main')).toContainText('rouvrez ce compte avec sa clé')
  await expect(page.getByRole('button', { name: 'Télécharger l’accusé' })).toBeVisible()
  expect(envois(api).filter(envoi => envoi.startsWith('DELETE'))).toEqual([])
})

test('un abonnement déjà arrêté garde l’accusé à l’écran', async ({ page, api }) => {
  await page.route(url => url.pathname === '/key/me', route => route.request().method() === 'GET' ? route.fulfill({ status: 402, json: { detail: 'PAYMENT_REQUIRED' }, headers: CORS }) : route.fallback())
  await repondre(page, 'GET', '/billing/status', 200, { open: true, subscription_status: 'canceled', period_end: null, can_manage: true, publishable_key: 'pk_test_veilix' })
  await repondre(page, 'POST', RETRACTATION, 200, { ...FAIT, status: 'received', refunded: 0 })
  await ouvrir(page)
  await seRetracter(page)
  await expect(page.getByText('Votre rétractation est reçue')).toBeVisible()
  for (const onglet of await page.getByRole('tab').all()) await expect(onglet).toBeDisabled()
  await expect(page).toHaveURL(/settings/)
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByRole('heading', { name: 'Votre compte est supprimé' })).toBeVisible()
  expect(envois(api).filter(envoi => envoi.startsWith('DELETE'))).toEqual(['DELETE /key/me'])
})

test('l’attente de la suppression ne recouvre pas le texte du bouton', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', RETRACTATION, 200, RIEN)
  const liberer = await retenir(page, 'DELETE', '/key/me')
  await ouvrir(page)
  const bouton = page.getByRole('button', { name: 'Supprimer définitivement' })
  await bouton.click()
  await expect(bouton).toHaveAttribute('data-state', 'pending')
  const texte = (await bouton.locator('.vx-delete__text').boundingBox())!
  const attente = (await bouton.locator('.vx-delete__spinner').boundingBox())!
  expect(attente.x + attente.width).toBeLessThanOrEqual(texte.x)
  liberer()
  await expect(page).toHaveURL(/\/$/)
})

test('annuler après un échec efface l’erreur', async ({ page, api }) => {
  void api
  await repondre(page, 'DELETE', '/key/me', 502, { detail: 'Indisponible' })
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Supprimer sans remboursement' }).check({ force: true })
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('notre prestataire de paiement ne répond pas')).toBeVisible()
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('button', { name: 'Supprimer mon compte et mes données' })).toBeVisible()
  await expect(page.getByText('notre prestataire de paiement ne répond pas')).toHaveCount(0)
})

const SANS_VERIFICATION = 'Nous n’avons pas pu vérifier si un remboursement est possible'
const CLE_SANS_COMPTE = 'Cette clé n’ouvre plus de compte'

for (const [langue, texte, bouton] of [['fr', SANS_VERIFICATION, 'Réessayer'], ['en', 'We could not check whether a refund is possible', 'Try again']] as const) {
  test(`un remboursement non vérifié est annoncé et peut être vérifié à nouveau (${langue})`, async ({ page, api }) => {
    await repondre(page, 'GET', RETRACTATION, 429, { detail: 'Trop de demandes' }, 1)
    await ouvrir(page, langue)
    const panneau = page.locator('.leave-confirm')
    await expect(panneau).toContainText(texte)
    await expect(panneau.getByRole('button', { name: langue === 'fr' ? 'Supprimer définitivement' : 'Delete permanently' })).toBeVisible()
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0)
    await panneau.getByRole('button', { name: bouton }).click()
    await expect(panneau.getByRole('radio')).toHaveCount(2)
    await expect(panneau).not.toContainText(texte)
    await expect(panneau).toBeFocused()
    expect(envois(api)).toEqual([])
  })
}

test('une vérification sans réponse au bout de dix secondes laisse la main', async ({ page, api }) => {
  void api
  await page.clock.install()
  const liberer = await retenir(page, 'GET')
  await ouvrir(page)
  await page.clock.runFor(9_000)
  await expect(page.locator('.leave-confirm')).toHaveCount(0)
  await page.clock.runFor(1_500)
  await expect(page.locator('.leave-confirm')).toContainText(SANS_VERIFICATION)
  liberer()
})

test('avant l’ouverture des paiements, la suppression reste simple', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', RETRACTATION, 503, { detail: 'Le paiement en ligne n’est pas encore ouvert.' })
  await repondre(page, 'GET', '/billing/status', 200, { open: false, subscription_status: null, period_end: null, can_manage: false, publishable_key: null })
  await ouvrir(page)
  await expect(page.locator('.leave-confirm')).toContainText('Si vous avez un abonnement')
  await expect(page.locator('.leave-confirm')).not.toContainText(SANS_VERIFICATION)
})

test('un serveur occupé après l’ouverture des paiements n’est pas pris pour une absence d’abonnement', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', RETRACTATION, 503, { detail: 'SERVER_BUSY' })
  await ouvrir(page)
  await expect(page.locator('.leave-confirm')).toContainText(SANS_VERIFICATION)
})

test('un compte déjà supprimé dans un autre onglet n’est pas présenté comme encore ouvert', async ({ page, api }) => {
  await repondre(page, 'DELETE', '/key/me', 401, { detail: 'Unauthorized' })
  const liberer = await retenir(page, 'DELETE', '/key/me')
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Supprimer sans remboursement' }).check({ force: true })
  const envoi = page.waitForRequest(requete => requete.method() === 'DELETE')
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await envoi
  await changerDeCle(page)
  liberer()
  await expect(page.getByRole('heading', { level: 1, name: CLE_SANS_COMPTE })).toBeFocused()
  await expect(page.locator('main')).toContainText('Le compte a été supprimé, par exemple dans un autre onglet, ou sa clé a été remplacée.')
  await expect(page.locator('main')).not.toContainText('rouvrez ce compte avec sa clé')
  await expect(page.locator('main')).not.toContainText('Votre compte est supprimé')
  expect(envois(api)).toEqual([])
})

test('l’explication reste à l’écran si la réponse arrive avant la lecture de la nouvelle clé', async ({ page, api }) => {
  void api
  await repondre(page, 'DELETE', '/key/me', 401, { detail: 'Unauthorized' })
  const liberer = await retenir(page, 'DELETE', '/key/me')
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Supprimer sans remboursement' }).check({ force: true })
  const envoi = page.waitForRequest(requete => requete.method() === 'DELETE')
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await envoi
  await page.evaluate(() => {
    const lire = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (cle) {
      const demande = lire.call(this, cle)
      let rappel: ((evenement: Event) => void) | null = null
      demande.addEventListener('success', evenement => setTimeout(() => rappel?.call(demande, evenement), 1500))
      Object.defineProperty(demande, 'onsuccess', { set: valeur => { rappel = valeur }, get: () => rappel })
      return demande
    }
  })
  await changerDeCle(page)
  liberer()
  const titre = page.getByRole('heading', { level: 1, name: CLE_SANS_COMPTE })
  await expect(titre).toBeVisible()
  await page.waitForTimeout(3000)
  await expect(titre).toBeVisible()
})

test('une rétractation envoyée avec une clé qui n’ouvre plus de compte est expliquée', async ({ page, api }) => {
  await repondre(page, 'POST', RETRACTATION, 401, { detail: 'Unauthorized' })
  await ouvrir(page)
  await seRetracter(page)
  await expect(page.locator('main')).toContainText(CLE_SANS_COMPTE)
  await expect(page.locator('main')).not.toContainText('La réponse n’est pas arrivée')
  expect(envois(api)).toEqual([])
})

test('un remboursement accepté puis une clé sans compte gardent l’accusé', async ({ page, api }) => {
  void api
  await repondre(page, 'DELETE', '/key/me', 401, { detail: 'Unauthorized' })
  const liberer = await retenir(page, 'DELETE', '/key/me')
  await ouvrir(page)
  const envoi = page.waitForRequest(requete => requete.method() === 'DELETE')
  await seRetracter(page)
  await envoi
  await changerDeCle(page)
  liberer()
  await expect(page.getByRole('heading', { level: 1, name: CLE_SANS_COMPTE })).toBeVisible()
  await expect(page.locator('main')).toContainText('camille@exemple.fr')
  await expect(page.getByRole('button', { name: 'Télécharger l’accusé' })).toBeVisible()
})

test('une clé sans compte est annoncée dès l’ouverture, sans proposer de réessayer', async ({ page, api }) => {
  await repondre(page, 'GET', RETRACTATION, 401, { detail: 'Unauthorized' })
  await ouvrir(page)
  await expect(page.getByRole('alert').filter({ hasText: CLE_SANS_COMPTE })).toBeVisible()
  await expect(page.locator('main')).not.toContainText(SANS_VERIFICATION)
  await expect(page.getByRole('button', { name: 'Supprimer définitivement' })).toHaveCount(0)
  expect(envois(api)).toEqual([])
})

test('un refus suivi d’une vérification impossible propose de réessayer', async ({ page, api }) => {
  void api
  await repondre(page, 'POST', RETRACTATION, 409, { detail: 'Déjà reçue' })
  await ouvrir(page)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await repondre(page, 'GET', RETRACTATION, 200, { eligible: false, reason: 'received' })
  await repondre(page, 'GET', RETRACTATION, 502, { detail: 'Indisponible' }, 1)
  await seRetracter(page)
  await expect(page.locator('.leave-confirm')).toContainText(SANS_VERIFICATION)
  await expect(page.locator('.leave-confirm')).not.toContainText('n’est plus possible')
  await page.locator('.leave-confirm').getByRole('button', { name: 'Réessayer' }).click()
  await expect(page.locator('.leave-confirm')).toContainText('Votre rétractation est déjà reçue')
})

for (const statut of [409, 429]) {
  test(`après un refus (${statut}), une clé sans compte n’annonce pas une suppression réussie`, async ({ page, api }) => {
    void api
    await repondre(page, 'GET', RETRACTATION, 200, RIEN)
    await repondre(page, 'DELETE', '/key/me', 401, { detail: 'Unauthorized' })
    await repondre(page, 'DELETE', '/key/me', statut, { detail: 'Refus du serveur' }, 1)
    await ouvrir(page)
    await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
    await expect(page.getByText('Refus du serveur')).toBeVisible()
    await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
    await expect(page.locator('main')).toContainText(CLE_SANS_COMPTE)
    await expect(page).toHaveURL(/settings/)
  })
}

test('deux validations immédiates du formulaire n’envoient qu’une rétractation', async ({ page, api }) => {
  await ouvrir(page)
  await page.getByRole('radio', { name: 'Me rétracter et être remboursé, puis supprimer mon compte' }).check({ force: true })
  await page.getByLabel('Nom et prénom').fill('Camille Martin')
  await page.getByLabel('E-mail pour recevoir l’accusé de réception').fill('camille@exemple.fr')
  await page.locator('.leave-confirm__form').evaluate((formulaire: HTMLFormElement) => { formulaire.requestSubmit(); formulaire.requestSubmit() })
  await expect(page.getByText('Votre compte est supprimé')).toBeVisible()
  expect(envois(api)).toEqual([`POST ${RETRACTATION}`, 'DELETE /key/me'])
})

test('hors délai, aucun choix de remboursement n’est proposé', async ({ page, api }) => {
  void api
  await repondre(page, 'GET', RETRACTATION, 200, { ...CONTRAT, eligible: false, reason: 'expired' })
  await ouvrir(page)
  await expect(page.getByRole('button', { name: 'Supprimer définitivement' })).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
})

test('pendant l’envoi, le choix, l’annulation et l’onglet restent en place', async ({ page, api }) => {
  void api
  const liberer = await retenir(page)
  await ouvrir(page)
  const envoi = page.waitForRequest(requete => requete.method() === 'POST' && requete.url().endsWith(RETRACTATION))
  await seRetracter(page)
  await envoi
  for (const option of await page.getByRole('radio').all()) await expect(option).toBeDisabled()
  await expect(page.locator('.leave-confirm').getByRole('button', { name: 'Annuler' })).toBeDisabled()
  await page.evaluate(() => window.history.pushState(null, '', '/settings?onglet=boites'))
  await expect(page).toHaveURL(/onglet=boites/)
  await page.waitForTimeout(300)
  await expect(page.locator('.leave-confirm')).toBeVisible()
  liberer()
  await expect(page.getByRole('heading', { name: 'Votre compte est supprimé' })).toBeVisible()
})

test('sur un appareil partagé, l’accusé disparaît après l’inactivité', async ({ page, api }) => {
  void api
  await page.clock.install()
  await repondre(page, 'POST', RETRACTATION, 200, { ...FAIT, status: 'received', refunded: 0 })
  await signInShared(page)
  await page.goto('/settings?onglet=donnees')
  await page.getByRole('button', { name: 'Supprimer mon compte et mes données' }).click()
  await seRetracter(page)
  await expect(page.getByText('camille@exemple.fr').first()).toBeVisible()
  await page.clock.fastForward(15 * 60 * 1000)
  await page.clock.fastForward(31 * 1000)
  await expect(page.getByRole('heading', { name: 'Session expirée' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText('camille@exemple.fr')
  await expect(page.locator('body')).not.toContainText('Camille Martin')
})

test('un compte sans accès arrive directement sur l’onglet de ses données', async ({ page, api }) => {
  void api
  await page.route(url => url.pathname === '/key/me', route => route.request().method() === 'GET' ? route.fulfill({ status: 402, json: { detail: 'PAYMENT_REQUIRED' }, headers: CORS }) : route.fallback())
  await signIn(page)
  const refus = page.waitForResponse(reponse => reponse.url().endsWith('/key/me') && reponse.status() === 402)
  await page.goto('/settings?onglet=donnees')
  await refus
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(/settings\?onglet=donnees/)
  await expect(page.getByRole('button', { name: 'Supprimer mon compte et mes données' })).toBeVisible()
})
