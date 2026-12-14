import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from './fixtures'
import { PT } from '../lib/translations-pages'

const ROOT = join(__dirname, '..', '..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

async function mainText(page: import('@playwright/test').Page, path: string) {
  await page.goto(path)
  return (await page.locator('main').textContent()) ?? ''
}

test('la politique de confidentialité décrit le stockage local des deux modes d’appareil', () => {
  const fr = PT.fr.confidentialite.sections.find(section => section.title.startsWith('9.'))?.content ?? ''
  const en = PT.en.confidentialite.sections.find(section => section.title.startsWith('9.'))?.content ?? ''
  expect(fr).toContain('appareil déclaré personnel')
  expect(fr).toContain('appareil déclaré partagé')
  expect(fr).toContain('15 minutes')
  expect(fr).not.toMatch(/disparaissent lorsque vous vous déconnectez, fermez l'onglet/)
  expect(en).toContain('device marked as personal')
  expect(en).toContain('device marked as shared')
  expect(en).toContain('15 minutes')
})

test('aucun texte n’annonce une mesure d’audience que le site ne fait pas', () => {
  const all = JSON.stringify(PT)
  expect(all).not.toMatch(/mesure d.audience (des pages publiques est )?anonyme/i)
  expect(all).not.toMatch(/audience measurement on public pages/i)
  expect(all).not.toMatch(/anonymous audience measurement/i)
})

test('les journaux techniques sont décrits exactement', () => {
  const texts = [JSON.stringify(PT), read('README.md'), read('README.en.md'), read('veilix-frontend/app/transparence/page.tsx')].join('\n')
  expect(texts).not.toMatch(/seules les erreurs techniques sont enregistrées/)
  expect(texts).not.toMatch(/n'enregistre que les erreurs techniques/)
  expect(texts).not.toMatch(/only (records )?technical errors( are recorded)?/)
  expect(read('README.md')).toContain('ne contiennent ni adresse e-mail, ni adresse IP, ni contenu')
  expect(read('README.en.md')).toContain('contain no email address, no IP address and no content')
})

test('la date de dernière activité n’est plus annoncée', async ({ page, api }) => {
  void api
  expect(JSON.stringify(PT)).not.toMatch(/dernière utilisation|last used\. To forward/)
  const text = await mainText(page, '/transparence')
  expect(text).not.toContain('dernière activité')
})

test('la page Transparence décrit exactement ce que permet une copie du disque', async ({ page, api }) => {
  void api
  const text = await mainText(page, '/transparence')
  expect(text).not.toContain('Un vol du disque')
  expect(text).toContain("Une copie de la base de données ou d'une sauvegarde ne suffit donc pas à lire les adresses")
  expect(text).toContain('image complète de son disque')
  expect(text).toContain('contrôle le serveur en fonctionnement')
})

test('la page Transparence liste la clé PGP chiffrée et l’état de délivrabilité', async ({ page, api }) => {
  void api
  await page.goto('/transparence')
  const pgp = page.locator('#donnees ~ * tr', { hasText: 'Clé PGP publique' })
  await expect(pgp).toContainText('Chiffrées (AES-256-GCM) avec la clé de votre compte')
  const delivery = page.locator('#donnees ~ * tr', { hasText: 'État de délivrabilité' })
  await expect(delivery).toContainText('Empreinte HMAC')
  await expect(delivery).toContainText('suppression du compte')
})

test('l’adresse de contact demandée pendant la bêta est annoncée partout', async ({ page, api }) => {
  void api
  test.skip(!read('Backend/app/services/access_service.py').includes("L'adresse de contact est obligatoire"), 'adresse de contact facultative')
  expect(read('README.md')).toContain('Pendant la bêta, une adresse de contact est demandée')
  expect(read('README.en.md')).toContain('During the beta, a contact address is requested')
  await page.goto('/')
  const description = await page.locator('meta[name="description"]').getAttribute('content')
  expect(description).toContain('Adresse de contact demandée en bêta')
  expect(description).not.toContain('Sans e-mail ni mot de passe')
})

test('l’absence d’e-mail ne vise que la connexion', () => {
  const texts = [
    'veilix-frontend/lib/translations-home.ts',
    'veilix-frontend/lib/translations.ts',
    'veilix-frontend/lib/translations-pages.ts',
    'veilix-frontend/app/a-propos/page.tsx',
    'veilix-frontend/app/layout.tsx',
  ].map(read).join('\n')
  expect(texts).not.toMatch(/ni e.?mail ni mot de passe/i)
  expect(texts).not.toMatch(/aucun e.?mail ni mot de passe/i)
  expect(texts).not.toMatch(/pas d.e.?mail ni de mot de passe/i)
  expect(texts).not.toMatch(/no e.?mail(,| or) (no )?password/i)
  expect(texts).not.toMatch(/ask for an email or a password/i)
  expect(texts).not.toMatch(/aucune inscription requise|no sign-up required/i)
  expect(texts).toContain('Ni e‑mail de connexion ni mot de passe')
  expect(texts).toContain('No login email, no password')
})

test('la page Transparence liste les plaintes sur les réponses et les alias supprimés', async ({ page, api }) => {
  void api
  await page.goto('/transparence')
  const complaints = page.locator('#donnees ~ * tr', { hasText: 'Domaines qui signalent vos réponses' })
  await expect(complaints).toContainText('Empreinte HMAC du domaine du correspondant')
  await expect(complaints).toContainText('suppression du compte')
  const deleted = page.locator('#donnees ~ * tr', { hasText: 'Alias supprimés d’un domaine personnalisé' })
  await expect(deleted).toContainText("Empreinte HMAC de l'adresse de l'alias")
  await expect(deleted).toContainText('suppression du domaine ou du compte')
  await expect(page.locator('#controle ~ ul').first()).toContainText('effacée avec le domaine ou le compte')
  const privacy = (lang: 'fr' | 'en', prefix: string) => PT[lang].confidentialite.sections.find(section => section.title.startsWith(prefix))?.content ?? ''
  expect(privacy('fr', '3.')).toContain('empreinte de chaque alias supprimé')
  expect(privacy('fr', '7.')).toContain('effacées avec le domaine ou le compte')
  expect(privacy('en', '3.')).toContain('fingerprint of each deleted alias')
  expect(privacy('en', '7.')).toContain('erased with the domain or the account')
})

test('les sauvegardes sont décrites telles qu’elles sont faites : toutes les heures, 14 jours au plus', async ({ page, api }) => {
  void api
  const sources = [
    'README.md',
    'README.en.md',
    'veilix-frontend/app/transparence/page.tsx',
    'veilix-frontend/app/feuille-de-route/page.tsx',
    'veilix-frontend/app/conditions-utilisation/page.tsx',
    'veilix-frontend/app/faits-verifies/page.tsx',
    'veilix-frontend/lib/translations-pages.ts',
    'veilix-frontend/public/llms.txt',
  ].map(read).join('\n')
  expect(sources).not.toMatch(/chaque nuit|nocturne|nightly|every night/i)
  expect(sources).not.toMatch(/suppression est imm[ée]diate et d[ée]finitive|deletion is immediate and permanent/i)
  expect(read('README.md')).toContain('toutes les heures')
  expect(read('README.md')).toContain('14 jours au plus')
  expect(read('README.en.md')).toContain('every hour')
  expect(read('README.en.md')).toContain('14 days at most')

  for (const path of ['/transparence', '/feuille-de-route', '/confidentialite', '/conditions-utilisation']) {
    const text = await mainText(page, path)
    expect(text, path).not.toMatch(/chaque nuit|nocturne/i)
    expect(text, path).toContain('14 jours')
  }
  const transparence = await mainText(page, '/transparence')
  expect(transparence).toContain('toutes les heures')
  expect(transparence).toContain('file d’attente')
  const backups = page.locator('#donnees + * tr', { hasText: 'Sauvegardes chiffrées' })
  await expect(backups).toContainText('toutes les heures')
  await expect(backups).toContainText('14 jours au plus')

  const retention = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(section => section.title.startsWith('7.'))?.content ?? ''
  const hosting = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(section => section.title.startsWith('6.'))?.content ?? ''
  expect(retention('fr')).toContain('au plus tard 14 jours après')
  expect(retention('en')).toContain('at most 14 days later')
  expect(hosting('fr')).toContain('toutes les heures')
  expect(hosting('fr')).toContain('en attente de remise')
  expect(hosting('en')).toContain('every hour')
  expect(hosting('en')).toContain('awaiting delivery')
})

test('la page Transparence dit ce que le serveur garde des clés API', async ({ page, api }) => {
  void api
  test.skip(!read('Backend/app/services/api_token_service.py').includes('prefix=token[:12]'), 'préfixe des clés API non conservé')
  await page.goto('/transparence')
  const tokens = page.locator('#donnees + * tr', { hasText: 'Clés API' })
  await expect(tokens).not.toContainText('uniquement')
  await expect(tokens).toContainText('Empreinte SHA-256')
  await expect(tokens).toContainText('12 premiers caractères')
})

test('la page Transparence liste les domaines personnalisés et les libellés des moyens de récupération', async ({ page, api }) => {
  void api
  await page.goto('/transparence')
  const domains = page.locator('#donnees + * tr', { hasText: 'Domaines personnalisés' })
  await expect(domains).toContainText('Nom du domaine en clair')
  await expect(domains).toContainText('Clé DKIM privée chiffrée')
  await expect(domains).toContainText('suppression du domaine ou du compte')
  const labels = page.locator('#donnees + * tr', { hasText: 'Libellés des moyens de récupération' })
  await expect(labels).toContainText('En clair')
  await expect(labels).toContainText('révocation')
})

test('le README décrit quand chaque suite de tests tourne', () => {
  test.skip(!read('.github/workflows/frontend.yml').includes("- 'veilix-frontend/**'"), 'suite du site lancée à chaque push')
  expect(read('README.md')).not.toContain('Ces trois suites tournent sur GitHub Actions à chaque push')
  expect(read('README.en.md')).not.toContain('All three suites run on GitHub Actions on every push')
  expect(read('README.md')).toContain('qui modifient `veilix-frontend/`')
  expect(read('README.en.md')).toContain('that change `veilix-frontend/`')
})

test('la file d’attente et les empreintes gardées après une suppression pour plaintes sont annoncées', async ({ page, api }) => {
  void api
  const text = await mainText(page, '/transparence')
  expect(text).not.toContain('3 jours au plus')
  expect(text).toContain('2 jours au plus')
  const kept = page.locator('#donnees + * tr', { hasText: 'Destinations d’un compte suspendu pour plaintes' })
  await expect(kept).toContainText('Empreinte HMAC')
  await expect(kept).toContainText('suppression de compte')
  await expect(kept).toContainText('Sans limite, effaçable sur demande')
  const retention = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(section => section.title.startsWith('7.'))?.content ?? ''
  expect(retention('fr')).toContain('suspendu pour plaintes')
  expect(retention('fr')).toContain('empreinte HMAC de ses adresses de destination')
  expect(retention('en')).toContain('suspended for complaints')
  expect(retention('en')).toContain('HMAC fingerprint of its destination addresses')
})

test('le README donne Stalwart comme fournisseur d’e-mail par défaut', () => {
  expect(read('README.md')).not.toContain('reste la valeur par défaut')
  expect(read('README.en.md')).not.toContain('stays the default')
  expect(read('README.md')).toContain('`stalwart` par défaut')
  expect(read('README.en.md')).toContain('`stalwart` by default')
})
