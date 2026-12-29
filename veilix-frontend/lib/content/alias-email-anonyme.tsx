import Link from 'next/link'
import { GuideTable, type GuideContent } from '@/components/pages/Guide'
import { localizedHref } from '@/lib/i18n-routes'
import type { Lang } from '@/lib/translations'

const en = (href: string) => localizedHref(href, 'en')

const fr: GuideContent = {
  path: '/alias-email-anonyme',
  metaTitle: 'Alias email\u00a0: créer un alias mail par site | Veilix',
  title: 'Alias email\u00a0: protégez votre adresse avec un alias mail par site',
  description: 'Un alias email relaie vos messages sans révéler votre adresse. Créez un alias mail par site avec Veilix\u00a0: sans mot de passe, Open Source, hébergé en Europe.',
  published: '2026-11-24',
  updated: '2026-12-23',
  breadcrumb: 'Alias email',
  schemaBreadcrumb: 'Alias email',
  heading: <>Alias email&nbsp;: protégez votre adresse avec un alias mail par site</>,
  intro: (
    <>
      <p className="lead">Un alias email est une adresse intermédiaire, comme <code>x7k2m9pl4q@alias.veilix.fr</code>, que vous donnez à un site à la place de votre adresse e-mail personnelle. Les messages reçus sur l’alias vous sont relayés, et le site ne connaît jamais votre adresse personnelle.</p>
      <p>Veilix vous donne un alias différent pour chaque site, sans mot de passe pour vous inscrire. Le service est Open Source et hébergé en Europe.</p>
    </>
  ),
  updatedLabel: 'Mis à jour le 23 décembre 2026',
  sections: [
    {
      id: 'definition',
      title: <>Qu’est-ce qu’un alias email&nbsp;?</>,
      body: (
        <>
          <p>Un alias email, qu’on appelle aussi alias mail ou adresse alias, est une adresse qui ne possède pas de boîte de réception propre&nbsp;: tout ce qu’elle reçoit est transféré vers une autre adresse, la vôtre. Vous continuez à lire vos messages dans votre messagerie habituelle (Gmail, Outlook, Proton Mail ou autre).</p>
          <p>Le mot alias veut dire «&nbsp;autre nom&nbsp;»&nbsp;: c’est un second nom pour la même boîte. Un alias est <strong>anonyme</strong> quand il ne révèle rien de vous&nbsp;: son nom est aléatoire, il ne contient ni votre nom ni votre adresse, et vos réponses partent depuis l’alias lui-même.</p>
        </>
      ),
    },
    {
      id: 'jetable',
      title: <>Alias mail ou adresse jetable&nbsp;?</>,
      body: (
        <>
          <p>Une <strong>adresse jetable</strong> est une boîte temporaire, souvent publique, qui disparaît après quelques minutes ou quelques jours. Elle suffit pour un téléchargement ponctuel, mais vous perdez tout message ultérieur&nbsp;: facture, confirmation, réinitialisation de mot de passe.</p>
          <p>Un <strong>alias</strong> est permanent&nbsp;: il reste actif tant que vous le souhaitez, relaie les messages vers votre propre boîte et vous permet de répondre. Le comparatif complet est sur la page <Link href="/email-jetable">email jetable ou alias</Link>.</p>
        </>
      ),
    },
    {
      id: 'pourquoi',
      title: <>Pourquoi utiliser un alias email&nbsp;?</>,
      body: (
        <ul>
          <li><strong>Moins de spam</strong>&nbsp;: si un alias reçoit des messages indésirables, vous le désactivez sans toucher à votre adresse personnelle. Pour les adresses déjà touchées, voyez comment <Link href="/blog/arreter-le-spam">ne plus recevoir de spam</Link>.</li>
          <li><strong>Savoir qui revend votre adresse</strong>&nbsp;: un alias par site permet d’identifier immédiatement l’origine d’une fuite ou d’une revente.</li>
          <li><strong>Limiter l’impact des fuites de données</strong>&nbsp;: si un site est piraté, seul l’alias est exposé. Pour savoir si votre adresse actuelle a déjà fuité, suivez notre guide <Link href="/adresse-mail-piratee">adresse mail piratée</Link>.</li>
          <li><strong>Écrire sans révéler votre adresse</strong>&nbsp;: notre guide détaille comment <Link href="/blog/envoyer-un-mail-anonyme">envoyer un mail anonyme</Link> et ce qui peut encore vous identifier.</li>
          <li><strong>Éviter le pistage entre sites</strong>&nbsp;: votre adresse personnelle ne sert plus d’identifiant commun à tous vos comptes.</li>
          <li><strong>Garder le contrôle</strong>&nbsp;: vous coupez un alias quand vous voulez, au lieu de dépendre d’un lien de désinscription.</li>
        </ul>
      ),
    },
    {
      id: 'creer',
      title: 'Comment créer un alias email avec Veilix',
      body: (
        <ol>
          <li><strong>Créez un alias</strong> en un clic depuis votre tableau de bord, avec un libellé pour vous y retrouver.</li>
          <li><strong>Donnez l’alias</strong> au site à la place de votre adresse e-mail personnelle.</li>
          <li><strong>Recevez vos messages</strong>&nbsp;: Veilix les relaie vers votre boîte, pièces jointes comprises.</li>
          <li><strong>Répondez depuis l’alias</strong>&nbsp;: votre adresse personnelle est retirée du message avant son envoi.</li>
          <li><strong>Désactivez l’alias</strong> à tout moment, ou bloquez un expéditeur précis.</li>
        </ol>
      ),
    },
    {
      id: 'gmail-outlook',
      title: <>Alias Gmail, Outlook ou service dédié&nbsp;: les différences</>,
      body: (
        <>
          <p>Les messageries proposent leurs propres alias. Ils sont utiles pour trier, beaucoup moins pour protéger votre adresse.</p>
          <GuideTable
            lang="fr"
            head={['Solution', 'Ce que voit le site', 'Limite principale']}
            rows={[
              ['Alias Gmail avec + (votre.nom+site@gmail.com)', 'Votre adresse réelle, suivie d’un mot', 'Le site peut retirer la partie après le + et retrouver votre adresse'],
              ['Alias de votre messagerie (Outlook, Proton Mail…)', 'Une autre adresse du même compte', 'Nombre limité, souvent liée à votre nom, désactivation peu pratique'],
              ['Service d’alias dédié (Veilix et autres)', 'Une adresse aléatoire sans lien avec vous', 'Dépend d’un service tiers, qu’il faut choisir avec soin'],
            ]}
          />
          <p>Pour choisir un service dédié, comparez la confidentialité, l’hébergement et le prix&nbsp;: notre <Link href="/comparatif/meilleurs-alias-email">comparatif des services d’alias email</Link> met Veilix face à SimpleLogin, Proton Pass, addy.io, Firefox Relay et DuckDuckGo, en reconnaissant leurs points forts.</p>
        </>
      ),
    },
    {
      id: 'sans-mot-de-passe',
      title: 'Une inscription sans mot de passe',
      body: (
        <>
          <p>Veilix ne vous demande ni identifiant ni mot de passe. Votre navigateur génère une clé cryptographique, que vous seul possédez. Pour retrouver votre accès sur un autre appareil, vous utilisez une passkey (Face ID, empreinte, Windows Hello), un fichier de récupération ou une phrase de 12 mots (norme BIP39), au choix.</p>
          <p>Une adresse de contact est demandée pendant la bêta privée et facultative ensuite&nbsp;: elle sert uniquement à vous écrire au sujet de votre compte et du service, est chiffrée et ne sert jamais à vous connecter. Il n’existe pas de récupération par e-mail&nbsp;: si vous perdez tous vos moyens de récupération, Veilix ne peut pas restaurer votre accès. Le détail figure sur la page <Link href="/transparence">Transparence</Link>.</p>
        </>
      ),
    },
    {
      id: 'differences',
      title: 'Ce qui distingue Veilix',
      body: (
        <GuideTable
          lang="fr"
          head={['Point', 'Chez Veilix']}
          rows={[
            ['Code source', 'Tout le code du service est open source, sous licence AGPL-3.0'],
            ['Hébergement', 'API, base de données et acheminement des e-mails dans l’Union européenne'],
            ['Inscription', 'Clé générée dans le navigateur, récupération par passkey, fichier ou phrase de 12 mots, sans mot de passe'],
            ['Adresses de destination', 'Chiffrées en AES-256-GCM dans la base de données'],
            ['Contenu des e-mails', 'Relayé, jamais archivé, effacé dès la remise'],
            ['Chiffrement des messages', 'PGP/MIME avec votre clé publique (Pack de lancement)'],
            ['Protection', 'Blocage d’expéditeurs par adresse ou par domaine, signalement des expéditeurs inhabituels, lien de blocage dans les e-mails d’expéditeurs authentifiés, contrôles SPF, DKIM et DMARC'],
            ['Automatisation', 'Clés API pour gérer vos alias par programme (Pack de lancement)'],
          ]}
        />
      ),
    },
    {
      id: 'offres',
      title: 'Les offres',
      body: (
        <>
          <GuideTable
            lang="fr"
            head={['Offre', 'Prix', 'Points clés']}
            rows={[
              ['Pro', '4,50 € / mois ou 36 € / an', '100 alias actifs, réponse depuis l’alias, pièces jointes, notes, 3 boîtes de réception, blocage d’expéditeurs'],
              ['Pack de lancement', '49 € / an, limité à 100 exemplaires', 'Tout le Pro, alias illimités, 10 boîtes de destination, chiffrement PGP, API, signalement des expéditeurs inhabituels'],
            ]}
          />
          <p>Veilix n’a pas d’offre gratuite&nbsp;: il est financé uniquement par ses abonnés, sans publicité ni revente de données. L’offre Pro commence par un essai gratuit de 14 jours, moyen de paiement requis. Détail complet sur la page <Link href="/pricing">Tarifs</Link>.</p>
        </>
      ),
    },
    {
      id: 'limites',
      title: 'Ce que l’alias protège, et ses limites',
      body: (
        <p>Pour les sites auxquels vous le donnez, l’alias masque votre adresse&nbsp;: ils ne voient que lui. Il existe toutefois des limites propres au protocole e-mail&nbsp;: le contenu d’un message (une signature, un nom) peut vous identifier, et votre fournisseur de messagerie voit les messages relayés. Veilix les explique sans détour sur la page <Link href="/transparence">Transparence</Link>, et détaille ses mesures de protection sur la page <Link href="/securite">Sécurité</Link>.</p>
      ),
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    { q: 'Qu’est-ce qu’un alias email\u00a0?', a: 'C’est une adresse intermédiaire, aussi appelée alias mail ou adresse alias, que vous donnez à un site à la place de votre adresse e-mail personnelle. Les messages reçus sur l’alias vous sont relayés, et le site ne connaît jamais votre adresse personnelle.' },
    { q: 'Quelle différence entre un alias email et une adresse jetable\u00a0?', a: 'Une adresse jetable est une boîte temporaire, souvent publique, qui disparaît après quelques minutes ou quelques jours. Un alias est permanent\u00a0: il relaie les messages vers votre propre boîte tant que vous le gardez actif, et vous pouvez répondre depuis celui-ci.' },
    { q: 'Un alias Gmail avec le signe + suffit-il\u00a0?', a: 'Il aide à trier vos messages, mais il ne cache pas votre adresse\u00a0: dans votre.nom+site@gmail.com, votre adresse réelle reste lisible, et un site peut retirer la partie après le +. Un alias dédié est une adresse distincte, sans lien visible avec la vôtre.' },
    { q: 'Le site voit-il mon adresse quand je réponds\u00a0?', a: 'Non. Avec Veilix, la réponse part depuis l’alias\u00a0: votre adresse e-mail personnelle est retirée du message avant son envoi, comme les pièces jointes qui la contiennent. Seule limite\u00a0: Veilix ne lit pas le texte d’une image ou d’un document scanné.' },
    { q: 'Que faire si un alias reçoit du spam\u00a0?', a: 'Désactivez-le en un clic\u00a0: les messages ne vous sont plus relayés. Vous pouvez aussi bloquer un expéditeur ou un domaine entier sans désactiver l’alias.' },
    { q: 'Veilix stocke-t-il mes e-mails\u00a0?', a: 'Non. Les messages sont relayés, jamais archivés\u00a0: leur copie de secours, chiffrée le temps du transit, est effacée dès la remise, au plus tard après 10 minutes. Un message qui ne peut pas être remis tout de suite attend dans la file de notre serveur de messagerie, 2 jours au plus, et peut alors figurer dans une sauvegarde chiffrée. La page Transparence détaille les seules données conservées.' },
    { q: 'Où sont hébergées les données\u00a0?', a: 'L’API, la base de données et l’acheminement des e-mails sont hébergés dans l’Union européenne.' },
    { q: 'Combien coûte Veilix\u00a0?', a: 'L’offre Pro coûte 4,50 € par mois ou 36 € par an, le Pack de lancement 49 € par an. Prix TTC, TVA non applicable (article 293 B du CGI). L’offre Pro commence par un essai gratuit de 14 jours, moyen de paiement requis.' },
  ],
  faqFollow: <p className="content-follow">D’autres réponses sur la page <Link href="/faq">FAQ</Link>.</p>,
}

const english: GuideContent = {
  path: '/en/anonymous-email-alias',
  metaTitle: 'Anonymous email alias: create one alias per site | Veilix',
  title: 'Anonymous email alias: protect your address with one alias per site',
  description: 'An email alias forwards your messages without revealing your address. Create one alias per site with Veilix: no password, Open Source, hosted in Europe.',
  published: '2026-11-24',
  updated: '2026-12-23',
  breadcrumb: 'Anonymous email alias',
  schemaBreadcrumb: 'Anonymous email alias',
  heading: 'Anonymous email alias: protect your address with one alias per site',
  intro: (
    <>
      <p className="lead">An email alias is an intermediate address, such as <code>x7k2m9pl4q@alias.veilix.fr</code>, that you give to a site instead of your personal email address. Messages received on the alias are forwarded to you, and the site never knows your personal address.</p>
      <p>Veilix gives you a different alias for each site, with no password to sign up. The service is Open Source and hosted in Europe.</p>
    </>
  ),
  updatedLabel: 'Updated 23 December 2026',
  sections: [
    {
      id: 'definition',
      title: 'What is an email alias?',
      body: (
        <>
          <p>An email alias, also called a mail alias or alias address, is an address with no inbox of its own: everything it receives is forwarded to another address, yours. You keep reading your messages in your usual email service (Gmail, Outlook, Proton Mail or another).</p>
          <p>The word alias means “another name”: it is a second name for the same inbox. An alias is <strong>anonymous</strong> when it reveals nothing about you: its name is random, it contains neither your name nor your address, and your replies are sent from the alias itself.</p>
        </>
      ),
    },
    {
      id: 'jetable',
      title: 'Email alias or disposable address?',
      body: (
        <>
          <p>A <strong>disposable address</strong> is a temporary inbox, often public, that disappears after a few minutes or a few days. It is enough for a one-off download, but you lose every later message: an invoice, a confirmation, a password reset.</p>
          <p>An <strong>alias</strong> is permanent: it stays active for as long as you want, forwards messages to your own inbox and lets you reply. The full comparison is on the <Link href={en('/email-jetable')}>disposable email or alias</Link> page.</p>
        </>
      ),
    },
    {
      id: 'pourquoi',
      title: 'Why use an email alias?',
      body: (
        <ul>
          <li><strong>Less spam</strong>: if an alias receives unwanted messages, you switch it off without touching your personal address. For addresses already affected, see how to <Link href="/en/blog/stop-spam-emails">stop getting spam emails</Link>.</li>
          <li><strong>Knowing who sells your address</strong>: one alias per site lets you identify straight away where a leak or a resale came from.</li>
          <li><strong>Limiting the impact of data breaches</strong>: if a site is hacked, only the alias is exposed. To find out whether your current address has already leaked, follow our <Link href={en('/adresse-mail-piratee')}>hacked email address</Link> guide.</li>
          <li><strong>Writing without revealing your address</strong>: our guide explains how to <Link href="/en/blog/send-anonymous-email">send an anonymous email</Link> and what can still identify you.</li>
          <li><strong>Avoiding tracking across sites</strong>: your personal address no longer serves as a common identifier for all your accounts.</li>
          <li><strong>Staying in control</strong>: you cut off an alias whenever you want, instead of relying on an unsubscribe link.</li>
        </ul>
      ),
    },
    {
      id: 'creer',
      title: 'How to create an email alias with Veilix',
      body: (
        <ol>
          <li><strong>Create an alias</strong> in one click from your dashboard, with a label to keep track of it.</li>
          <li><strong>Give the alias</strong> to the site instead of your personal email address.</li>
          <li><strong>Receive your messages</strong>: Veilix forwards them to your inbox, attachments included.</li>
          <li><strong>Reply from the alias</strong>: your personal address is removed from the message before it is sent.</li>
          <li><strong>Switch the alias off</strong> at any time, or block a specific sender.</li>
        </ol>
      ),
    },
    {
      id: 'gmail-outlook',
      title: 'Gmail alias, Outlook or a dedicated service: the differences',
      body: (
        <>
          <p>Email services offer their own aliases. They are useful for sorting, much less so for protecting your address.</p>
          <GuideTable
            lang="en"
            head={['Solution', 'What the site sees', 'Main limit']}
            rows={[
              ['Gmail alias with + (your.name+site@gmail.com)', 'Your real address, followed by a word', 'The site can remove the part after the + and find your address'],
              ['Your email service’s alias (Outlook, Proton Mail…)', 'Another address on the same account', 'Limited number, often linked to your name, awkward to switch off'],
              ['Dedicated alias service (Veilix and others)', 'A random address with no link to you', 'Relies on a third-party service, which you need to choose carefully'],
            ]}
          />
          <p>To choose a dedicated service, compare privacy, hosting and price: our <Link href={en('/comparatif/meilleurs-alias-email')}>comparison of email alias services</Link> puts Veilix side by side with SimpleLogin, Proton Pass, addy.io, Firefox Relay and DuckDuckGo, and acknowledges their strengths.</p>
        </>
      ),
    },
    {
      id: 'sans-mot-de-passe',
      title: 'Signing up without a password',
      body: (
        <>
          <p>Veilix asks for neither a username nor a password. Your browser generates a cryptographic key that only you hold. To get your access back on another device, you use a passkey (Face ID, fingerprint, Windows Hello), a recovery file or a 12-word phrase (BIP39 standard), as you prefer.</p>
          <p>A contact address is requested during the private beta and optional afterwards: it is only used to write to you about your account and the service, is encrypted and is never used to sign in. There is no recovery by email: if you lose all your recovery methods, Veilix cannot restore your access. The details are on the <Link href={en('/transparence')}>Transparency</Link> page.</p>
        </>
      ),
    },
    {
      id: 'differences',
      title: 'What sets Veilix apart',
      body: (
        <GuideTable
          lang="en"
          head={['Point', 'At Veilix']}
          rows={[
            ['Source code', 'All of the service’s code is open source, under the AGPL-3.0 licence'],
            ['Hosting', 'API, database and email routing in the European Union'],
            ['Sign-up', 'Key generated in the browser, recovery by passkey, file or 12-word phrase, no password'],
            ['Destination addresses', 'Encrypted with AES-256-GCM in the database'],
            ['Email content', 'Forwarded, never archived, deleted once delivered'],
            ['Message encryption', 'PGP/MIME with your public key (Launch pack)'],
            ['Protection', 'Sender blocking by address or by domain, flagging of unusual senders, a blocking link in emails from authenticated senders, SPF, DKIM and DMARC checks'],
            ['Automation', 'API keys to manage your aliases programmatically (Launch pack)'],
          ]}
        />
      ),
    },
    {
      id: 'offres',
      title: 'The plans',
      body: (
        <>
          <GuideTable
            lang="en"
            head={['Plan', 'Price', 'Key points']}
            rows={[
              ['Pro', '€4.50 / month or €36 / year', '100 active aliases, reply from the alias, attachments, notes, 3 inboxes, sender blocking'],
              ['Launch pack', '€49 / year, limited to 100 copies', 'Everything in Pro, unlimited aliases, 10 destination inboxes, PGP encryption, API, flagging of unusual senders'],
            ]}
          />
          <p>Veilix has no free plan: it is funded solely by its subscribers, with no advertising and no sale of data. The Pro plan starts with a 14-day free trial, payment method required. Full details on the <Link href={en('/pricing')}>Pricing</Link> page.</p>
        </>
      ),
    },
    {
      id: 'limites',
      title: 'What an alias protects, and its limits',
      body: (
        <p>For the sites you give it to, the alias hides your address: they only see the alias. There are, however, limits inherent to the email protocol: the content of a message (a signature, a name) can identify you, and your email provider sees the forwarded messages. Veilix explains them plainly on the <Link href={en('/transparence')}>Transparency</Link> page, and details its protective measures on the <Link href={en('/securite')}>Security</Link> page.</p>
      ),
    },
  ],
  faqTitle: 'Frequently asked questions',
  faq: [
    { q: 'What is an email alias?', a: 'It is an intermediate address, also called a mail alias or alias address, that you give to a site instead of your personal email address. Messages received on the alias are forwarded to you, and the site never knows your personal address.' },
    { q: 'What is the difference between an email alias and a disposable address?', a: 'A disposable address is a temporary inbox, often public, that disappears after a few minutes or a few days. An alias is permanent: it forwards messages to your own inbox for as long as you keep it active, and you can reply from it.' },
    { q: 'Is a Gmail alias with the + sign enough?', a: 'It helps you sort your messages, but it does not hide your address: in your.name+site@gmail.com, your real address stays readable, and a site can remove the part after the +. A dedicated alias is a separate address, with no visible link to yours.' },
    { q: 'Does the site see my address when I reply?', a: 'No. With Veilix, the reply is sent from the alias: your personal email address is removed from the message before it is sent, as are attachments that contain it. One limit: Veilix does not read the text in an image or a scanned document.' },
    { q: 'What should I do if an alias receives spam?', a: 'Switch it off in one click: messages are no longer forwarded to you. You can also block a sender or an entire domain without switching the alias off.' },
    { q: 'Does Veilix store my emails?', a: 'No. Messages are forwarded, never archived: their backup copy, encrypted while in transit, is deleted once delivered, after 10 minutes at most. A message that cannot be delivered right away waits in our mail server’s queue, for 2 days at most, and may then appear in an encrypted backup. The Transparency page details the only data that is kept.' },
    { q: 'Where is the data hosted?', a: 'The API, the database and email routing are hosted in the European Union.' },
    { q: 'How much does Veilix cost?', a: 'The Pro plan costs €4.50 per month or €36 per year, the Launch pack €49 per year. Prices include all taxes, VAT not applicable (article 293 B of the French General Tax Code). The Pro plan starts with a 14-day free trial, payment method required.' },
  ],
  faqFollow: <p className="content-follow">More answers on the <Link href={en('/faq')}>FAQ</Link> page.</p>,
}

export const ALIAS_EMAIL_ANONYME: Record<Lang, GuideContent> = { fr, en: english }
