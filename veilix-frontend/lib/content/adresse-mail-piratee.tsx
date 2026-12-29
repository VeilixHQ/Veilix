import Link from 'next/link'
import { GuideTable, type GuideContent } from '@/components/pages/Guide'
import { localizedHref } from '@/lib/i18n-routes'
import type { Lang } from '@/lib/translations'

const en = (href: string) => localizedHref(href, 'en')

const fr: GuideContent = {
  path: '/adresse-mail-piratee',
  metaTitle: 'Comment savoir si mon adresse mail a été piratée\u00a0? | Veilix',
  title: 'Comment savoir si mon adresse mail a été piratée, et que faire\u00a0?',
  description: 'Votre adresse mail a-t-elle été piratée\u00a0? Testez-la gratuitement sur Have I Been Pwned, repérez les 6 signes et suivez les 6 gestes à faire tout de suite.',
  published: '2026-11-29',
  updated: '2026-12-24',
  breadcrumb: 'Adresse mail piratée',
  schemaBreadcrumb: 'Adresse mail piratée',
  heading: <>Comment savoir si mon adresse mail a été piratée, et que faire&nbsp;?</>,
  intro: <p className="lead"><strong>Pour savoir si votre adresse mail a été piratée, saisissez-la sur Have I Been Pwned ou Mozilla Monitor (gratuit)&nbsp;: ils indiquent si elle figure dans une fuite de données.</strong> Si votre boîte elle-même est piratée, des signes ne trompent pas&nbsp;: connexion inconnue, messages envoyés que vous n’avez pas écrits, règle de transfert ajoutée. Voici comment vérifier chaque cas, puis quoi faire.</p>,
  updatedLabel: 'Mis à jour le 24 décembre 2026',
  sections: [
    {
      id: 'fuite',
      title: '1. Vérifier si votre adresse figure dans une fuite',
      body: (
        <>
          <p>Deux services gratuits font référence&nbsp;:</p>
          <ul>
            <li><a href="https://haveibeenpwned.com/" rel="noopener">Have I Been Pwned</a>&nbsp;: vous saisissez votre adresse, le site liste les fuites connues qui la contiennent, avec la date et les données exposées (mot de passe, téléphone, adresse postale…).</li>
            <li><a href="https://monitor.mozilla.org/" rel="noopener">Mozilla Monitor</a>&nbsp;: le service de Mozilla, qui s’appuie sur les mêmes données et peut vous prévenir des nouvelles fuites.</li>
          </ul>
          <p>Apparaître dans une fuite ne veut pas dire que votre boîte est piratée. Cela veut dire qu’un site où vous aviez un compte a perdu ses données. Le risque dépend de ce qui a fuité&nbsp;: si un mot de passe en faisait partie, changez-le partout où vous l’utilisez. Vous pouvez tester un mot de passe sans le dévoiler avec notre <Link href="/mot-de-passe-compromis">vérificateur de mot de passe compromis</Link>.</p>
        </>
      ),
    },
    {
      id: 'signes',
      title: '2. Les signes d’une boîte mail piratée',
      body: (
        <ul>
          <li>Une <strong>alerte de connexion</strong> depuis un appareil ou un pays que vous ne connaissez pas.</li>
          <li>Des <strong>messages envoyés</strong> que vous n’avez pas écrits, ou des contacts qui reçoivent des mails étranges «&nbsp;de votre part&nbsp;».</li>
          <li>Une <strong>règle de transfert ou un filtre</strong> que vous n’avez pas créé&nbsp;: c’est une technique courante pour lire vos mails en silence.</li>
          <li>Un <strong>numéro ou une adresse de récupération</strong> modifiés.</li>
          <li>Des <strong>mails de réinitialisation de mot de passe</strong> que vous n’avez pas demandés, sur d’autres sites.</li>
          <li>Un mot de passe qui <strong>ne fonctionne plus</strong>.</li>
        </ul>
      ),
    },
    {
      id: 'que-faire',
      title: '3. Que faire tout de suite',
      body: (
        <>
          <ol>
            <li><strong>Changez le mot de passe</strong> de votre boîte mail pour un mot de passe long et unique. Si vous ne pouvez plus vous connecter, utilisez la procédure de récupération de votre fournisseur.</li>
            <li><strong>Déconnectez tous les appareils</strong> depuis les paramètres de sécurité du compte.</li>
            <li><strong>Supprimez les règles de transfert et les filtres</strong> que vous ne reconnaissez pas, et vérifiez vos informations de récupération.</li>
            <li><strong>Activez la double authentification.</strong></li>
            <li><strong>Changez les mots de passe des comptes importants</strong> (banque, achats, réseaux sociaux)&nbsp;: la boîte mail permet de les réinitialiser.</li>
            <li><strong>Prévenez vos contacts</strong> si des messages ont été envoyés en votre nom.</li>
          </ol>
          <div className="note">
            <p>Dans les semaines qui suivent une fuite, les faux mails se multiplient&nbsp;: faux colis, fausse banque, faux remboursement. Ne cliquez sur aucun lien inattendu, même s’il cite un service dont vous êtes client.</p>
          </div>
        </>
      ),
    },
    {
      id: 'selon-la-donnee',
      title: '4. Que faire selon ce qui a fuité',
      body: (
        <>
          <p>Le service de vérification indique les données exposées. Commencez par la plus sensible.</p>
          <GuideTable
            lang="fr"
            head={['Donnée exposée', 'Le risque', 'À faire']}
            rows={[
              ['Adresse e-mail seule', 'Plus de spam et de faux messages', 'Rien à changer d’urgence, méfiez-vous des liens'],
              ['Mot de passe', 'Quelqu’un l’essaie sur vos autres comptes', 'Le changer partout où il sert, activer la double authentification'],
              ['Numéro de téléphone', 'Faux SMS et faux conseillers', 'Ne jamais donner un code reçu par SMS'],
              ['IBAN', 'Prélèvement que vous n’avez pas autorisé', 'Surveiller vos comptes et prévenir votre banque'],
              ['Pièce d’identité', 'Usurpation d’identité', 'Garder la preuve de la fuite et demander conseil sur 17Cyber'],
            ]}
          />
          <p>En France, le service public <a href="https://17cyber.gouv.fr/" rel="noopener">17Cyber</a> pose un diagnostic gratuit et vous oriente, à toute heure.</p>
        </>
      ),
    },
    {
      id: 'eviter',
      title: '5. Éviter que la prochaine fuite expose votre vraie adresse',
      body: (
        <>
          <p>Une adresse donnée partout finit dans plusieurs fuites, puis dans les listes de spam et d’hameçonnage. Si c’est déjà le cas, notre guide explique comment <Link href="/blog/arreter-le-spam">arrêter le spam</Link>. La parade est de ne plus la donner&nbsp;: un <Link href="/alias-email-anonyme">alias email</Link> différent pour chaque site, relayé vers votre boîte.</p>
          <ul>
            <li>Si un site fuite, seul son alias est exposé&nbsp;: vous le <strong>désactivez</strong> et le spam s’arrête.</li>
            <li>Vous savez <strong>quel site</strong> a laissé fuiter l’adresse.</li>
            <li>Un faux mail qui arrive sur l’alias de votre banque alors qu’il prétend venir d’un transporteur se repère tout de suite.</li>
          </ul>
          <p>Pour l’actualité des fuites et des piratages, consultez notre <Link href="/blog">blog</Link>. Pour comparer les services d’alias, voyez le <Link href="/comparatif/meilleurs-alias-email">comparatif</Link>.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    { q: 'Comment savoir si mon adresse mail a été piratée\u00a0?', a: 'Deux vérifications. 1) Saisissez l’adresse sur Have I Been Pwned ou Mozilla Monitor pour savoir si elle figure dans une fuite de données. 2) Dans votre boîte, cherchez une connexion inconnue, des messages envoyés que vous n’avez pas écrits ou une règle de transfert ajoutée. Un seul de ces signes suffit pour changer le mot de passe.' },
    { q: 'Comment savoir si mon mail a été piraté gratuitement\u00a0?', a: 'Have I Been Pwned et Mozilla Monitor sont gratuits\u00a0: saisissez votre adresse pour voir les fuites connues qui la contiennent. Pour la boîte elle-même, consultez l’historique des connexions dans les paramètres de sécurité de votre messagerie.' },
    { q: 'Que faire si mon adresse mail a été piratée\u00a0?', a: 'Changez le mot de passe pour un mot de passe long et unique, déconnectez tous les appareils, supprimez les règles de transfert inconnues, activez la double authentification, puis changez les mots de passe des comptes importants et prévenez vos contacts.' },
    { q: 'Comment savoir si mon adresse mail a fuité\u00a0?', a: 'Saisissez-la sur Have I Been Pwned ou Mozilla Monitor\u00a0: ces services gratuits indiquent dans quelles fuites de données connues elle apparaît, avec la date et le type de données exposées.' },
    { q: 'Mon adresse est dans une fuite\u00a0: ma boîte est-elle piratée\u00a0?', a: 'Pas forcément. Cela signifie qu’un site où vous aviez un compte a perdu ses données. Votre boîte n’est piratée que si quelqu’un s’y connecte\u00a0: changez le mot de passe s’il a pu fuiter, et surveillez les signes décrits sur cette page.' },
    { q: 'Peut-on supprimer son adresse d’une fuite\u00a0?', a: 'Non\u00a0: une fois copiées, les données circulent. On peut seulement rendre l’adresse moins utile aux pirates, avec un mot de passe unique et la double authentification, ou utiliser des adresses différentes pour chaque site à l’avenir.' },
    { q: 'Pourquoi je reçois plus de spam et de faux mails\u00a0?', a: 'Les adresses issues de fuites sont revendues et réutilisées pour le spam et l’hameçonnage. Un faux mail qui cite un service dont vous êtes client n’est pas une preuve qu’il est authentique.' },
    { q: 'Faut-il changer d’adresse mail\u00a0?', a: 'Rarement\u00a0: c’est long et toutes vos inscriptions en dépendent. Il vaut mieux sécuriser la boîte actuelle et, pour les nouvelles inscriptions, donner un alias par site plutôt que votre adresse.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: 'https://haveibeenpwned.com/', rel: 'noopener', label: 'Have I Been Pwned', by: 'Troy Hunt' },
    { href: 'https://monitor.mozilla.org/', rel: 'noopener', label: 'Mozilla Monitor', by: 'Mozilla' },
    { href: 'https://17cyber.gouv.fr/', rel: 'noopener', label: '17Cyber', by: 'service public' },
  ],
}

const english: GuideContent = {
  path: '/en/hacked-email-address',
  metaTitle: 'How do I know if my email address has been hacked? | Veilix',
  title: 'How can I tell if my email address has been hacked, and what should I do?',
  description: 'Has your email address been hacked? Check it for free on Have I Been Pwned, spot the 6 signs and follow the 6 steps to take right away.',
  published: '2026-11-29',
  updated: '2026-12-24',
  breadcrumb: 'Hacked email address',
  schemaBreadcrumb: 'Hacked email address',
  heading: 'How can I tell if my email address has been hacked, and what should I do?',
  intro: <p className="lead"><strong>To find out if your email address has been hacked, enter it on Have I Been Pwned or Mozilla Monitor (free): they tell you whether it appears in a data breach.</strong> If your inbox itself has been hacked, some signs are unmistakable: an unknown sign-in, sent messages you did not write, a forwarding rule you did not add. Here is how to check each case, then what to do.</p>,
  updatedLabel: 'Updated 24 December 2026',
  sections: [
    {
      id: 'fuite',
      title: '1. Check whether your address appears in a breach',
      body: (
        <>
          <p>Two free services are the reference:</p>
          <ul>
            <li><a href="https://haveibeenpwned.com/" rel="noopener">Have I Been Pwned</a>: you enter your address and the site lists the known breaches that contain it, with the date and the data exposed (password, phone number, postal address…).</li>
            <li><a href="https://monitor.mozilla.org/" rel="noopener">Mozilla Monitor</a>: Mozilla’s service, which relies on the same data and can alert you to new breaches.</li>
          </ul>
          <p>Appearing in a breach does not mean your inbox has been hacked. It means that a site where you had an account lost its data. The risk depends on what leaked: if a password was part of it, change it everywhere you use it. You can test a password without revealing it with our <Link href={en('/mot-de-passe-compromis')}>compromised password checker</Link>.</p>
        </>
      ),
    },
    {
      id: 'signes',
      title: '2. The signs of a hacked email account',
      body: (
        <ul>
          <li>A <strong>sign-in alert</strong> from a device or a country you do not recognise.</li>
          <li><strong>Sent messages</strong> you did not write, or contacts receiving strange emails “from you”.</li>
          <li>A <strong>forwarding rule or filter</strong> you did not create: it is a common technique for reading your emails silently.</li>
          <li>A <strong>recovery phone number or address</strong> that has been changed.</li>
          <li><strong>Password reset emails</strong> you did not request, on other sites.</li>
          <li>A password that <strong>no longer works</strong>.</li>
        </ul>
      ),
    },
    {
      id: 'que-faire',
      title: '3. What to do right away',
      body: (
        <>
          <ol>
            <li><strong>Change the password</strong> of your email account to a long, unique password. If you can no longer sign in, use your provider’s recovery procedure.</li>
            <li><strong>Sign out of all devices</strong> from the account’s security settings.</li>
            <li><strong>Delete forwarding rules and filters</strong> you do not recognise, and check your recovery information.</li>
            <li><strong>Turn on two-factor authentication.</strong></li>
            <li><strong>Change the passwords of your important accounts</strong> (bank, shopping, social networks): your email account can be used to reset them.</li>
            <li><strong>Warn your contacts</strong> if messages were sent in your name.</li>
          </ol>
          <div className="note">
            <p>In the weeks after a breach, fake emails multiply: fake parcels, fake bank, fake refund. Do not click any unexpected link, even if it mentions a service you use.</p>
          </div>
        </>
      ),
    },
    {
      id: 'selon-la-donnee',
      title: '4. What to do depending on what leaked',
      body: (
        <>
          <p>The checking service lists the data exposed. Start with the most sensitive.</p>
          <GuideTable
            lang="en"
            head={['Data exposed', 'The risk', 'What to do']}
            rows={[
              ['Email address only', 'More spam and fake messages', 'Nothing urgent to change, be wary of links'],
              ['Password', 'Someone tries it on your other accounts', 'Change it everywhere you use it, turn on two-factor authentication'],
              ['Phone number', 'Fake text messages and fake advisers', 'Never share a code received by text message'],
              ['Bank account number', 'A payment you did not authorise', 'Watch your accounts and tell your bank'],
              ['Identity document', 'Identity theft', 'Keep proof of the breach and ask your national cybercrime service for advice'],
            ]}
          />
        </>
      ),
    },
    {
      id: 'eviter',
      title: '5. Keep the next breach from exposing your real address',
      body: (
        <>
          <p>An address given out everywhere ends up in several breaches, then in spam and phishing lists. If that has already happened, our guide explains how to <Link href="/en/blog/stop-spam-emails">stop spam emails</Link>. The answer is to stop giving it out: a different <Link href={en('/alias-email-anonyme')}>email alias</Link> for each site, forwarded to your inbox.</p>
          <ul>
            <li>If a site leaks, only its alias is exposed: you <strong>switch it off</strong> and the spam stops.</li>
            <li>You know <strong>which site</strong> leaked the address.</li>
            <li>A fake email that arrives on your bank’s alias while claiming to come from a delivery company is spotted immediately.</li>
          </ul>
          <p>For news on breaches and hacks, see our <Link href={en('/blog')}>blog</Link>. To compare alias services, see the <Link href={en('/comparatif/meilleurs-alias-email')}>comparison</Link>.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Frequently asked questions',
  faq: [
    { q: 'How do I know if my email address has been hacked?', a: 'Two checks. 1) Enter the address on Have I Been Pwned or Mozilla Monitor to find out whether it appears in a data breach. 2) In your inbox, look for an unknown sign-in, sent messages you did not write or a forwarding rule that has been added. Any one of these signs is reason enough to change the password.' },
    { q: 'How can I check for free if my email has been hacked?', a: 'Have I Been Pwned and Mozilla Monitor are free: enter your address to see the known breaches that contain it. For the inbox itself, check the sign-in history in your email account’s security settings.' },
    { q: 'What should I do if my email address has been hacked?', a: 'Change the password to a long, unique one, sign out of all devices, delete unknown forwarding rules, turn on two-factor authentication, then change the passwords of your important accounts and warn your contacts.' },
    { q: 'How do I know if my email address has leaked?', a: 'Enter it on Have I Been Pwned or Mozilla Monitor: these free services tell you which known data breaches it appears in, with the date and the type of data exposed.' },
    { q: 'My address is in a breach: has my inbox been hacked?', a: 'Not necessarily. It means that a site where you had an account lost its data. Your inbox is only hacked if someone signs in to it: change the password if it may have leaked, and watch for the signs described on this page.' },
    { q: 'Can I remove my address from a breach?', a: 'No: once copied, the data keeps circulating. You can only make the address less useful to attackers, with a unique password and two-factor authentication, or use a different address for each site in future.' },
    { q: 'Why am I getting more spam and fake emails?', a: 'Addresses from breaches are sold on and reused for spam and phishing. A fake email that mentions a service you use is no proof that it is genuine.' },
    { q: 'Should I change my email address?', a: 'Rarely: it takes a long time and all your sign-ups depend on it. It is better to secure your current inbox and, for new sign-ups, give one alias per site rather than your address.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: 'https://haveibeenpwned.com/', rel: 'noopener', label: 'Have I Been Pwned', by: 'Troy Hunt' },
    { href: 'https://monitor.mozilla.org/', rel: 'noopener', label: 'Mozilla Monitor', by: 'Mozilla' },
  ],
}

export const ADRESSE_MAIL_PIRATEE: Record<Lang, GuideContent> = { fr, en: english }
