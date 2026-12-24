import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'

const en = (href: string) => localizedHref(href, 'en')

export const ABUSE_PATH = '/politique-anti-abus'
export const ABUSE_UPDATED = '2026-12-24'

const fr = {
  meta: { title: 'Politique anti-abus | Veilix', description: "Usages interdits, limites d’envoi, contrôles et signalement\u00a0: comment Veilix lutte contre le spam, l’hameçonnage et le harcèlement via ses alias email." },
  articleTitle: 'Politique anti-abus de Veilix',
  breadcrumb: 'Politique anti-abus',
  faq: [
    { q: 'Comment signaler un abus venant d’un alias Veilix\u00a0?', a: "Écrivez à legal@veilix.fr en indiquant l’alias concerné, une description du problème et, si possible, le message reçu avec ses en-têtes complets." },
    { q: 'Veilix peut-il révéler qui se cache derrière un alias\u00a0?', a: "En partie. Veilix ne demande ni nom ni pièce d’identité à l’inscription, mais il détient des données qui peuvent suffire à identifier une personne. Avec un accès à la base de données et à la clé maîtresse, l’adresse de destination d’un alias, l’adresse de contact du compte, ses correspondants, ses expéditeurs bloqués et les sites associés à ses alias avec l’extension navigateur peuvent être déchiffrés sans son titulaire, et l’alias peut être relié à l’identifiant client Stripe du compte, s’il en a un. Hors des prestataires nécessaires au service, Veilix ne communique ces données à un tiers que si la loi l’y oblige, par exemple sur réquisition judiciaire. Il ne peut en revanche ni retrouver la phrase de 12 mots, ni ouvrir le bloc chiffré d’une passkey ou d’un fichier de récupération, et il ne conserve aucune adresse IP de visiteur en clair. Le serveur de messagerie garde l’adresse IP des machines qu’il a bloquées pour abus." },
    { q: 'Que se passe-t-il en cas d’abus confirmé\u00a0?', a: "L’alias concerné est désactivé et la clé du compte peut être suspendue, si possible après avertissement." },
  ],
  h1: 'Politique anti-abus',
  lead: 'Un alias protège votre vie privée. Il ne doit jamais servir à nuire à quelqu’un d’autre. Cette page explique ce qui est interdit sur Veilix, comment le service limite les abus et comment nous signaler un problème.',
  prohibited: {
    title: 'Usages interdits',
    body: (
      <>
        <p>Il est interdit d’utiliser Veilix pour&nbsp;:</p>
        <ul>
          <li>envoyer du <strong>spam</strong>, de l’<strong>hameçonnage</strong> ou des <strong>logiciels malveillants</strong>&nbsp;;</li>
          <li><strong>harceler</strong> une personne ou <strong>usurper une identité</strong>&nbsp;;</li>
          <li><strong>contourner une interdiction</strong> prononcée par un site ou un service&nbsp;;</li>
          <li>diffuser un <strong>contenu illégal</strong>&nbsp;;</li>
          <li>perturber le service, contourner ses limites ou tenter d’accéder aux données d’autrui.</li>
        </ul>
        <p>Ces règles font partie des <Link href="/conditions-utilisation">conditions d’utilisation</Link> que chaque utilisateur accepte à l’inscription.</p>
      </>
    ),
  },
  prevention: {
    title: 'Ce que Veilix fait pour les prévenir',
    limitsTitle: 'Des limites d’envoi',
    limits: 'Le nombre de messages relayés est limité par alias et par compte, et le nombre de réponses par compte. La création d’alias est elle aussi limitée. Ces seuils protègent le service et sa réputation auprès des fournisseurs de messagerie, sans gêner un usage normal.',
    checksTitle: 'Des contrôles sur chaque message reçu',
    checks: 'Avant d’être relayé, chaque message passe par les contrôles anti-usurpation (SPF, DKIM, DMARC) et anti-spam. Les doublons sont écartés.',
    bouncesTitle: 'Une surveillance des rebonds et des signalements',
    bounces: 'Les rebonds sont suivis automatiquement\u00a0: lorsqu’une adresse de destination n’existe plus ou refuse durablement les messages, les envois vers celle-ci sont suspendus. Les signalements de spam que Microsoft nous transmet (Outlook.com, Hotmail) sont lus à la main.',
  },
  report: {
    title: 'Signaler un abus',
    body: (
      <>
        <p>Si vous recevez du spam, une tentative d’hameçonnage ou des messages de harcèlement venant d’une adresse en <code>@alias.veilix.fr</code>, écrivez à <a href="mailto:legal@veilix.fr">legal@veilix.fr</a> en précisant&nbsp;:</p>
        <ul>
          <li>l’<strong>alias</strong> concerné&nbsp;;</li>
          <li>une <strong>description</strong> du problème&nbsp;;</li>
          <li>si possible, le <strong>message reçu</strong> avec ses en-têtes complets.</li>
        </ul>
        <p>Pour une faille de sécurité dans Veilix lui-même, écrivez plutôt à <a href="mailto:security@veilix.fr">security@veilix.fr</a> (voir la page <Link href="/securite">Sécurité</Link>).</p>
      </>
    ),
  },
  handling: {
    title: 'Notre traitement',
    body: (
      <>
        <p>Chaque signalement est examiné. En cas d’abus confirmé, l’alias concerné est <strong>désactivé</strong> et la clé du compte peut être <strong>suspendue</strong>, si possible après avertissement. Un alias désactivé ne relaie plus aucun message.</p>
        <div className="note">
          <p>Veilix ne demande pas l’identité de ses utilisateurs à l’inscription, mais il détient des données qui peuvent permettre de les identifier, comme l’adresse de destination d’un alias. Hors des prestataires nécessaires au service, Veilix ne communique ces données à un tiers que si la loi l’y oblige, par exemple sur réquisition judiciaire. La page <Link href="/transparence">Transparence</Link> décrit les données conservées.</p>
        </div>
      </>
    ),
  },
  authorities: {
    title: 'Signalement aux autorités',
    body: <p>Pour une infraction pénale, vous pouvez aussi contacter la police, la gendarmerie ou la plateforme <a href="https://www.internet-signalement.gouv.fr">PHAROS</a>.</p>,
  },
  faqSection: { title: 'Questions fréquentes' },
}

