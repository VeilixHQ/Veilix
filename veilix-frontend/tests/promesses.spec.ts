import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from './fixtures'
import { plainText } from '../lib/markdown-text'
import { PT } from '../lib/translations-pages'
import { HOME } from '../lib/translations-home'
import { APP } from '../lib/translations-app'
import { ALIAS_EMAIL_ANONYME } from '../lib/content/alias-email-anonyme'
import { ANTI_ABUSE } from '../lib/content/politique-anti-abus'
import { TRANSPARENCE } from '../lib/content/transparence'
import CONDITIONS from '../app/conditions-utilisation/conditions.json'
import { FAQS } from '../lib/pricing-faq'

const ROOT = join(__dirname, '..', '..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8').replace(/\\u00a0|&nbsp;/g, '\u00a0')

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
  const texts = [JSON.stringify(PT), read('README.md'), read('README.en.md'), read('veilix-frontend/lib/content/transparence.tsx')].join('\n')
  expect(texts).not.toMatch(/seules les erreurs techniques sont enregistrées/)
  expect(texts).not.toMatch(/n'enregistre que les erreurs techniques/)
  expect(texts).not.toMatch(/only (records )?technical errors( are recorded)?/)
  expect(read('README.md')).toContain('sans contenu ni adresse IP, et masquent les adresses e-mail')
  expect(read('README.en.md')).toContain('with no content and no IP address, and mask email addresses')
  expect(read('Backend/app/main.py')).toContain('logging.getLogger("uvicorn.access").disabled = True')
  const caddy = read('deploy/edge/Caddyfile')
  expect(caddy).toMatch(/log default \{\s+level ERROR/)
  expect(caddy).toContain('request>remote_ip delete')
  expect(caddy).toContain('request>client_ip delete')
  const journald = read('deploy/host/journald.conf')
  const days = (key: string) => Number(journald.match(new RegExp(`^${key}=(\\d+)day$`, 'm'))?.[1] ?? Infinity)
  expect(days('MaxRetentionSec') + days('MaxFileSec')).toBeLessThanOrEqual(7)
  expect(read('README.md')).toContain('Tous ces journaux sont effacés après 7 jours au plus')
  expect(read('README.en.md')).toContain('All these logs are erased after 7 days at most')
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
  expect(text).toContain('Une copie de la base de données ou d’une sauvegarde ne suffit donc pas à lire les adresses')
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
  expect(read('README.md')).toContain("L'adresse de contact est facultative dès la bêta publique.")
  expect(read('README.en.md')).toContain('The contact address is optional from the public beta.')
  await page.goto('/')
  const description = await page.locator('meta[name="description"]').getAttribute('content')
  expect(description).toContain('Adresse de contact facultative dès la bêta publique')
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

test('la page Transparence liste les alias supprimés d’un domaine', async ({ page, api }) => {
  void api
  await page.goto('/transparence')
  const deleted = page.locator('#donnees ~ * tr', { hasText: 'Alias supprimés d’un domaine personnalisé' })
  await expect(deleted).toContainText('Empreinte HMAC de l’adresse de l’alias')
  await expect(deleted).toContainText('suppression du domaine ou du compte')
  await expect(page.locator('#controle ~ ul').first()).toContainText('effacée avec le domaine ou le compte')
  const privacy = (lang: 'fr' | 'en', prefix: string) => PT[lang].confidentialite.sections.find(section => section.title.startsWith(prefix))?.content ?? ''
  expect(privacy('fr', '3.')).toContain('empreinte de chaque alias supprimé')
  expect(privacy('fr', '7.')).toContain('effacées avec le domaine ou le compte')
  expect(privacy('en', '3.')).toContain('fingerprint of each deleted alias')
  expect(privacy('en', '7.')).toContain('erased with the domain or the account')
})

test('les sauvegardes sont décrites telles qu’elles sont faites : toutes les heures, 15 jours au plus', async ({ page, api }) => {
  void api
  const sources = [
    'README.md',
    'README.en.md',
    'veilix-frontend/lib/content/transparence.tsx',
    'veilix-frontend/lib/content/feuille-de-route.tsx',
    'veilix-frontend/app/conditions-utilisation/conditions.json',
    'veilix-frontend/lib/content/faits-verifies.tsx',
    'veilix-frontend/lib/translations-pages.ts',
    'veilix-frontend/public/llms.txt',
  ].map(read).join('\n')
  expect(sources).not.toMatch(/chaque nuit|nocturne|nightly|every night/i)
  expect(sources).not.toMatch(/suppression est imm[ée]diate et d[ée]finitive|deletion is immediate and permanent/i)
  expect(read('README.md')).toContain('toutes les heures')
  expect(read('README.md')).toContain('15 jours au plus')
  expect(read('README.en.md')).toContain('every hour')
  expect(read('README.en.md')).toContain('15 days at most')
  const kept = sources.replace('l’accès est maintenu 14 jours au plus', '')
  expect(kept).not.toMatch(/14 jours au plus|14 days at most|au plus tard 14 jours|at most 14 days/)
  expect(read('deploy/backup/backup.sh')).toContain('retention_days=7')
  expect(read('deploy/README.md')).toContain('7 instantanés conservés')

  for (const path of ['/transparence', '/feuille-de-route', '/confidentialite', '/conditions-utilisation']) {
    const text = await mainText(page, path)
    expect(text, path).not.toMatch(/chaque nuit|nocturne/i)
    expect(text, path).toContain('15 jours')
  }
  const transparence = await mainText(page, '/transparence')
  expect(transparence).toContain('toutes les heures')
  expect(transparence).toContain('file d’attente')
  const backups = page.locator('#donnees + * tr', { hasText: 'Sauvegardes chiffrées' })
  await expect(backups).toContainText('toutes les heures')
  await expect(backups).toContainText('15 jours au plus')
  expect(read('deploy/backup/backup.sh')).toContain('tant que la nouvelle échoue')
  await expect(backups).toContainText('sa dernière copie valable, chiffrée, est gardée jusqu’à la reprise des sauvegardes')
  await page.goto('/en/transparency')
  await expect(page.getByRole('row', { name: /^Encrypted backups/ })).toContainText('its last valid copy, encrypted, is kept until backups resume')
  expect(read('README.md')).toContain("sa dernière copie valable, chiffrée, est gardée jusqu'à la reprise des sauvegardes")
  expect(read('README.en.md')).toContain('its last valid copy, encrypted, is kept until backups resume')
  for (const prefix of ['6.', '7.']) {
    const section = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(item => item.title.startsWith(prefix))?.content ?? ''
    expect(section('fr'), prefix).toContain('gardée jusqu’à la reprise des sauvegardes')
    expect(section('en'), prefix).toContain('kept until backups resume')
  }

  const retention = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(section => section.title.startsWith('7.'))?.content ?? ''
  const hosting = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(section => section.title.startsWith('6.'))?.content ?? ''
  expect(retention('fr')).toContain('au plus tard 15 jours après')
  expect(retention('en')).toContain('at most 15 days later')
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

test('la file d’attente et les empreintes gardées après la suppression d’un compte suspendu sont annoncées', async ({ page, api }) => {
  void api
  const text = await mainText(page, '/transparence')
  expect(text).not.toContain('3 jours au plus')
  expect(text).toContain('2 jours au plus')
  const kept = page.locator('#donnees + * tr', { hasText: 'Destinations d’un compte suspendu pour abus' })
  await expect(kept).toContainText('Empreinte HMAC')
  await expect(kept).toContainText('suppression de compte')
  await expect(kept).toContainText('Sans limite, effaçable sur demande')
  const retention = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(section => section.title.startsWith('7.'))?.content ?? ''
  expect(retention('fr')).toContain('suspendu pour abus')
  expect(retention('fr')).toContain('empreinte HMAC de ses adresses de destination')
  expect(retention('en')).toContain('suspended for abuse')
  expect(retention('en')).toContain('HMAC fingerprint of its destination addresses')
})

test('le README donne Stalwart comme seul serveur d’e-mail', () => {
  expect(read('README.md')).not.toMatch(/mailgun/i)
  expect(read('README.en.md')).not.toMatch(/mailgun/i)
  expect(read('README.md')).toContain('Les e-mails sont reçus par **Stalwart**')
  expect(read('README.en.md')).toContain('Emails are received by **Stalwart**')
})

const PUBLIC_SOURCES = [
  'README.md',
  'README.en.md',
  'veilix-frontend/lib/translations.ts',
  'veilix-frontend/lib/translations-home.ts',
  'veilix-frontend/lib/translations-pages.ts',
  'veilix-frontend/lib/translations-features.ts',
  'veilix-frontend/components/security/EmailFlow.tsx',
  'veilix-frontend/app/layout.tsx',
  'veilix-frontend/lib/content/transparence.tsx',
  'veilix-frontend/lib/content/faits-verifies.tsx',
  'veilix-frontend/lib/content/feuille-de-route.tsx',
  'veilix-frontend/app/alias-email-anonyme/page.tsx',
  'veilix-frontend/app/a-propos/page.tsx',
  'veilix-frontend/app/access/page.tsx',
  'veilix-frontend/app/pricing/page.tsx',
  'veilix-frontend/lib/pricing-faq.ts',
  'veilix-frontend/lib/content/site-pages.ts',
  'veilix-frontend/lib/content/kit-media.tsx',
  'veilix-frontend/lib/content/comparatif.tsx',
  'veilix-frontend/lib/content/politique-anti-abus.tsx',
  'veilix-frontend/app/conditions-utilisation/conditions.json',
  'veilix-frontend/public/llms.txt',
]

test('aucun texte ne promet plus que ce que fait le code', () => {
  const texts = PUBLIC_SOURCES.map(read).join('\n')
  expect(texts).not.toMatch(/z[ée]ro (journal|log)|zero[- ]logs?\b/i)
  expect(texts).not.toMatch(/aucune donn[ée]e (n.est )?(conserv|stock|gard)|no data (is )?(kept|stored)/i)
  expect(texts).not.toMatch(/audit[ée] par un tiers|audit ind[ée]pendant|third[- ]party audit|independently audited/i)
  expect(texts).not.toMatch(/uniquement en m[ée]moire|only in memory|jamais [ée]crit sur (le )?disque|never written to disk/i)
  expect(texts).not.toMatch(/ni exp[ée]diteurs?,|no senders?,/i)
  expect(texts).not.toMatch(/tout ce qui tourne en production|everything that runs in production/i)
  expect(texts).not.toMatch(/sans journal|aucun journal technique|no technical logs/i)
  expect(texts).not.toMatch(/deux compteurs|two counters/i)
})

test('la copie de secours des messages est décrite d’après le code du relais', () => {
  const relay = read('Backend/app/services/relay_service.py')
  const minutes = Number(relay.match(/^COPY_LIFETIME = timedelta\(minutes=(\d+)\)$/m)?.[1])
  expect(minutes).toBe(10)
  expect(relay).toContain('seal_service_bytes')
  expect(relay).toContain('def forget_delivered')
  expect(read('Backend/app/services/smtp_inbound.py')).toContain('forget_delivered')
  expect(read('deploy/backup/backup.sh')).toContain('--exclude-table-data=public.relay_copies')
  expect(read('deploy/host/update-images.sh')).toContain('--exclude-table-data=public.relay_copies')

  const flow = read('veilix-frontend/lib/translations-pages.ts')
  expect(flow).toContain(`relayés, jamais archivés\u00a0: leur copie de secours, chiffrée le temps du transit, est effacée dès la remise, au plus tard après ${minutes} minutes`)
  expect(flow).toContain(`relayed, never archived: their backup copy, encrypted while in transit, is erased once delivered, after ${minutes} minutes at most`)
  expect(read('README.md')).toContain(`effacée dès que la remise est confirmée, au plus tard après ${minutes} minutes, et n'entre jamais dans les sauvegardes`)
  expect(read('README.en.md')).toContain(`erased as soon as delivery is confirmed, after ${minutes} minutes at most, and never goes into backups`)
  const content = (lang: 'fr' | 'en') => PT[lang].confidentialite.sections.find(section => section.title.startsWith('4.'))?.content ?? ''
  expect(content('fr')).toContain(`${minutes} minutes`)
  expect(content('en')).toContain(`${minutes} minutes`)
})

test('les expéditeurs gardés pour la réponse n’ont aucune date, comme dans le schéma', () => {
  const migration = read('Backend/migrations/versions/0039_donnees_minimisation.py')
  const upgrade = migration.slice(migration.indexOf('def upgrade'), migration.indexOf('def downgrade'))
  expect(upgrade).toContain('op.drop_column("reply_routes", "created_at")')
  expect(upgrade).toContain('op.drop_column("alias_senders", "first_seen_at")')
  for (const model of ['Backend/app/models/reply_route.py', 'Backend/app/models/alias_sender.py']) {
    const dated = read(model).split('\n').filter(line => /DateTime|Date\b|_at\s*=/.test(line) && !/^from |^import |^\s+thread_/.test(line))
    expect(dated, model).toEqual([])
  }
  expect(read('README.md')).toContain("L'adresse chiffrée de chaque expéditeur authentifié est gardée, sans date")
  expect(read('README.en.md')).toContain('he encrypted address of each authenticated sender is kept, with no date')
  const transparence = read('veilix-frontend/lib/content/transparence.tsx')
  expect(transparence).toContain('Adresse chiffrée de chaque expéditeur authentifié, sans date')
  expect(transparence).toContain('Empreinte HMAC du domaine, jamais l’adresse, sans date')
  expect(transparence).toContain('Encrypted address of each authenticated sender, with no date')
  expect(transparence).toContain('HMAC fingerprint of the domain, never the address, with no date')
})

test('les durées annoncées pour les empreintes et les compteurs suivent le code', () => {
  expect(read('Backend/app/core/dedupe.py')).toMatch(/^MESSAGE_RETENTION_SECONDS = 3 \* 24 \* 3600$/m)
  expect(read('Backend/app/core/rate_limit.py')).toMatch(/^PURGE_AFTER_SECONDS = 2 \* 24 \* 3600$/m)
  expect(read('README.md')).toContain('une empreinte anti-doublon par message, effacée sous 3 jours')
  expect(read('README.en.md')).toContain('an anti-duplicate fingerprint per message, erased within 3 days')
  const home = read('veilix-frontend/lib/translations-home.ts')
  expect(home).toContain('effacée sous 3 jours')
  expect(home).toContain('erased within 3 days')

  const alias = read('Backend/app/models/alias.py')
  const counters = alias.match(/^\s+\w+_count\s+= Column\(Integer/gm) ?? []
  expect(counters).toHaveLength(3)
  expect(home).toContain('Trois compteurs par alias')
  expect(home).toContain('Three counters per alias')
})

test('les identifiants gardés pour le fil d’un échange sont annoncés comme dans le code', async ({ page, api }) => {
  void api
  const replies = read('Backend/app/services/reply_service.py')
  expect(replies).toMatch(/^THREAD_DEPTH = 10$/m)
  expect(replies).toContain('context=REPLY_THREAD')
  expect(read('README.md')).toContain('ils sont effacés 30 jours après ce message et figurent dans l\'export du compte')
  expect(read('README.en.md')).toContain('they are erased 30 days after that message and are included in the account export')
  const texts = PUBLIC_SOURCES.map(read).join('\n')
  expect(texts).not.toMatch(/aucun historique|sans historique|pas d.historique|no (message |email )?history/i)
  for (const [path, label] of [['/transparence', 'Message-ID'], ['/en/transparency', 'Message-ID'], ['/confidentialite', 'Message-ID']]) {
    const text = await mainText(page, path)
    expect(text, path).toContain(label)
    expect(text, path).toMatch(/30 (jours|days)/)
  }
})

test('les plaintes, le TLS et les refus sont annoncés comme dans le code', () => {
  const abuse = read('veilix-frontend/lib/content/politique-anti-abus.tsx')
  expect(abuse).toContain('sont lus à la main')
  expect(abuse).toContain('are read by hand')
  const privacy = read('veilix-frontend/lib/translations-pages.ts')
  expect(privacy).not.toMatch(/TLS de toutes les communications|TLS encryption of all communications|signature vérifiée de chaque message|verified signature on every message/)
  expect(privacy).toContain('sans pouvoir être imposé')
  expect(privacy).toContain('cannot be enforced')
  expect(read('veilix-frontend/content/blog/arreter-le-spam.json')).not.toContain('(échec SPF, DKIM ou DMARC) sont **refusés**')
  expect(read('veilix-frontend/content/blog-en/stop-spam-emails.json')).not.toContain('(SPF, DKIM or DMARC failure) are **refused**')
  const access = read('veilix-frontend/app/access/page.tsx')
  expect(access).not.toMatch(/ne reçoit qu.un bloc chiffré|only receives an encrypted blob|Rien ne quitte votre navigateur/)
  expect(access).toContain('et une empreinte de votre clé')
})

test('le code public est annoncé pour le service, pas pour tout le serveur', () => {
  const texts = PUBLIC_SOURCES.map(read).join('\n')
  expect(texts).toContain('Tout le code du service est dans ce dépôt')
  expect(texts).toContain('All the code of the service is in this repository')
  expect(read('README.md')).toContain('Restent hors du dépôt les réglages faits dans les consoles des prestataires')
  expect(read('README.en.md')).toContain("What stays outside the repository is the settings made in providers' consoles")
})

test('les usages de l’adresse de contact sont ceux du code', () => {
  const users = (readdirSync(join(ROOT, 'Backend/app'), { recursive: true }) as string[])
    .filter(file => file.endsWith('.py'))
    .filter(file => /\bcontact_of\(/.test(read(join('Backend/app', file)).split('\n').filter(line => !line.includes('import') && !line.includes('def contact_of')).join('\n')))
    .map(file => file.replaceAll('\\', '/'))
    .sort()
  expect(users).toEqual(['routes/admin.py', 'routes/export.py', 'services/beta_service.py', 'services/billing_service.py', 'services/contract_service.py', 'services/domain_service.py', 'services/key_service.py', 'services/notice_service.py', 'services/withdrawal_service.py'])
  const access = read('veilix-frontend/app/access/page.tsx')
  expect(access).toContain('pour l’export de vos données et, pendant la bêta, pour la liste des testeurs consultée par l’équipe Veilix')
  expect(access).toContain('for the export of your data and, during the beta, for the list of testers viewed by the Veilix team')
  expect(read('README.md')).toContain('(bêta, paiement et contrat, alertes sur vos domaines, renouvellement de votre clé, avis de sécurité)')
  expect(read('README.en.md')).toContain('(beta, payment and contract, alerts about your domains, renewal of your key, security notices)')
})

test('la politique cite les cookies du formulaire Stripe, limités à la page de paiement', () => {
  const fr = PT.fr.confidentialite.sections.find(section => section.title.startsWith('9.'))?.content ?? ''
  const en = PT.en.confidentialite.sections.find(section => section.title.startsWith('9.'))?.content ?? ''
  expect(fr).toContain('Sur la page de paiement uniquement, le formulaire de Stripe dépose des cookies nécessaires à la lutte contre la fraude.')
  expect(fr).toContain('__stripe_mid (un an) et __stripe_sid (30 minutes)')
  expect(fr).toContain('Veilix ne les lit pas et n’en conserve rien.')
  expect(fr).not.toContain('n’y a pas accès')
  expect(fr).not.toMatch(/Veilix n’utilise aucun cookie,/)
  expect(fr).toContain('ni publicitaire ni de mesure d’audience')
  expect(en).toContain('On the payment page only, the Stripe form sets cookies needed to prevent fraud.')
  expect(en).toContain('__stripe_mid (one year) and __stripe_sid (30 minutes)')
  expect(en).toContain('Veilix does not read them and keeps nothing from them.')
  expect(en).not.toContain('cannot read them')
  expect(en).not.toMatch(/Veilix uses no cookies,/)
})

test('Veilix ne lit aucun cookie dans son code', () => {
  const lecture = /document\.cookie|next\/headers'.*cookies|cookies\(\)|\.cookies\b/
  const fichiers = ['app', 'lib', 'components', 'hooks'].flatMap(dossier =>
    readdirSync(join(ROOT, 'veilix-frontend', dossier), { recursive: true, encoding: 'utf8' })
      .filter(nom => /\.tsx?$/.test(nom))
      .map(nom => `veilix-frontend/${dossier}/${nom}`),
  )
  expect(fichiers.length).toBeGreaterThan(100)
  expect([...fichiers, 'veilix-frontend/proxy.ts'].filter(nom => lecture.test(read(nom)))).toEqual([])
})

test('la politique dit ce que Stripe garde après la suppression du compte', () => {
  const comptes = read('Backend/app/services/beta_service.py')
  expect(comptes).toContain('billing_service.erase_customer(key)')
  const fr = PT.fr.confidentialite.sections.find(section => section.title.startsWith('7.'))?.content ?? ''
  const en = PT.en.confidentialite.sections.find(section => section.title.startsWith('7.'))?.content ?? ''
  expect(fr).toContain('Chez Stripe, si vous supprimez votre compte sans avoir rien payé, votre fiche client est supprimée en même temps')
  expect(fr).toContain('est gardée pendant les 10 ans où la loi nous impose de conserver nos pièces comptables')
  expect(en).toContain('At Stripe, if you delete your account without having paid anything, your customer record is deleted at the same time')
  expect(en).toContain('for the 10 years during which the law requires us to keep our accounting records')
})

test('les conditions de vente décrivent ce qui arrive après un paiement repris par la banque', async ({ page, api, pageErrors }) => {
  void api
  const facturation = read('Backend/app/services/billing_service.py')
  expect(facturation).toContain('DISPUTE_EVENTS = ("charge.dispute.funds_withdrawn",)')
  expect(facturation).toContain('def _end_disputed')

  const main = page.locator('main')
  await page.goto('/conditions-utilisation#cgv')
  await expect(main.getByRole('heading', { name: '8. Paiement contesté auprès de votre banque' })).toBeVisible()
  await expect(main).toContainText('Vous restez libre de contester un paiement auprès de votre banque')
  await expect(main).toContainText('l’abonnement prend fin aussitôt')
  await expect(main).toContainText('la période payée est rétablie ou remboursée')

  await page.goto('/en/terms#cgv')
  await expect(main.getByRole('heading', { name: '8. Payment disputed with your bank' })).toBeVisible()
  await expect(main).toContainText('You remain free to dispute a payment with your bank')
  await expect(main).toContainText('the subscription ends immediately')
  await expect(main).toContainText('the paid period is restored or refunded')
  expect(pageErrors).toEqual([])
})

const condition = (lang: 'fr' | 'en', title: string) => Object.values(CONDITIONS[lang].sections).flat().find(item => item.title === title)?.content ?? ''
const section = (lang: 'fr' | 'en', prefix: string) => PT[lang].confidentialite.sections.find(item => item.title.startsWith(prefix))?.content ?? ''
const answer = (lang: 'fr' | 'en', question: string) => PT[lang].faq.categories.flatMap(category => category.items.map(({ q, a }) => ({ q: q as string, a: a as string }))).find(item => item.q.startsWith(question))?.a ?? ''

const DECRYPTABLE: Record<string, [string, string]> = {
  'aliases.destination_email': ['adresse de destination', 'destination address'],
  'destination_verifications.email_encrypted': ['adresse de destination', 'destination address'],
  'keys.contact_email': ['adresse de contact', 'contact address'],
  'reply_routes.sender_email': ['correspondants', 'correspondents'],
  'blocked_senders.pattern_encrypted': ['expéditeurs bloqués', 'blocked senders'],
  'aliases.sites': ['sites associés à ses alias', 'sites linked to its aliases'],
}
const DECRYPTABLE_ELSEWHERE = ['custom_domains.catch_all_destination', 'keys.pgp_fingerprint', 'keys.pgp_public_key', 'reply_routes.thread']

test('la politique anti-abus dit ce que Veilix peut transmettre sur l’utilisateur d’un alias', async ({ page, api }) => {
  void api
  const envelope = read('Backend/app/core/envelope.py')
  const names = envelope.match(/^CONTEXTS = frozenset\(\{(.+)\}\)$/m)?.[1].split(', ') ?? []
  const contexts = names.map(name => envelope.match(new RegExp(`^${name} = "(.+)"$`, 'm'))?.[1] ?? name)
  expect(contexts.sort()).toEqual([...Object.keys(DECRYPTABLE), ...DECRYPTABLE_ELSEWHERE].sort())
  expect(read('Backend/app/models/key.py')).toContain('stripe_customer_id')
  const fr = ANTI_ABUSE.fr.faq[1].a
  const en = ANTI_ABUSE.en.faq[1].a
  for (const [wordsFr, wordsEn] of Object.values(DECRYPTABLE)) {
    expect(fr).toContain(wordsFr)
    expect(en).toContain(wordsEn)
  }
  expect(fr).not.toMatch(/^Non/)
  expect(en).not.toMatch(/^No\b/)
  for (const words of ['clé maîtresse', 'phrase de 12 mots', 'adresse IP de visiteur en clair']) expect(fr).toContain(words)
  for (const words of ['master key', '12-word phrase', 'visitor IP address in plain text']) expect(en).toContain(words)
  for (const path of ['/politique-anti-abus', '/conditions-utilisation#abus']) {
    await page.goto(path)
    await expect(page.locator('main'), path).toContainText('Hors des prestataires nécessaires au service')
    await expect(page.locator('main'), path).not.toContainText(/ne peut donc pas la révéler|ne (les |)transmet/)
  }
  for (const path of ['/en/anti-abuse-policy', '/en/terms#abus']) {
    await page.goto(path)
    await expect(page.locator('main'), path).toContainText('Apart from the providers needed to run the service')
    await expect(page.locator('main'), path).not.toContainText(/therefore cannot reveal|only passes on/)
  }
})

const CONTACT_USES: Record<string, [string, string] | null> = {
  'routes/admin.py': ['la liste des testeurs consultée par l’équipe Veilix', 'the list of testers viewed by the Veilix team'],
  'routes/export.py': null,
  'services/beta_service.py': ['la bêta', 'the beta'],
  'services/billing_service.py': ['le paiement', 'payment'],
  'services/contract_service.py': ['votre contrat', 'your contract'],
  'services/domain_service.py': ['les alertes sur vos domaines personnalisés', 'alerts about your custom domains'],
  'services/key_service.py': ['le renouvellement de votre clé', 'the renewal of your key'],
  'services/notice_service.py': ['les avis de sécurité', 'security notices'],
  'services/withdrawal_service.py': ['votre contrat', 'your contract'],
}

test('les conditions de la bêta donnent tous les usages de l’adresse de contact', () => {
  const callers = (readdirSync(join(ROOT, 'Backend/app'), { recursive: true }) as string[])
    .map(file => file.replaceAll('\\', '/'))
    .filter(file => file.endsWith('.py') && /^(?!.*def ).*\bcontact_of\(/m.test(read(`Backend/app/${file}`)))
    .sort()
  expect(callers).toEqual(Object.keys(CONTACT_USES).sort())
  const fr = condition('fr', '6. Données')
  const en = condition('en', '6. Data')
  for (const use of Object.values(CONTACT_USES)) {
    if (!use) continue
    expect(fr).toContain(use[0])
    expect(en).toContain(use[1])
  }
  const notices = [...(read('Backend/app/services/email_service.py').match(/^ACCESS_ADDED = \{\n([\s\S]*?)^\}/m)?.[1] ?? '').matchAll(/^ {4}"(\w+)"/gm)].map(match => match[1])
  expect(notices, 'avis de sécurité changés\u00a0: revoir la page Transparence').toEqual(['passkey', 'file', 'api', 'extension', 'export', 'alias'])
  const control = read('veilix-frontend/lib/content/transparence.tsx')
  expect(control).toContain('les avis de sécurité (alias ou catch-all déplacés, alias supprimé d’un domaine créé de nouveau, moyen de récupération ou clé API ajoutés, extension connectée, données exportées)')
  expect(control).toContain('security notices (aliases or catch-all moved, deleted alias of a domain created again, recovery method or API key added, extension connected, data exported)')
  const listed = [section('fr', '3.'), ...TRANSPARENCE.fr.data.rows.map(row => row[1]), read('veilix-frontend/public/llms.txt')]
  expect(listed.filter(text => /renouvellement de (votre|sa) clé, avis de sécurité/.test(text))).toHaveLength(3)
  expect([section('en', '3.'), ...TRANSPARENCE.en.data.rows.map(row => row[1])].filter(text => text.includes('renewal of your key, security notices'))).toHaveLength(2)
  expect(fr).not.toContain('au sujet de la bêta.')
  expect(en).not.toContain('to you about the beta.')
})

test('les exceptions à l’effacement du compte sont annoncées partout où l’effacement est promis', () => {
  const beta = read('Backend/app/services/beta_service.py')
  expect(beta).toContain('reply_service.ban_replies(')
  expect(beta).toContain('def _ban_address(')
  const purge = beta.slice(beta.indexOf('def purge_finished_signups('), beta.indexOf('def tick('))
  expect(purge).toContain('db.query(BetaSignup).filter(BetaSignup.phase.in_(finished)).delete(')
  expect(purge).not.toContain('AccessCode')
  expect(beta).toContain('purge_finished_signups(db, now)')
  const texts = {
    fr: [TRANSPARENCE.fr.faq[4].a, section('fr', '7.'), condition('fr', '8. Fin du service')],
    en: [TRANSPARENCE.en.faq[4].a, section('en', '7.'), condition('en', '8. Ending the service')],
  }
  for (const text of texts.fr) {
    expect(text).toContain('suspendu pour abus')
    expect(text).toMatch(/banni pour fraude[^.]*jusqu’à la fin de la phase de bêta/)
  }
  for (const text of texts.en) {
    expect(text).toContain('suspended for abuse')
    expect(text).toMatch(/banned for fraud[^.]*until the end of the beta phase/)
  }
  expect(section('fr', '7.')).toContain('son code d’accès révoqué, sans limite de durée')
  expect(section('en', '7.')).toContain('its revoked access code, with no time limit')
  const control = read('veilix-frontend/lib/content/transparence.tsx')
  expect(control.match(/banni pour fraude[^.]*jusqu’à la fin de la phase de bêta/g)).toHaveLength(2)
  expect(control.match(/banned for fraud[^.]*until the end of the beta phase/g)).toHaveLength(2)
})

const TABLE_ROWS: Record<string, [string, string]> = {
  access_codes: ['Code d’accès à la bêta', 'Beta access code'],
  aliases: ['Alias', 'Aliases'],
  alias_move_items: ['Déplacements d’alias vers une autre boîte', 'Alias moves to another inbox'],
  alias_moves: ['Déplacements d’alias vers une autre boîte', 'Alias moves to another inbox'],
  alias_senders: ['Domaines expéditeurs déjà vus', 'Sender domains already seen'],
  api_tokens: ['Clés API', 'API keys'],
  beta_signups: ['Inscription à la bêta privée', 'Private beta signup'],
  beta_feedback: ['Retours de bêta', 'Beta feedback'],
  billing_notices: ['Avis sur votre contrat', 'Notices about your contract'],
  blocked_senders: ['Expéditeurs bloqués', 'Blocked senders'],
  custom_domains: ['Domaines personnalisés', 'Custom domains'],
  deleted_aliases: ['Alias supprimés d’un domaine personnalisé', 'Deleted aliases of a custom domain'],
  destination_health: ['État de délivrabilité de vos destinations', 'Deliverability state of your destinations'],
  destination_verifications: ['Adresses de destination', 'Destination addresses'],
  interest_signups: ['Messages «\u00a0Pas encore décidé\u00a0?\u00a0»', '“Not decided yet?” messages'],
  keys: ['Abonnement', 'Subscription'],
  launch_signups: ['Inscription à la liste d’attente du lancement', 'Launch waiting list signup'],
  recovery_methods: ['Moyens de récupération (passkey, fichier)', 'Recovery methods (passkey, file)'],
  relay_copies: ['Copie de secours des messages confiés à Scaleway', 'Backup copy of messages handed to Scaleway'],
  reply_bans: ['Destinations d’un compte suspendu pour abus', 'Destinations of an account suspended for abuse'],
  reply_complaints: ['Réponses signalées comme indésirables', 'Replies reported as spam'],
  reply_routes: ['Expéditeurs à qui vous pouvez répondre', 'Senders you can reply to'],
  trial_cards: ['Carte utilisée pour un essai gratuit', 'Card used for a free trial'],
}
const TABLES_WITHOUT_ACCOUNT_DATA = ['acquisition_daily', 'service_keys', 'webauthn_challenges']

test('le tableau de la page Transparence cite chaque table de la base', () => {
  const tables = readdirSync(join(ROOT, 'Backend/app/models'))
    .filter(file => file.endsWith('.py'))
    .flatMap(file => [...read(`Backend/app/models/${file}`).matchAll(/__tablename__ = "(\w+)"/g)].map(match => match[1]))
    .sort()
  expect(tables).toEqual([...Object.keys(TABLE_ROWS), ...TABLES_WITHOUT_ACCOUNT_DATA].sort())
  const rows = (lang: 'fr' | 'en') => TRANSPARENCE[lang].data.rows.map(row => row[0])
  for (const [fr, en] of Object.values(TABLE_ROWS)) {
    expect(rows('fr')).toContain(fr)
    expect(rows('en')).toContain(en)
  }
  const recovery = (lang: 'fr' | 'en') => TRANSPARENCE[lang].data.rows.find(row => row[0] === TABLE_ROWS.recovery_methods[lang === 'fr' ? 0 : 1])?.join(' ') ?? ''
  expect(recovery('fr')).toContain('clé publique')
  expect(recovery('en')).toContain('public key')
  const sources = ['veilix-frontend/lib/content/transparence.tsx', 'veilix-frontend/lib/translations-pages.ts', 'veilix-frontend/public/llms.txt'].map(read).join('\n').replace(/<\/?strong>/g, '')
  expect(sources).not.toMatch(/ne garde qu.un bloc chiffré|only keeps an encrypted blob/)
})

test('la politique de confidentialité et la FAQ citent les données gardées par le service', () => {
  for (const prefix of ['3.', '7.']) {
    for (const words of [/expéditeurs? bloqués?|expéditeur\u00a0:/, /clés API/, /domaines? personnalisés?/, /moyens? de récupération/, /signal/]) expect(section('fr', prefix), prefix).toMatch(words)
    for (const words of [/block(ed)? (a )?senders?/i, /API keys/, /custom domains?/i, /recovery methods?/i, /report/]) expect(section('en', prefix), prefix).toMatch(words)
  }
  const fr = plainText(answer('fr', 'Que contient la base de données'))
  const en = plainText(answer('en', "What does Veilix's database contain"))
  for (const words of ['adresse de contact', 'clé PGP', 'moyens de récupération', 'clés API', 'domaines personnalisés', 'Le détail est sur la page Transparence']) expect(fr).toContain(words)
  for (const words of ['contact address', 'PGP key', 'recovery methods', 'API keys', 'custom domains', 'Details are on the Transparency page']) expect(en).toContain(words)
})

test('la FAQ annonce les vraies limites des pièces jointes', () => {
  const service = read('Backend/app/services/inbound_service.py')
  expect(service).toContain('MAX_ATTACHMENTS = 10\n')
  expect(service).toContain('MAX_ATTACHMENTS_BYTES = 14 * 1024 * 1024\n')
  expect(service).toContain('"exe"')
  expect(answer('fr', 'Les pièces jointes')).toContain('jusqu’à 10 pièces jointes et 14 Mo par message')
  expect(answer('en', 'Are attachments')).toContain('up to 10 attachments and 14 MB per message')
})

test('chaque réponse sur le stockage des e-mails cite la file d’attente de 2 jours', () => {
  expect(read('deploy/mail/plan.ndjson')).toContain('"expire":172800000')
  const guide = (lang: 'fr' | 'en', question: string) => ALIAS_EMAIL_ANONYME[lang].faq.find(item => item.q.startsWith(question))?.a ?? ''
  for (const text of [answer('fr', 'Mes e-mails sont-ils lus'), guide('fr', 'Veilix stocke-t-il'), PT.fr.securite.flow.stored]) {
    expect(text).toContain('2 jours au plus')
    expect(text).toContain('sauvegarde chiffrée')
  }
  for (const text of [answer('en', 'Are my emails read'), guide('en', 'Does Veilix store'), PT.en.securite.flow.stored]) {
    expect(text).toContain('2 days at most')
    expect(text).toContain('encrypted backup')
  }
  expect(read('veilix-frontend/public/llms.txt')).toContain('2 jours au plus')
  expect(section('fr', '6.')).toContain('jusqu’à leur prochaine réécriture')
  expect(section('en', '6.')).toContain('until they are next rewritten')
})

test('les listes de blocage interrogées par le filtre anti-spam sont annoncées', async ({ page, api }) => {
  void api
  test.skip(!read('deploy/mail/plan.ndjson').includes('"SpamDnsblSettings"'), 'listes de blocage non réglées')
  expect(section('fr', '6.')).toContain('listes de blocage tierces')
  expect(section('en', '6.')).toContain('third-party blocklists')
  expect([section('fr', '6.'), section('en', '6.'), read('veilix-frontend/lib/content/transparence.tsx')].join(' ')).not.toMatch(/au plus par message|at most one email address/)
  expect(await mainText(page, '/transparence')).toContain('listes de blocage tierces')
  expect(await mainText(page, '/securite')).toContain('listes de blocage tierces')
  expect(await mainText(page, '/en/transparency')).toContain('third-party blocklists')
  expect(await mainText(page, '/en/security')).toContain('third-party blocklists')
})

test('le lien de blocage n’est promis que pour les expéditeurs authentifiés', () => {
  expect(read('Backend/app/services/inbound_service.py')).toContain('reply_allowed = bool(sender) and (authenticated or')
  expect(read('Backend/app/services/action_service.py')).toContain('if route_token else None')
  const llms = read('veilix-frontend/public/llms.txt')
  expect(llms).not.toMatch(/bloquer un expéditeur ou couper l'alias depuis chaque e-mail/)
  expect(llms).toContain("si l'expéditeur est authentifié, lien pour le bloquer")
  const guide = read('veilix-frontend/lib/content/alias-email-anonyme.tsx')
  expect(guide).not.toMatch(/blocage en un clic depuis l.e-mail|one-click blocking from the email/)
  expect(guide).toContain('lien de blocage dans les e-mails d’expéditeurs authentifiés')
  expect(guide).toContain('a blocking link in emails from authenticated senders')
})

test('la suppression d’un alias annonce ce que le code efface', () => {
  const service = read('Backend/app/services/alias_service.py')
  const removal = service.slice(service.indexOf('def delete_alias('), service.indexOf('def was_deleted('))
  expect(removal).toContain('insert(DeletedAlias)')
  expect(removal).toContain('db.delete(alias)')
  expect(removal).not.toContain('DestinationVerification')
  expect(read('Backend/app/models/alias.py')).toMatch(/label .*\n(.*\n)*.*undelivered_count/)
  expect(read('Backend/app/models/reply_route.py')).toContain('ForeignKey("aliases.id", ondelete="CASCADE")')
  expect(APP.fr.dashboard.deleteText).toContain('avec son libellé, ses compteurs et ses correspondants.')
  expect(APP.en.dashboard.deleteText).toContain('along with its label, counters and correspondents.')
  expect(APP.fr.dashboard.deleteText).not.toMatch(/recréé|sans récupération/)
  expect(APP.en.dashboard.deleteText).not.toMatch(/created again|no way to recover/)
  const row = (lang: 'fr' | 'en', name: string) => TRANSPARENCE[lang].data.rows.find(item => item[0] === name) ?? []
  expect(row('fr', 'Adresses de destination')[3]).toContain('Jusqu’au retrait de la boîte de réception')
  expect(row('en', 'Destination addresses')[3]).toContain('Until the inbox is removed')
})

test('les données gardées pour annuler un déplacement d’alias sont annoncées avec leur durée', () => {
  const service = read('Backend/app/services/move_service.py')
  const days = Number(service.match(/^LIFETIME = timedelta\(days=(\d+)\)$/m)?.[1])
  expect(days).toBeGreaterThan(0)
  expect(service).toContain('expires_at=now + LIFETIME')
  expect(service).toContain('db.query(AliasMove).filter(AliasMove.expires_at <= _now()).delete(')
  expect(read('Backend/app/core/scheduler.py')).toContain('move_service.purge_expired)')
  const columns = [...read('Backend/app/models/alias_move.py').matchAll(/^    (\w+) = Column\(/gm)].map(match => match[1])
  expect(columns, 'colonnes changées\u00a0: revoir la page Transparence et la politique').toEqual(['id', 'key_id', 'source_hmac', 'target_hmac', 'source_verified_at', 'created_at', 'expires_at', 'undone_at', 'key_renewed', 'id', 'move_id', 'alias_id', 'domain_id'])
  const row = (lang: 'fr' | 'en', name: string) => TRANSPARENCE[lang].data.rows.find(item => item[0] === name) ?? []
  const fr = row('fr', TABLE_ROWS.alias_moves[0])
  const en = row('en', TABLE_ROWS.alias_moves[1])
  expect(fr[3]).toContain(`${days} jours au plus après le déplacement`)
  expect(en[3]).toContain(`${days} days at most after the move`)
  expect(section('fr', '7.')).toContain(`annuler un déplacement d’alias sont effacées ${days} jours au plus après ce déplacement, ou avec le compte`)
  expect(section('en', '7.')).toContain(`undo a move of aliases is erased ${days} days at most after that move, or with the account`)
  for (const text of [fr[2], section('fr', '3.')]) {
    for (const words of ['de l’ancienne et de la nouvelle boîte', 'des alias et des catch-all déplacés', 'date de confirmation de l’ancienne boîte', 'dates du déplacement et de son annulation', 'renouvellement éventuel de votre clé depuis le déplacement']) expect(text).toContain(words)
  }
  for (const text of [en[2], section('en', '3.')]) {
    for (const words of ['of the old and the new inbox', 'of the aliases and catch-alls moved', 'date the old inbox was confirmed', 'dates of the move and of its undoing', 'whether your key was renewed since the move']) expect(text).toContain(words)
  }
})

test('l’empreinte HMAC des inscriptions est annoncée', () => {
  expect(read('Backend/app/models/launch.py')).toContain('email_hmac')
  expect(read('Backend/app/models/beta.py')).toContain('email_hmac')
  const protection = (lang: 'fr' | 'en', name: string) => TRANSPARENCE[lang].data.rows.find(item => item[0] === name)?.[2]
  for (const name of ['Inscription à la bêta privée', 'Inscription à la liste d’attente du lancement']) expect(protection('fr', name)).toBe('Adresse chiffrée, avec empreinte HMAC')
  for (const name of ['Private beta signup', 'Launch waiting list signup']) expect(protection('en', name)).toBe('Encrypted address, with an HMAC fingerprint')
})

test('le trajet affiché ne dit pas que les alias de domaine personnalisé évitent Scaleway', () => {
  expect(read('Backend/app/services/inbound_service.py')).toContain('signer = None if reply_address else domain_service.signer_for(db, alias)')
  const delivery = (lang: 'fr' | 'en') => HOME[lang].journey.steps[3].detail
  expect(delivery('fr')).not.toContain('ceux des alias de vos domaines personnalisés')
  expect(delivery('en')).not.toContain('those of aliases on your custom domains')
  expect(delivery('fr')).toMatch(/domaines personnalisés, vos réponses et les messages d’expéditeurs non authentifiés/)
  expect(delivery('en')).toMatch(/custom domains, your replies and messages from unauthenticated senders/)
})

test('le journal d’envoi de Scaleway est annoncé avec sa vraie durée et survit à la suppression du compte', () => {
  const pages = ['veilix-frontend/lib/content/transparence.tsx', 'veilix-frontend/lib/translations-pages.ts', 'README.md', 'README.en.md'].map(read)
  for (const text of pages) {
    expect(text).not.toMatch(/journa(?:l|ux) d[’']envoi[^.]{0,140}durée fixée par son offre/)
    expect(text).not.toMatch(/sending logs?[^.]{0,140}period set by its plan/)
  }
  const row = (lang: 'fr' | 'en') => TRANSPARENCE[lang].providers.rows.find(item => item[0] === 'Scaleway')?.join(' ')
  expect(row('fr')).toContain('gardé tant que notre domaine d’envoi y est actif')
  expect(row('en')).toContain('kept as long as our sending domain is active there')
  expect(section('fr', '6.')).toContain('tant que notre domaine d’envoi y est actif')
  expect(section('en', '6.')).toContain('as long as our sending domain is active there')
  for (const text of [section('fr', '7.'), TRANSPARENCE.fr.faq[4].a]) expect(text).toMatch(/journal d’envoi de Scaleway[^.]*n’est pas effacé avec (?:le|votre) compte[^.]*legal@veilix\.fr/)
  for (const text of [section('en', '7.'), TRANSPARENCE.en.faq[4].a]) expect(text).toMatch(/Scaleway’s sending log[^.]*is not erased with (?:the|your) account[^.]*legal@veilix\.fr/)
})

test('la communication de données à un tiers est limitée à ce que la loi impose', () => {
  const abuse = read('veilix-frontend/lib/content/politique-anti-abus.tsx')
  expect(abuse).not.toMatch(/que sur réquisition judiciaire|only discloses this data to a third party in response/)
  expect(abuse.match(/que si la loi l’y oblige, par exemple sur réquisition judiciaire/g)).toHaveLength(2)
  expect(abuse.match(/when the law requires it, for example at the request of the judicial authorities/g)).toHaveLength(2)
})

const SCOPES_LEFT = ['dest-confirm', 'direct-burst', 'direct-first', 'direct-first-box', 'direct-send', 'direct-send-box', 'direct-service', 'direct-signed', 'direct-signed-burst', 'direct-signed-first', 'inbound-attempt', 'register-again', 'register-block', 'register-first', 'register-global', 'role-client', 'role-mailbox', 'role-network', 'stripe-unknown-price', 'stripe-wrong-mode']

test('la page Transparence suit le code pour les clés API expirées et les compteurs après suppression', async ({ page, api }) => {
  void api
  expect(read('Backend/app/core/scheduler.py')).toContain('api_token_service.purge_expired)')
  const tokens = read('Backend/app/services/api_token_service.py')
  expect(tokens).toContain('ApiToken.expires_at <= _now() - timedelta(days=EXPIRED_KEPT_DAYS)).delete(')
  const kept = Number(tokens.match(/^EXPIRED_KEPT_DAYS = (\d+)$/m)?.[1])
  expect(kept).toBeGreaterThan(0)
  expect(section('fr', '7.')).toContain(`une clé API expirée ne donne plus aucun accès et est effacée ${kept} jours après son expiration`)
  expect(section('en', '7.')).toContain(`an expired API key no longer gives any access and is erased ${kept} days after it expires`)
  const limits = read('Backend/app/core/rate_limit.py')
  const days = Number(limits.match(/^PURGE_AFTER_SECONDS = (\d+) \* 24 \* 3600$/m)?.[1])
  const owned = [...limits.slice(limits.indexOf('ACCOUNT_SCOPES = {'), limits.indexOf('_START =')).matchAll(/"([a-z]+(?:-[a-z]+)*)"(?=[:,)])/g)].map(match => match[1])
  for (const scope of ['key-rotate-account', 'reply-signature-notice', 'complaint-notice', 'direct-signed-owner', 'signed-first-owner', 'catch-all-domain-day']) expect(owned).toContain(scope)
  const used = (readdirSync(join(ROOT, 'Backend/app/services')) as string[])
    .filter(file => file.endsWith('.py'))
    .flatMap(file => [...read(`Backend/app/services/${file}`).matchAll(/rate_limit\.(?:allow|hit|reserve|reserve_or_refuse)\(\s*"([a-z-]+)"|^\w*SCOPE = "([a-z-]+)"/gm)].map(match => match[1] ?? match[2]))
  expect([...new Set(used)].filter(scope => !owned.includes(scope)).sort(), 'nouveau compteur sans propriétaire\u00a0: revoir ce qui reste après la suppression du compte').toEqual(SCOPES_LEFT)
  const trace = read('Backend/app/services/trace_service.py')
  expect(trace).toContain('rate_limit.owners_of(keys, alias_ids)')
  expect(trace).toContain('rate_limit.owners_of(domains=(domain.id,))')
  const inbound = read('Backend/app/services/smtp_inbound.py')
  expect(inbound).toContain('ATTEMPT_WINDOW_SECONDS = 2 * 24 * 3600')
  expect(inbound).toMatch(/deferred = _deliver_once\(.*\)\n {8}return deferred\n {4}finally:\n {8}_settle\(attempt, resumed and deferred\)/)
  expect(inbound).toMatch(/if keep_earlier:\n {12}rate_limit\.release\(\[attempt\]\)\n {8}else:\n {12}rate_limit\.settle\(attempt\)/)
  expect(section('fr', '7.')).toContain(`limiter les abus sont effacées sous ${days * 24} heures`)
  expect(section('en', '7.')).toContain(`limit abuse are erased within ${days * 24} hours`)
  expect(TRANSPARENCE.fr.faq[4].a).toContain(`s’effacent sous ${days} jours`)
  expect(TRANSPARENCE.en.faq[4].a).toContain(`are erased within ${days} days`)
  await page.goto('/transparence')
  await expect(page.getByRole('row', { name: /^Compteurs anti-abus/ })).toContainText(`${days} jours au maximum`)
  await expect(page.getByRole('row', { name: /^Clés API/ })).toContainText(`elle est effacée ${kept} jours plus tard`)
  await expect(page.locator('#controle ~ ul').first()).toContainText('compteurs anti-abus (adresse IP ou adresse e-mail, réduites à une empreinte), effacés sous ' + days + ' jours')
  await page.goto('/en/transparency')
  await expect(page.getByRole('row', { name: /^API keys/ })).toContainText(`it is erased ${kept} days later`)
  await expect(page.locator('main')).toContainText('anti-abuse counters (IP address or email address, reduced to a fingerprint), erased within ' + days + ' days')
})

test('les dates des avis PGP et la marque des alias du catch-all sont annoncées', () => {
  const model = read('Backend/app/models/key.py')
  expect([...model.matchAll(/^ {4}(pgp_\w+) = Column\(/gm)].map(match => match[1]).filter(name => name.endsWith('_at')), 'dates PGP changées\u00a0: revoir la page Transparence').toEqual(['pgp_paused_notified_at', 'pgp_expiry_notified_at'])
  expect(read('Backend/app/models/alias.py')).toContain('from_catch_all')
  const rows = (lang: 'fr' | 'en') => TRANSPARENCE[lang].data.rows
  expect(rows('fr').map(row => row[0]).join(' ')).toContain('derniers avis sur votre clé PGP')
  expect(rows('en').map(row => row[0]).join(' ')).toContain('latest notices about your PGP key')
  for (const [lang, words] of [['fr', 'date des derniers avis'], ['en', 'date of the latest notices']] as const) {
    expect(section(lang, '3.')).toContain(words)
    expect(section(lang, '7.')).toContain(words)
  }
  expect(rows('fr').find(row => row[0] === 'Alias')?.[2]).toContain('ceux que le catch-all a créés')
  expect(rows('en').find(row => row[0] === 'Aliases')?.[2]).toContain('those created by the catch-all')
})

test('les adresses IP bloquées par la messagerie sont annoncées sans durée', () => {
  const security = read('deploy/mail/plan.ndjson').split('\n').find(line => line.includes('"object":"Security"')) ?? ''
  for (const period of ['abuseBanPeriod', 'authBanPeriod', 'loiterBanPeriod', 'scanBanPeriod']) expect(security).toContain(`"${period}":`)
  expect(read('deploy/README.md')).toContain('un bannissement prononcé avant ce réglage n\'a pas de fin')
  const page = read('veilix-frontend/lib/content/transparence.tsx')
  for (const text of [page, section('fr', '6.'), ANTI_ABUSE.fr.faq[1].a]) expect(text).toContain('Le serveur de messagerie garde l’adresse IP des machines qu’il a bloquées pour abus.')
  for (const text of [page, section('en', '6.'), ANTI_ABUSE.en.faq[1].a]) expect(text).toContain('The mail server keeps the IP address of the machines it has blocked for abuse.')
})

test('les tests des promesses tournent aussi quand le code ou le README changent', () => {
  const workflow = read('.github/workflows/frontend.yml')
  const triggers = workflow.slice(0, workflow.indexOf('workflow_dispatch'))
  for (const path of ['Backend/**', 'deploy/**', 'README.md', 'README.en.md']) {
    expect(triggers.split(`- '${path}'`), path).toHaveLength(3)
  }
})

test('les limites d’envoi annoncées sont celles du code', () => {
  const config = read('Backend/app/core/config.py')
  const limit = (name: string) => config.match(new RegExp(`^${name}\\s*= int\\(os\\.getenv\\("${name}", "(\\d+)"\\)\\)`, 'm'))?.[1]
  const received = ['FORWARD_LIMIT_PER_ALIAS_HOUR', 'FORWARD_LIMIT_PER_ALIAS_DAY', 'FORWARD_LIMIT_PER_KEY_DAY', 'FORWARD_LIMIT_PER_SENDER_HOUR', 'FORWARD_LIMIT_PER_SENDER_DAY', 'REPLY_LIMIT_PER_KEY_HOUR', 'REPLY_LIMIT_PER_KEY_DAY'].map(limit)
  expect(received).not.toContain(undefined)
  const answer = (lang: 'fr' | 'en', question: RegExp) => FAQS[lang].find(item => question.test(item.q))?.a ?? ''
  for (const text of [answer('fr', /limites d’envoi/), answer('en', /sending limits/)]) {
    expect(text.match(/\d+/g)).toEqual(received)
  }
  const llms = read('veilix-frontend/public/llms.txt').split('\n').find(line => line.startsWith("- Limites d'envoi")) ?? ''
  const [aliasHour, aliasDay, keyDay, , , replyHour, replyDay] = received
  expect(llms.match(/\d+/g)).toEqual([aliasHour, aliasDay, keyDay, replyHour, replyDay])
})

test('la réponse sur l’arrêt du service reprend l’article 8 des conditions', () => {
  const conditions = read('veilix-frontend/app/conditions-utilisation/conditions.json')
  expect(conditions).toContain('8. Fin du service')
  expect(conditions).toContain('vous êtes prévenu au moins 2 mois avant, sur le site, dans le tableau de bord et par e-mail')
  expect(conditions).toContain('you are told at least 2 months before, on the website, in the dashboard and by email')
  expect(FAQS.fr.find(item => /s’arrête/.test(item.q))?.a).toContain('au moins 2 mois avant')
  expect(FAQS.en.find(item => /shuts down/.test(item.q))?.a).toContain('at least 2 months before')
})

test('les liens de preuve visent la ligne annoncée', () => {
  const anchors = [...read('veilix-frontend/lib/content/faits-verifies.tsx').matchAll(/\/blob\/main\/([\w./-]+)#L(\d+)/g)]
  const expected: Record<string, string> = {
    'Backend/app/services/pgp_service.py': 'def encrypted_mime(',
    'veilix-frontend/lib/crypto.ts': 'export async function generateIdentity(',
    'Backend/app/services/domain_service.py': 'MAX_DOMAINS_PER_KEY =',
  }
  expect(anchors).toHaveLength(6)
  for (const [, path, number] of anchors) {
    const lines = read(path).split('\n')
    const line = lines.findIndex(item => item.startsWith(expected[path])) + 1
    expect(Number(number), `${path}, ligne attendue ${line}`).toBe(line)
  }
})

test('la politique cite les préférences gardées dans le navigateur et le délai du renouvellement de clé', () => {
  const crypto = read('veilix-frontend/lib/crypto.ts')
  const minutes = (name: string) => Number(crypto.match(new RegExp(`${name} = (\\d+) \\* 60 \\* 1000`))?.[1])
  expect(minutes('SHARED_IDLE_LIMIT_MS')).toBe(15)
  expect(minutes('SHARED_IDLE_LIMIT_MS') + minutes('HELD_IDLE_LIMIT_MS')).toBe(60)
  expect(read('veilix-frontend/lib/api.ts')).toContain("'/checkout', 'POST', { plan, interval, lang")
  expect(section('fr', '9.')).not.toContain('pas envoyés à Veilix')
  expect(section('en', '9.')).not.toContain('not sent to Veilix')
  expect(section('fr', '9.')).toContain('la langue du site')
  expect(section('fr', '9.')).toContain('l’encart de démarrage')
  expect(section('fr', '9.')).toContain('environ une heure pendant un renouvellement de clé')
  expect(section('en', '9.')).toContain('the site language')
  expect(section('en', '9.')).toContain('the getting started panel')
  expect(section('en', '9.')).toContain('about one hour during a key renewal')
  expect(read('veilix-frontend/lib/extension-partagee.ts')).toContain("'veilix_extension'")
  expect(section('fr', '9.')).toContain('si vous avez connecté l’extension, le numéro de cet appareil')
  expect(section('en', '9.')).toContain('if you connected the extension, the number of this device')
})

const cgv = (lang: 'fr' | 'en', prefix: string) => CONDITIONS[lang].sections.cgv.find(item => item.title.startsWith(prefix))?.content?.replace(/\s/g, ' ') ?? ''

test('un seul délai de rétractation de 14 jours est annoncé partout, dès la souscription', async ({ page, api }) => {
  void api
  for (const path of ['/retractation', '/conditions-utilisation', '/pricing', '/moyens-de-paiement', '/faq', '/en/withdrawal', '/en/terms', '/en/pricing', '/en/payment-methods']) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(200)
    await expect(page.locator('main'), path).not.toContainText(/14\s(jours|days) (après|after) (la fin de l’essai|the (end of the )?trial)/)
  }
  expect(cgv('fr', '6.')).toContain('pendant 14 jours à partir de la souscription')
  expect(cgv('en', '6.')).toContain('for 14 days from the moment you subscribe')
  expect(cgv('fr', '3.')).toContain('4,50 € par mois ou 36 € par an')
  expect(cgv('en', '3.')).toContain('€4.50 per month or €36 per year')
})

for (const [chemin, phrases] of [
  ['/conditions-utilisation', ['Quand une clé est suspendue, Veilix arrête les prélèvements', 'au moins 2 mois avant', 'vos alias continuent de transférer', 'non utilisée à cette date vous est remboursée']],
  ['/en/terms', ['When a key is suspended, Veilix stops the payments', 'at least 2 months before', 'your aliases keep forwarding', 'not used by that date is refunded']],
] as const) {
  test(`${chemin} fixe les règles de suspension et d’arrêt du service`, async ({ page, api }) => {
    void api
    await page.goto(chemin)
    for (const phrase of phrases) await expect(page.locator('main')).toContainText(phrase)
  })
}

test('la résiliation sans clé est annoncée dans les conditions, la confidentialité et les moyens de paiement', async ({ page, api }) => {
  void api
  await page.goto('/conditions-utilisation#cgv')
  await expect(page.locator('main')).toContainText('un lien de confirmation, valable 7 jours, vous est envoyé à cette adresse')
  await page.goto('/confidentialite')
  await expect(page.locator('main')).toContainText('une résiliation demandée sans votre clé')
  await expect(page.locator('main')).toContainText('sans enregistrer la réponse')
  await expect(page.locator('main')).toContainText('comme son arrêt ou une hausse de prix')
  await page.goto('/moyens-de-paiement')
  await expect(page.locator('main').getByRole('link', { name: 'Résilier votre contrat' })).toHaveAttribute('href', '/resiliation')
})

test('la carte gardée pour limiter l’essai est annoncée comme dans le code', () => {
  const days = Number(read('Backend/app/core/config.py').match(/"TRIAL_CARD_DAYS", "(\d+)"/)?.[1])
  expect(days).toBe(3 * 365)
  for (const text of [condition('fr', '3. Période d’essai'), answer('fr', 'Comment fonctionne l’essai'), read('veilix-frontend/lib/pricing-faq.ts')]) expect(text).toMatch(/limité à une fois par carte/)
  for (const text of [condition('en', '3. Trial'), answer('en', 'How does the 14-day trial'), read('veilix-frontend/lib/pricing-faq.ts')]) expect(text).toMatch(/limited to one per (bank )?card/)
  expect(section('fr', '7.')).toContain('gardée 3 ans après le début de l’essai, même si le compte est supprimé')
  expect(section('en', '7.')).toContain('kept for 3 years after the trial starts, even if the account is deleted')
  for (const [lang, words] of [['fr', '3 ans'], ['en', '3 years']] as const) {
    expect(TRANSPARENCE[lang].faq[4].a).toContain(words)
    expect(condition(lang, lang === 'fr' ? '8. Fin du service' : '8. Ending the service')).toContain(words)
  }
})
