import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from './fixtures'
import { PT } from '../lib/translations-pages'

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
    'veilix-frontend/app/conditions-utilisation/page.tsx',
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
  expect(sources).not.toMatch(/14 jours au plus|14 days at most|au plus tard 14 jours|at most 14 days/)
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
  'veilix-frontend/app/conditions-utilisation/page.tsx',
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
  expect(read('README.md')).toContain("l'adresse chiffrée de chaque expéditeur authentifié est gardée, sans date")
  expect(read('README.en.md')).toContain('the encrypted address of each authenticated sender is kept, with no date')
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
  expect(users).toEqual(['routes/admin.py', 'routes/export.py', 'services/beta_service.py', 'services/billing_service.py', 'services/domain_service.py', 'services/key_service.py', 'services/notice_service.py'])
  const access = read('veilix-frontend/app/access/page.tsx')
  expect(access).toContain('pour l’export de vos données et, pendant la bêta, pour la liste des testeurs consultée par l’équipe Veilix')
  expect(access).toContain('for the export of your data and, during the beta, for the list of testers viewed by the Veilix team')
  expect(read('README.md')).toContain('(bêta, paiement, alertes sur vos domaines, renouvellement de votre clé, avis de sécurité)')
  expect(read('README.en.md')).toContain('(beta, payment, alerts about your domains, renewal of your key, security notices)')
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
  await expect(main.getByRole('heading', { name: '9. Paiement contesté auprès de votre banque' })).toBeVisible()
  await expect(main).toContainText('Vous restez libre de contester un paiement auprès de votre banque')
  await expect(main).toContainText('l’abonnement prend fin aussitôt')
  await expect(main).toContainText('la période payée est rétablie ou remboursée')

  await page.goto('/en/terms#cgv')
  await expect(main.getByRole('heading', { name: '9. Payment disputed with your bank' })).toBeVisible()
  await expect(main).toContainText('You remain free to dispute a payment with your bank')
  await expect(main).toContainText('the subscription ends immediately')
  await expect(main).toContainText('the paid period is restored or refunded')
  expect(pageErrors).toEqual([])
})