const enContent: typeof fr = {
  meta: { title: 'Anti-abuse policy | Veilix', description: 'Prohibited uses, sending limits, automatic checks and reporting: how Veilix prevents its email aliases from being used for spam, phishing or harassment.' },
  articleTitle: 'Veilix anti-abuse policy',
  breadcrumb: 'Anti-abuse policy',
  faq: [
    { q: 'How do I report abuse coming from a Veilix alias?', a: 'Write to legal@veilix.fr stating the alias concerned, a description of the problem and, if possible, the message received with its full headers.' },
    { q: 'Can Veilix reveal who is behind an alias?', a: 'In part. Veilix asks for no name or identity document at signup, but it holds data that may be enough to identify a person. With access to the database and the master key, the destination address of an alias, the contact address of the account, its correspondents, its blocked senders and the sites linked to its aliases with the browser extension can be decrypted without its holder, and the alias can be linked to the account’s Stripe customer identifier, if it has one. Apart from the providers needed to run the service, Veilix only discloses this data to a third party when the law requires it, for example at the request of the judicial authorities. On the other hand, it cannot recover the 12-word phrase or open the encrypted blob of a passkey or a recovery file, and it keeps no visitor IP address in plain text. The mail server keeps the IP address of the machines it has blocked for abuse.' },
    { q: 'What happens when abuse is confirmed?', a: 'The alias concerned is deactivated and the account’s key may be suspended, after a warning where possible.' },
  ],
  h1: 'Anti-abuse policy',
  lead: 'An alias protects your privacy. It must never be used to harm anyone else. This page explains what is prohibited on Veilix, how the service limits abuse and how to report a problem to us.',
  prohibited: {
    title: 'Prohibited uses',
    body: (
      <>
        <p>You may not use Veilix to:</p>
        <ul>
          <li>send <strong>spam</strong>, <strong>phishing</strong> or <strong>malware</strong>;</li>
          <li><strong>harass</strong> a person or <strong>impersonate someone</strong>;</li>
          <li><strong>get around a ban</strong> imposed by a website or a service;</li>
          <li>distribute <strong>illegal content</strong>;</li>
          <li>disrupt the service, get around its limits or attempt to access other people’s data.</li>
        </ul>
        <p>These rules are part of the <Link href={en('/conditions-utilisation')}>terms of use</Link> that every user accepts when signing up.</p>
      </>
    ),
  },
  prevention: {
    title: 'What Veilix does to prevent them',
    limitsTitle: 'Sending limits',
    limits: 'The number of messages relayed is limited per alias and per account, and the number of replies per account. Alias creation is limited too. These thresholds protect the service and its reputation with email providers, without getting in the way of normal use.',
    checksTitle: 'Checks on every message received',
    checks: 'Before it is relayed, each message goes through anti-spoofing (SPF, DKIM, DMARC) and anti-spam checks. Duplicates are discarded.',
    bouncesTitle: 'Monitoring of bounces and reports',
    bounces: 'Bounces are tracked automatically: when a destination address no longer exists or keeps refusing messages, sending to that address is suspended. The spam reports Microsoft forwards to us (Outlook.com, Hotmail) are read by hand.',
  },
  report: {
    title: 'Report abuse',
    body: (
      <>
        <p>If you receive spam, a phishing attempt or harassing messages from an <code>@alias.veilix.fr</code> address, write to <a href="mailto:legal@veilix.fr">legal@veilix.fr</a> and include:</p>
        <ul>
          <li>the <strong>alias</strong> concerned;</li>
          <li>a <strong>description</strong> of the problem;</li>
          <li>if possible, the <strong>message received</strong> with its full headers.</li>
        </ul>
        <p>For a security flaw in Veilix itself, write to <a href="mailto:security@veilix.fr">security@veilix.fr</a> instead (see the <Link href={en('/securite')}>Security</Link> page).</p>
      </>
    ),
  },
  handling: {
    title: 'How we handle reports',
    body: (
      <>
        <p>Every report is reviewed. If abuse is confirmed, the alias concerned is <strong>deactivated</strong> and the account’s key may be <strong>suspended</strong>, after a warning where possible. A deactivated alias no longer relays any messages.</p>
        <div className="note">
          <p>Veilix does not ask for the identity of its users at signup, but it holds data that may make it possible to identify them, such as the destination address of an alias. Apart from the providers needed to run the service, Veilix only discloses this data to a third party when the law requires it, for example at the request of the judicial authorities. The <Link href={en('/transparence')}>Transparency</Link> page describes the data kept.</p>
        </div>
      </>
    ),
  },
  authorities: {
    title: 'Reporting to the authorities',
    body: <p>For a criminal offence, you can also contact the police, the gendarmerie or the French <a href="https://www.internet-signalement.gouv.fr" hrefLang="fr">PHAROS</a> platform (in French).</p>,
  },
  faqSection: { title: 'Frequently asked questions' },
}

export const ANTI_ABUSE = { fr, en: enContent }
