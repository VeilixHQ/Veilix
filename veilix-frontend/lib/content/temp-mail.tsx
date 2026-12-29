import Link from 'next/link'
import { GuideTable, type GuideContent } from '@/components/pages/Guide'
import { localizedHref } from '@/lib/i18n-routes'
import type { Lang } from '@/lib/translations'

const en = (href: string) => localizedHref(href, 'en')

const fr: GuideContent = {
  path: '/temp-mail',
  metaTitle: 'Temp mail\u00a0: comparatif des emails temporaires gratuits | Veilix',
  title: 'Temp mail\u00a0: les services d’email temporaire comparés, et quand préférer un alias',
  description: 'Temp mail, tempmail, 10 minute mail\u00a0: comment fonctionne un email temporaire, les services connus, leurs vraies limites, et la solution pour garder une adresse.',
  published: '2026-11-28',
  updated: '2026-12-23',
  breadcrumb: 'Temp mail',
  schemaBreadcrumb: 'Temp mail',
  heading: <>Temp mail&nbsp;: les services d’email temporaire comparés, et quand préférer un alias</>,
  intro: <p className="lead">Un temp mail (on dit aussi tempmail, temporary mail, email temporaire ou 10 minute mail) est une adresse créée en un clic pour recevoir un message sans donner la vôtre. C’est parfait pour un code ou un lien de confirmation. C’est risqué pour tout compte que vous comptez garder.</p>,
  updatedLabel: 'Mis à jour le 23 décembre 2026',
  sections: [
    {
      id: 'fonctionnement',
      title: 'Comment fonctionne un temp mail',
      body: (
        <>
          <p>Vous ouvrez le site d’un service d’email temporaire&nbsp;: une adresse sur son domaine est générée immédiatement, sans compte ni mot de passe. Les messages envoyés à cette adresse s’affichent sur la page du service. Au bout d’un délai fixé par le service, de quelques minutes à quelques jours, l’adresse ou les messages disparaissent.</p>
          <p>Le site où vous vous inscrivez ne voit donc jamais votre adresse habituelle. C’est tout l’intérêt, et c’est aussi la limite&nbsp;: vous ne contrôlez ni la durée de vie de l’adresse, ni qui peut lire la boîte.</p>
        </>
      ),
    },
    {
      id: 'services',
      title: 'Les services de temp mail les plus connus',
      body: (
        <>
          <GuideTable
            lang="fr"
            head={['Service', 'Durée de vie', 'Accès à la boîte', 'À savoir']}
            rows={[
              ['YOPmail', 'Messages conservés 8 jours, la boîte n’expire pas', 'Sans mot de passe\u00a0: toute personne qui connaît le nom de la boîte peut la lire', 'Réponse possible aux messages reçus. Très connu, donc domaine souvent refusé par les sites'],
              ['10 Minute Mail', 'Adresse valable 10 minutes, prolongeable', 'Depuis la page du service, sans compte', 'Conçu pour recevoir un message, pas pour échanger'],
              ['Guerrilla Mail', 'Messages effacés au bout d’une heure, l’adresse n’expire pas', 'Depuis la page du service, sans compte', 'Propose aussi de composer un message'],
            ]}
          />
          <p>Ces services remplissent bien leur rôle&nbsp;: recevoir un message rapidement, sans laisser votre adresse. Leurs conditions évoluent, vérifiez-les sur leur site avant de vous en servir pour quelque chose d’important.</p>
        </>
      ),
    },
    {
      id: 'quand',
      title: 'Quand un temp mail suffit',
      body: (
        <ul>
          <li>Télécharger une seule fois un document, un guide ou un livre blanc.</li>
          <li>Recevoir un code de réduction ponctuel.</li>
          <li>Se connecter à un wifi public qui exige une adresse.</li>
          <li>Tester un service en quelques minutes, sans intention de le garder.</li>
        </ul>
      ),
    },
    {
      id: 'risques',
      title: 'Les risques d’une adresse temporaire',
      body: (
        <>
          <ul>
            <li><strong>Boîte lisible par d’autres</strong>&nbsp;: sur les services sans mot de passe, quelqu’un qui devine ou retrouve l’adresse lit vos messages, y compris un lien de réinitialisation de mot de passe.</li>
            <li><strong>Compte impossible à récupérer</strong>&nbsp;: une fois l’adresse expirée, la récupération du compte part dans le vide.</li>
            <li><strong>Messages perdus</strong>&nbsp;: une facture, une confirmation de commande ou une alerte de sécurité arrivée trop tard n’est jamais lue.</li>
            <li><strong>Adresse refusée</strong>&nbsp;: de nombreux sites bloquent les domaines d’email temporaire connus.</li>
            <li><strong>Réponse limitée</strong>&nbsp;: selon le service, vous ne pouvez pas répondre, ou seulement depuis une adresse que d’autres peuvent utiliser.</li>
          </ul>
          <div className="note">
            <p>Ne recevez jamais sur un temp mail un code de connexion, un document d’identité, une facture ou un message de votre banque.</p>
          </div>
        </>
      ),
    },
    {
      id: 'comparatif',
      title: <>Temp mail ou alias&nbsp;: le comparatif</>,
      body: (
        <GuideTable
          lang="fr"
          head={['Critère', 'Temp mail', 'Alias (Veilix)']}
          rows={[
            ['Durée de vie', 'Minutes à quelques jours', 'Tant que vous le gardez actif'],
            ['Qui lit les messages', 'Parfois toute personne qui connaît l’adresse', 'Vous seul, dans votre propre boîte'],
            ['Votre adresse est cachée', 'Oui', 'Oui'],
            ['Répondre', 'Rarement', 'Oui, depuis l’alias'],
            ['Récupérer le compte plus tard', 'Incertain\u00a0: adresse expirée ou lisible par d’autres', 'Oui'],
            ['Couper les messages', 'Selon le service', 'Désactivation en un clic'],
            ['Prix', 'Gratuit', '4,50 € par mois ou 36 € par an'],
          ]}
        />
      ),
    },
    {
      id: 'garder',
      title: <>Garder une adresse temporaire&nbsp;: l’alias</>,
      body: (
        <>
          <p>Si vous utilisez un temp mail pour ne pas donner votre adresse à un site que vous comptez garder, l’<Link href="/alias-email-anonyme">alias email</Link> est la solution durable&nbsp;:</p>
          <ul>
            <li>une adresse différente pour chaque site, qui transfère les messages vers <strong>votre boîte habituelle</strong>&nbsp;;</li>
            <li>vous pouvez <strong>répondre</strong> depuis l’alias <Link href="/blog/envoyer-un-mail-anonyme">sans révéler votre adresse</Link>&nbsp;;</li>
            <li>vous le <strong>désactivez</strong> s’il reçoit du spam ou s’il fuite, sans toucher aux autres&nbsp;;</li>
            <li>un alias par site vous montre <strong>quel site a laissé fuiter</strong> votre adresse.</li>
          </ul>
          <p>Pour la différence avec l’email jetable au sens large, lisez notre guide <Link href="/email-jetable">email jetable ou alias</Link>. Pour choisir un service d’alias, consultez le <Link href="/comparatif/meilleurs-alias-email">comparatif des services d’alias</Link>.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    { q: 'Qu’est-ce qu’un temp mail\u00a0?', a: 'Un temp mail, ou email temporaire, est une adresse créée en un clic sur un site spécialisé, sans inscription. Les messages reçus s’affichent directement sur la page du service, puis l’adresse ou les messages expirent au bout d’une durée fixée par le service.' },
    { q: 'Un temp mail est-il anonyme\u00a0?', a: 'Le site où vous vous inscrivez ne connaît pas votre adresse habituelle. En revanche, le service de temp mail voit votre connexion, et sur certains services toute personne qui connaît l’adresse peut lire les messages. Ce n’est donc pas un outil de confidentialité pour des échanges personnels.' },
    { q: 'Pourquoi un site refuse-t-il mon adresse temporaire\u00a0?', a: 'De nombreux sites utilisent des listes de domaines d’email temporaire et refusent les adresses qui en font partie, pour limiter les faux comptes. Les domaines des services les plus connus y figurent presque toujours.' },
    { q: 'Peut-on garder une adresse temporaire\u00a0?', a: 'Pas de façon fiable\u00a0: l’adresse dépend du service qui l’a créée, de sa durée de vie et de sa politique de suppression. Pour une adresse que vous gardez sans donner la vôtre, il faut un alias, qui relaie les messages vers votre propre boîte tant que vous le laissez actif.' },
    { q: 'Quelle est la différence entre un temp mail et un alias\u00a0?', a: 'Le temp mail est une boîte éphémère hébergée par le service, souvent sans mot de passe. L’alias est une adresse permanente qui transfère les messages vers votre boîte personnelle\u00a0: vous seul les lisez, vous pouvez répondre, et vous le désactivez quand vous voulez.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: 'https://yopmail.com/fr/faq', rel: 'nofollow noopener', label: <>YOPmail&nbsp;: messages gardés 8 jours, boîte sans expiration, réponse possible</>, by: 'page publiée par le service' },
    { href: 'https://www.clubic.com/telecharger-fiche443916-yopmail.html', rel: 'nofollow noopener', label: <>YOPmail&nbsp;: boîtes consultables sans identifiant ni mot de passe</>, by: 'Clubic' },
    { href: 'https://10minutemail.com/compare/10minutemail-vs-guerrillamail', rel: 'nofollow noopener', label: <>10 Minute Mail&nbsp;: durée de 10 minutes prolongeable</>, by: 'page publiée par le service' },
    { href: 'https://www.guerrillamail.com/about', rel: 'nofollow noopener', label: <>Guerrilla Mail&nbsp;: messages gardés une heure, adresses sans expiration</>, by: 'page publiée par le service, en anglais' },
  ],
}

const english: GuideContent = {
  path: '/en/temp-mail',
  metaTitle: 'Temp mail: free temporary email services compared | Veilix',
  title: 'Temp mail: temporary email services compared, and when an alias is the better choice',
  description: 'Temp mail, tempmail, 10 minute mail: how a temporary email works, the best-known services, their real limits, and how to keep an address for good.',
  published: '2026-11-28',
  updated: '2026-12-23',
  breadcrumb: 'Temp mail',
  schemaBreadcrumb: 'Temp mail',
  heading: 'Temp mail: temporary email services compared, and when an alias is the better choice',
  intro: <p className="lead">A temp mail (also called tempmail, temporary mail, temporary email or 10 minute mail) is an address created in one click to receive a message without giving out yours. It is perfect for a code or a confirmation link. It is risky for any account you intend to keep.</p>,
  updatedLabel: 'Updated 23 December 2026',
  sections: [
    {
      id: 'fonctionnement',
      title: 'How a temp mail works',
      body: (
        <>
          <p>You open the site of a temporary email service: an address on its domain is generated immediately, with no account and no password. Messages sent to that address appear on the service’s page. After a delay set by the service, from a few minutes to a few days, the address or the messages disappear.</p>
          <p>The site where you sign up therefore never sees your usual address. That is the whole point, and also the limit: you control neither how long the address lasts nor who can read the inbox.</p>
        </>
      ),
    },
    {
      id: 'services',
      title: 'The best-known temp mail services',
      body: (
        <>
          <GuideTable
            lang="en"
            head={['Service', 'Lifespan', 'Inbox access', 'Good to know']}
            rows={[
              ['YOPmail', 'Messages kept for 8 days, the inbox does not expire', 'No password: anyone who knows the inbox name can read it', 'You can reply to messages received. Very well known, so its domain is often rejected by sites'],
              ['10 Minute Mail', 'Address valid for 10 minutes, can be extended', 'From the service’s page, no account', 'Made to receive a message, not to hold a conversation'],
              ['Guerrilla Mail', 'Messages deleted after one hour, the address does not expire', 'From the service’s page, no account', 'Also offers to compose a message'],
            ]}
          />
          <p>These services do their job well: receiving a message quickly, without giving out your address. Their terms change, so check them on their site before using them for anything important.</p>
        </>
      ),
    },
    {
      id: 'quand',
      title: 'When a temp mail is enough',
      body: (
        <ul>
          <li>Downloading a document, a guide or a white paper once.</li>
          <li>Receiving a one-off discount code.</li>
          <li>Connecting to public Wi-Fi that requires an address.</li>
          <li>Trying a service for a few minutes, with no intention of keeping it.</li>
        </ul>
      ),
    },
    {
      id: 'risques',
      title: 'The risks of a temporary address',
      body: (
        <>
          <ul>
            <li><strong>An inbox others can read</strong>: on services without a password, someone who guesses or finds the address reads your messages, including a password reset link.</li>
            <li><strong>An account you cannot recover</strong>: once the address has expired, account recovery goes nowhere.</li>
            <li><strong>Lost messages</strong>: an invoice, an order confirmation or a security alert that arrives too late is never read.</li>
            <li><strong>Rejected address</strong>: many sites block known temporary email domains.</li>
            <li><strong>Limited replies</strong>: depending on the service, you cannot reply, or only from an address other people can use.</li>
          </ul>
          <div className="note">
            <p>Never receive a login code, an identity document, an invoice or a message from your bank on a temp mail.</p>
          </div>
        </>
      ),
    },
    {
      id: 'comparatif',
      title: 'Temp mail or alias: the comparison',
      body: (
        <GuideTable
          lang="en"
          head={['Criterion', 'Temp mail', 'Alias (Veilix)']}
          rows={[
            ['Lifespan', 'Minutes to a few days', 'For as long as you keep it active'],
            ['Who reads the messages', 'Sometimes anyone who knows the address', 'Only you, in your own inbox'],
            ['Your address is hidden', 'Yes', 'Yes'],
            ['Replying', 'Rarely', 'Yes, from the alias'],
            ['Recovering the account later', 'Uncertain: address expired or readable by others', 'Yes'],
            ['Stopping messages', 'Depends on the service', 'Switched off in one click'],
            ['Price', 'Free', '€4.50 per month or €36 per year'],
          ]}
        />
      ),
    },
    {
      id: 'garder',
      title: 'Keeping a temporary address: the alias',
      body: (
        <>
          <p>If you use a temp mail so as not to give your address to a site you intend to keep using, an <Link href={en('/alias-email-anonyme')}>email alias</Link> is the lasting solution:</p>
          <ul>
            <li>a different address for each site, which forwards messages to <strong>your usual inbox</strong>;</li>
            <li>you can <strong>reply</strong> from the alias <Link href="/en/blog/send-anonymous-email">without revealing your address</Link>;</li>
            <li>you <strong>switch it off</strong> if it receives spam or leaks, without affecting the others;</li>
            <li>one alias per site shows you <strong>which site leaked</strong> your address.</li>
          </ul>
          <p>For the difference with disposable email in the broader sense, read our <Link href={en('/email-jetable')}>disposable email or alias</Link> guide. To choose an alias service, see the <Link href={en('/comparatif/meilleurs-alias-email')}>comparison of alias services</Link>.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Frequently asked questions',
  faq: [
    { q: 'What is a temp mail?', a: 'A temp mail, or temporary email, is an address created in one click on a dedicated site, with no sign-up. Messages received appear directly on the service’s page, then the address or the messages expire after a period set by the service.' },
    { q: 'Is a temp mail anonymous?', a: 'The site where you sign up does not know your usual address. However, the temp mail service sees your connection, and on some services anyone who knows the address can read the messages. So it is not a privacy tool for personal exchanges.' },
    { q: 'Why does a site reject my temporary address?', a: 'Many sites use lists of temporary email domains and reject the addresses on them, to limit fake accounts. The domains of the best-known services are almost always on these lists.' },
    { q: 'Can you keep a temporary address?', a: 'Not reliably: the address depends on the service that created it, on its lifespan and on its deletion policy. For an address you keep without giving out yours, you need an alias, which forwards messages to your own inbox for as long as you leave it active.' },
    { q: 'What is the difference between a temp mail and an alias?', a: 'A temp mail is a short-lived inbox hosted by the service, often with no password. An alias is a permanent address that forwards messages to your personal inbox: only you read them, you can reply, and you switch it off whenever you want.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: 'https://yopmail.com/fr/faq', rel: 'nofollow noopener', label: 'YOPmail: messages kept for 8 days, inbox with no expiry, replies possible', by: 'page published by the service, in French' },
    { href: 'https://www.clubic.com/telecharger-fiche443916-yopmail.html', rel: 'nofollow noopener', label: 'YOPmail: inboxes readable without a username or password', by: 'Clubic, in French' },
    { href: 'https://10minutemail.com/compare/10minutemail-vs-guerrillamail', rel: 'nofollow noopener', label: '10 Minute Mail: 10 minutes, can be extended', by: 'page published by the service' },
    { href: 'https://www.guerrillamail.com/about', rel: 'nofollow noopener', label: 'Guerrilla Mail: messages kept for one hour, addresses with no expiry', by: 'page published by the service' },
  ],
}

export const TEMP_MAIL: Record<Lang, GuideContent> = { fr, en: english }
