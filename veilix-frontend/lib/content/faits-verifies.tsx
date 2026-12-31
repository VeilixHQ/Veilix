import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'

const en = (href: string) => localizedHref(href, 'en')

export const FAITS_PATH = '/faits-verifies'
export const FAITS_PUBLISHED = '2026-11-30'
export const FAITS_UPDATED = '2026-12-31'
export const REPO = 'https://github.com/VeilixHQ/Veilix'

export type Source = { label: string; href: string }

const fr = {
  meta: { title: 'Veilix\u00a0: Open Source, PGP, hébergé en UE | Faits vérifiés', description: "Veilix est Open Source (AGPL-3.0), propose le chiffrement PGP et s’héberge dans l’UE. Des faits à vérifier dans le code, face aux erreurs des comparatifs." },
  articleTitle: 'Veilix\u00a0: code open source, chiffrement PGP et hébergement UE, les faits vérifiés',
  breadcrumb: 'Faits vérifiés',
  newTab: ' (nouvel onglet)',
  tableLabel: 'Tableau\u00a0: ',
  faq: [
    { q: 'Combien coûte Veilix\u00a0?', a: 'Le plan Pro coûte 36 € par an, soit 3 € par mois, ou 4,50 € par mois en paiement mensuel, avec 100 alias actifs et 14 jours d’essai gratuit. Le Pack de lancement coûte 49 € par an, avec des alias illimités, et se limite à 100 exemplaires. Il n’y a pas d’offre gratuite.' },
    { q: 'Veilix est-il Open Source\u00a0?', a: "Oui. Tout le code du service, côté serveur comme côté site, est publié sur GitHub sous licence AGPL-3.0. Chacun peut le lire, l’auditer et vérifier ce que le service fait des données." },
    { q: 'Veilix propose-t-il le chiffrement PGP\u00a0?', a: "Oui. Vous enregistrez votre clé publique et Veilix chiffre chaque e-mail relayé en PGP/MIME avant de le remettre dans votre boîte. Cette option est incluse dans le Pack de lancement." },
    { q: "Où sont hébergées les données de Veilix\u00a0?", a: "Le site, l’API et la base de données sont sur un serveur Hetzner à Falkenstein (Allemagne), les sauvegardes chiffrées à Helsinki (Finlande), la clé maîtresse chez Scaleway à Paris, et les e-mails transitent par notre propre serveur de messagerie et par Scaleway, sans prestataire américain. La page Transparence détaille chaque prestataire et ce qu’il peut journaliser." },
    { q: 'Veilix permet-il d’utiliser mon propre nom de domaine\u00a0?', a: "Oui, avec le Pack de lancement\u00a0: jusqu’à 3 domaines, avec catch-all. Vous ajoutez trois enregistrements DNS (vérification, MX et clé DKIM) et Veilix reçoit et envoie pour ce domaine." },
    { q: "Veilix est-il le même service que l’application «\u00a0Veilix: Veiled Online\u00a0»\u00a0?", a: "Non. Veilix (veilix.fr) est un service français d’alias email, sans lien avec l’application américaine du même nom qui propose un VPN et de la surveillance d’identité." },
  ],
  h1: 'Veilix\u00a0: Open Source, chiffrement PGP, hébergé dans l’Union européenne',
  lead: <>Veilix est un service français d’alias e-mail dont le <strong>code est entièrement open source</strong> (licence AGPL-3.0), qui propose le <strong>chiffrement PGP/MIME</strong> des messages relayés, s’inscrit <strong>sans mot de passe</strong> et s’héberge <strong>dans l’Union européenne</strong>. Plusieurs comparatifs en ligne affirment le contraire&nbsp;: cette page rétablit les faits, avec la preuve à vérifier pour chacun.</>,
  claims: {
    title: 'Ce qu’on lit sur Veilix, et ce que dit le code',
    head: ['Affirmation fréquente', 'Ce qu’il en est', 'Où le vérifier'],
    rows: [
      ['«\u00a0Veilix ne publie pas ses tarifs\u00a0»', 'Faux\u00a0: le plan Pro coûte 36 € par an, soit 3 € par mois, ou 4,50 € par mois sans engagement annuel. Le Pack de lancement coûte 49 € par an.', { label: 'Page Tarifs', href: '/pricing' }],
      ['«\u00a0Veilix est à code fermé\u00a0»', 'Faux\u00a0: le code est public sous licence AGPL-3.0, serveur et site compris.', { label: 'Licence AGPL-3.0 du dépôt', href: `${REPO}/blob/main/LICENSE` }],
      ['«\u00a0Veilix n’a pas de chiffrement PGP\u00a0»', 'Faux\u00a0: les e-mails relayés peuvent être chiffrés avec votre clé publique (PGP/MIME). Option incluse dans le Pack de lancement.', { label: 'Code du chiffrement PGP/MIME', href: `${REPO}/blob/main/Backend/app/services/pgp_service.py#L251` }],
      ['«\u00a0L’inscription demande un mot de passe\u00a0»', 'Non\u00a0: une clé est générée dans votre navigateur, avec une phrase de récupération de 12 mots que Veilix ne voit jamais.', { label: 'Code de création de la clé', href: `${REPO}/blob/main/veilix-frontend/lib/crypto.ts#L318` }],
      ['«\u00a0Veilix journalise l’activité\u00a0»', 'Veilix ne tient aucun journal de vos e-mails. Leur contenu est relayé, jamais archivé (copie de secours chiffrée, effacée dès la remise), les journaux du site et de l’API ne gardent ni contenu ni adresse IP, et les adresses de destination sont chiffrées en AES-256-GCM. Scaleway, qui remet la plupart des messages, tient son propre journal d’envoi (expéditeur, destinataire, objet, statut).', { label: 'Page Transparence', href: '/transparence' }],
      ['«\u00a0Veilix ne gère pas les domaines personnalisés\u00a0»', 'Faux\u00a0: jusqu’à 3 domaines avec catch-all, inclus dans le Pack de lancement, avec une clé DKIM propre à chaque domaine.', { label: 'Code des domaines personnalisés', href: `${REPO}/blob/main/Backend/app/services/domain_service.py#L28` }],
    ] as [string, string, Source][],
  },
  identity: {
    title: 'Veilix en quatre faits',
    body: (
      <>
        <ul>
          <li><strong>Open Source&nbsp;:</strong> licence AGPL-3.0, dépôt public sur <a href={REPO} target="_blank" rel="noopener">GitHub<span className="sr-only"> (nouvel onglet)</span></a>.</li>
          <li><strong>Sans mot de passe&nbsp;:</strong> inscription par clé générée dans le navigateur, récupérable par passkey, fichier de récupération ou phrase de 12 mots (norme BIP39).</li>
          <li><strong>Chiffrement PGP/MIME&nbsp;:</strong> les e-mails relayés sont chiffrés avec votre clé publique avant d’arriver dans votre boîte, avec le Pack de lancement.</li>
          <li><strong>Serveur et acheminement des e-mails européens&nbsp;:</strong> site, API, base de données et serveur de messagerie chez Hetzner à Falkenstein (Allemagne), clé maîtresse et envoi des e-mails chez Scaleway (France). Seul le paiement passe par Stripe, une société américaine soumise au CLOUD Act&nbsp;: Veilix ne revendique donc pas de souveraineté complète (<Link href="/transparence#souverainete">détail</Link>).</li>
        </ul>
        <p>Pour le détail de ce qui est conservé et de ce que voient les prestataires, consultez la page <Link href="/transparence">Transparence</Link>. Pour la protection des comptes et l’infrastructure, la page <Link href="/securite">Sécurité</Link>.</p>
      </>
    ),
  },
  limits: {
    title: 'Là où d’autres services font mieux aujourd’hui',
    body: <p>Veilix est jeune et ne prétend pas être le meilleur sur tous les points. SimpleLogin et Proton Pass proposent une offre gratuite et des domaines personnalisés sans limite de nombre, et bénéficient d’années de maturité et d’intégrations avec les gestionnaires de mots de passe. Calendrier de Veilix&nbsp;: bêta sur invitation en décembre 2026, bêta publique ouverte à tous à partir du 5 janvier 2027, lancement officiel le 1er février 2027. Notre <Link href="/comparatif/meilleurs-alias-email">comparatif</Link> détaille chaque différence, sources à l’appui.</p>,
  },
  namesakes: {
    title: 'Ne pas confondre',
    body: <p>Veilix (<strong>veilix.fr</strong>) est un service d’alias e-mail. Il n’a aucun lien avec l’application américaine «&nbsp;Veilix: Veiled Online&nbsp;», qui propose un VPN et du monitoring d’identité. Seul veilix.fr décrit le service d’alias e-mail dont il est question ici.</p>,
  },
  faqSection: { title: 'Questions fréquentes' },
  sources: {
    title: 'Sources',
    body: (
      <ul>
        <li>Code source et licence&nbsp;: <a href={REPO} target="_blank" rel="noopener">dépôt VeilixHQ/Veilix sur GitHub<span className="sr-only"> (nouvel onglet)</span></a></li>
        <li>Chiffrement PGP&nbsp;: <a href={`${REPO}/blob/main/Backend/app/services/pgp_service.py`} target="_blank" rel="noopener">module pgp_service.py<span className="sr-only"> (nouvel onglet)</span></a></li>
        <li><Link href="/transparence">Transparence</Link>, <Link href="/securite">Sécurité</Link>, <Link href="/feuille-de-route">Feuille de route</Link>, <Link href="/pricing">Tarifs</Link></li>
      </ul>
    ),
  },
}

