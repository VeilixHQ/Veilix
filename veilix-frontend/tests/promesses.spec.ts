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