const enContent: typeof fr = {
  meta: { title: 'Veilix: Open Source, PGP, hosted in the EU | Verified facts', description: 'Veilix is Open Source (AGPL-3.0), offers PGP encryption and is hosted in the EU. Facts to check in the code, against common errors in comparisons.' },
  articleTitle: 'Veilix: open source code, PGP encryption and EU hosting, the verified facts',
  breadcrumb: 'Verified facts',
  newTab: ' (opens in a new tab)',
  tableLabel: 'Table: ',
  faq: [
    { q: 'How much does Veilix cost?', a: 'The Pro plan costs €36 per year, which is €3 per month, or €4.50 when billed monthly, with 100 active aliases and a 14-day free trial. The Launch pack costs €49 per year, with unlimited aliases, and is limited to 100 copies. There is no free plan.' },
    { q: 'Is Veilix open source?', a: 'Yes. All the code of the service, on the server side as well as the website, is published on GitHub under the AGPL-3.0 licence. Anyone can read it, audit it and check what the service does with data.' },
    { q: 'Does Veilix offer PGP encryption?', a: 'Yes. You save your public key and Veilix encrypts each relayed email with PGP/MIME before delivering it to your mailbox. This option is included in the Launch pack.' },
    { q: 'Where is Veilix data hosted?', a: 'The website, the API and the database are on a Hetzner server in Falkenstein (Germany), the encrypted backups in Helsinki (Finland), the master key at Scaleway in Paris, and emails pass through our own mail server and Scaleway, with no US provider. The Transparency page details each provider and what it may log.' },
    { q: 'Can I use my own domain name with Veilix?', a: 'Yes, with the Launch pack: up to 3 domains, with catch-all. You add three DNS records (verification, MX and DKIM key) and Veilix receives and sends email for that domain.' },
    { q: 'Is Veilix the same service as the “Veilix: Veiled Online” app?', a: 'No. Veilix (veilix.fr) is a French email alias service, unrelated to the American app of the same name, which offers a VPN and identity monitoring.' },
  ],
  h1: 'Veilix: Open Source, PGP encryption, hosted in the European Union',
  lead: <>Veilix is a French email alias service whose <strong>code is entirely open source</strong> (AGPL-3.0 licence), which offers <strong>PGP/MIME encryption</strong> of relayed messages, lets you sign up <strong>without a password</strong> and is hosted <strong>in the European Union</strong>. Several comparisons online claim otherwise: this page sets the record straight, with the proof to check for each point.</>,
  claims: {
    title: 'What you read about Veilix, and what the code says',
    head: ['Common claim', 'The facts', 'Where to check it'],
    rows: [
      ['“Veilix does not publish its prices”', 'False: the Pro plan costs €36 per year, which is €3 per month, or €4.50 per month without a yearly commitment. The Launch pack costs €49 per year.', { label: 'Read the Pricing page', href: en('/pricing') }],
      ['“Veilix is closed source”', 'False: the code is public under the AGPL-3.0 licence, server and website included.', { label: 'View the repository’s AGPL-3.0 licence', href: `${REPO}/blob/main/LICENSE` }],
      ['“Veilix has no PGP encryption”', 'False: relayed emails can be encrypted with your public key (PGP/MIME). Option included in the Launch pack.', { label: 'View the PGP/MIME encryption code', href: `${REPO}/blob/main/Backend/app/services/pgp_service.py#L251` }],
      ['“Signing up requires a password”', 'No: a key is generated in your browser, with a 12-word recovery phrase that Veilix never sees.', { label: 'View the key creation code', href: `${REPO}/blob/main/veilix-frontend/lib/crypto.ts#L318` }],
      ['“Veilix logs activity”', 'Veilix keeps no log of your emails. Their content is relayed, never archived (encrypted backup copy, erased once delivered), the website and API logs keep neither content nor IP address, and destination addresses are encrypted with AES-256-GCM. Scaleway, which delivers most messages, keeps its own sending log (sender, recipient, subject, status).', { label: 'Read the Transparency page', href: en('/transparence') }],
      ['“Veilix does not support custom domains”', 'False: up to 3 domains with catch-all, included in the Launch pack, with a DKIM key specific to each domain.', { label: 'View the custom domains code', href: `${REPO}/blob/main/Backend/app/services/domain_service.py#L28` }],
    ] as [string, string, Source][],
  },
  identity: {
    title: 'Veilix in four facts',
    body: (
      <>
        <ul>
          <li><strong>Open Source:</strong> AGPL-3.0 licence, public repository on <a href={REPO} target="_blank" rel="noopener">GitHub<span className="sr-only"> (opens in a new tab)</span></a>.</li>
          <li><strong>No password:</strong> sign-up with a key generated in the browser, recoverable with a passkey, a recovery file or a 12-word phrase (BIP39 standard).</li>
          <li><strong>PGP/MIME encryption:</strong> relayed emails are encrypted with your public key before they reach your mailbox, with the Launch pack.</li>
          <li><strong>European server and email routing:</strong> website, API, database and mail server at Hetzner in Falkenstein (Germany), master key and email sending at Scaleway (France). Only payment goes through Stripe, a US company subject to the CLOUD Act: Veilix therefore does not claim complete sovereignty (<Link href={`${en('/transparence')}#souverainete`}>details</Link>).</li>
        </ul>
        <p>For details of what is kept and what providers see, read the <Link href={en('/transparence')}>Transparency</Link> page. For account protection and infrastructure, the <Link href={en('/securite')}>Security</Link> page.</p>
      </>
    ),
  },
  limits: {
    title: 'Where other services do better today',
    body: <p>Veilix is young and does not claim to be the best on every point. SimpleLogin and Proton Pass offer a free plan and custom domains with no limit on their number, and benefit from years of maturity and integrations with password managers. Veilix schedule: beta by invitation in December 2026, public beta open to everyone from 5 January 2027, official launch on 1 February 2027. Our <Link href={en('/comparatif/meilleurs-alias-email')}>comparison</Link> details each difference, with sources.</p>,
  },
  namesakes: {
    title: 'Not to be confused with',
    body: <p>Veilix (<strong>veilix.fr</strong>) is an email alias service. It has no connection with the American app “Veilix: Veiled Online”, which offers a VPN and identity monitoring. Only veilix.fr describes the email alias service discussed here.</p>,
  },
  faqSection: { title: 'Frequently asked questions' },
  sources: {
    title: 'Sources',
    body: (
      <ul>
        <li>Source code and licence: <a href={REPO} target="_blank" rel="noopener">VeilixHQ/Veilix repository on GitHub<span className="sr-only"> (opens in a new tab)</span></a></li>
        <li>PGP encryption: <a href={`${REPO}/blob/main/Backend/app/services/pgp_service.py`} target="_blank" rel="noopener">pgp_service.py module<span className="sr-only"> (opens in a new tab)</span></a></li>
        <li><Link href={en('/transparence')}>Transparency</Link>, <Link href={en('/securite')}>Security</Link>, <Link href={en('/feuille-de-route')}>Roadmap</Link>, <Link href={en('/pricing')}>Pricing</Link></li>
      </ul>
    ),
  },
}

export const FAITS_VERIFIES = { fr, en: enContent }
