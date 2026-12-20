import Link from 'next/link'
import type { GuideContent } from '@/components/pages/Guide'
import { localizedHref } from '@/lib/i18n-routes'
import type { Lang } from '@/lib/translations'

const en = (href: string) => localizedHref(href, 'en')

const fr: GuideContent = {
  path: '/mot-de-passe-compromis',
  metaTitle: 'Mot de passe compromis\u00a0: vérifier s’il a fuité | Veilix',
  title: 'Mot de passe compromis\u00a0: vérifiez s’il a fuité, sans jamais l’envoyer',
  description: 'Vérifiez gratuitement si votre mot de passe apparaît dans une fuite de données, sans le transmettre à personne. Ce que signifie le résultat et que faire ensuite.',
  published: '2026-11-29',
  updated: '2026-11-29',
  breadcrumb: 'Mot de passe compromis',
  schemaBreadcrumb: 'Mot de passe compromis',
  heading: <>Mot de passe compromis&nbsp;: vérifiez s’il a fuité, sans jamais l’envoyer</>,
  intro: <p className="lead">Un mot de passe compromis est un mot de passe qui figure dans une fuite de données connue. Testez le vôtre ci-dessous&nbsp;: la vérification se fait dans votre navigateur, et votre mot de passe n’est transmis à personne, pas même à Veilix.</p>,
  updatedLabel: 'Mis à jour le 29 novembre 2026',
  sections: [
    {
      id: 'fonctionnement',
      title: 'Comment la vérification protège votre mot de passe',
      body: (
        <>
          <ol>
            <li>Votre navigateur calcule l’empreinte SHA-1 du mot de passe, une suite de 40 caractères.</li>
            <li>Seuls les <strong>5 premiers caractères</strong> de cette empreinte sont envoyés à Veilix, qui interroge la base Pwned Passwords sans lui transmettre votre adresse IP.</li>
            <li>La réponse contient des centaines d’empreintes qui commencent par ces 5 caractères. Votre navigateur cherche la vôtre dans cette liste.</li>
          </ol>
          <p>Ni Veilix ni Have I Been Pwned ne peuvent donc savoir quel mot de passe vous avez testé, et rien n’est conservé. Cette méthode, dite d’anonymat k, est celle utilisée par de nombreux gestionnaires de mots de passe.</p>
        </>
      ),
    },
    {
      id: 'que-faire',
      title: <>Votre mot de passe apparaît dans une fuite&nbsp;: que faire&nbsp;?</>,
      body: (
        <ol>
          <li><strong>Changez-le partout</strong> où vous l’utilisez, en commençant par votre boîte mail&nbsp;: c’est elle qui permet de réinitialiser tous vos autres comptes.</li>
          <li><strong>Activez la double authentification</strong> sur vos comptes importants.</li>
          <li><strong>Utilisez un mot de passe différent pour chaque compte</strong>, avec un gestionnaire de mots de passe.</li>
          <li><strong>Vérifiez votre boîte mail</strong>&nbsp;: connexions inconnues, règles de transfert ajoutées, messages envoyés que vous n’avez pas écrits. Notre guide <Link href="/adresse-mail-piratee">adresse mail piratée</Link> détaille les signes et les gestes.</li>
        </ol>
      ),
    },
    {
      id: 'adresse',
      title: <>Mot de passe et adresse email&nbsp;: le duo que cherchent les pirates</>,
      body: (
        <>
          <p>Une fuite contient presque toujours le couple adresse email et mot de passe. Les pirates essaient ensuite ce couple sur des centaines d’autres sites&nbsp;: c’est le «&nbsp;bourrage d’identifiants&nbsp;». Un mot de passe unique bloque l’attaque. Une adresse unique par site la rend encore plus difficile, car l’identifiant volé ne sert nulle part ailleurs.</p>
          <p>C’est le principe de l’<Link href="/alias-email-anonyme">alias email</Link>&nbsp;: une adresse différente pour chaque site, relayée vers votre boîte. Si un site fuite, seul son alias est exposé, vous le désactivez, et vous savez d’où vient la fuite.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    { q: 'Que veut dire «\u00a0mot de passe compromis\u00a0»\u00a0?', a: 'Un mot de passe est compromis quand il figure dans une fuite de données connue. Même s’il vient d’un autre compte, il fait partie des listes que les pirates essaient en premier\u00a0: il ne doit plus être utilisé nulle part.' },
    { q: 'Est-ce risqué de taper mon mot de passe sur cette page\u00a0?', a: 'Non\u00a0: le mot de passe ne quitte pas votre navigateur. Seuls les 5 premiers caractères de son empreinte SHA-1 sont envoyés, ce qui correspond à des centaines de mots de passe différents. La comparaison finale se fait sur votre appareil.' },
    { q: 'Mon mot de passe n’apparaît pas\u00a0: est-il sûr\u00a0?', a: 'Il n’est simplement pas dans les fuites connues de la base Pwned Passwords. Un mot de passe court ou déjà utilisé ailleurs reste fragile\u00a0: il doit être long, unique pour chaque compte, et protégé par la double authentification.' },
    { q: 'D’où viennent les données\u00a0?', a: 'De Pwned Passwords, la base de mots de passe issus de fuites publiée par Have I Been Pwned et consultée par de nombreux services de sécurité.' },
    { q: 'Que faire si mon mot de passe a fuité\u00a0?', a: 'Changez-le sur chaque compte où vous l’utilisez, en commençant par votre boîte mail, puis activez la double authentification. Un gestionnaire de mots de passe aide à avoir un mot de passe différent partout.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: 'https://haveibeenpwned.com/API/v3#PwnedPasswords', rel: 'noopener', label: <>Pwned Passwords&nbsp;: recherche par plage d’empreintes</>, by: 'Have I Been Pwned' },
    { href: 'https://blog.cloudflare.com/validating-leaked-passwords-with-k-anonymity/', rel: 'noopener', label: 'Vérifier les mots de passe ayant fuité avec l’anonymat k', by: 'Cloudflare' },
  ],
}

const english: GuideContent = {
  path: '/en/compromised-password',
  metaTitle: 'Compromised password: check whether it has leaked | Veilix',
  title: 'Compromised password: check whether it has leaked, without ever sending it',
  description: 'Check for free whether your password appears in a data breach, without sending it to anyone. What the result means and what to do next.',
  published: '2026-11-29',
  updated: '2026-11-29',
  breadcrumb: 'Compromised password',
  schemaBreadcrumb: 'Compromised password',
  heading: 'Compromised password: check whether it has leaked, without ever sending it',
  intro: <p className="lead">A compromised password is a password that appears in a known data breach. Test yours below: the check runs in your browser, and your password is not sent to anyone, not even to Veilix.</p>,
  updatedLabel: 'Updated 29 November 2026',
  sections: [
    {
      id: 'fonctionnement',
      title: 'How the check protects your password',
      body: (
        <>
          <ol>
            <li>Your browser calculates the SHA-1 hash of the password, a string of 40 characters.</li>
            <li>Only the <strong>first 5 characters</strong> of this hash are sent to Veilix, which queries the Pwned Passwords database without passing on your IP address.</li>
            <li>The response contains hundreds of hashes that start with these 5 characters. Your browser looks for yours in this list.</li>
          </ol>
          <p>Neither Veilix nor Have I Been Pwned can therefore know which password you tested, and nothing is kept. This method, known as k-anonymity, is the one used by many password managers.</p>
        </>
      ),
    },
    {
      id: 'que-faire',
      title: 'Your password appears in a breach: what should you do?',
      body: (
        <ol>
          <li><strong>Change it everywhere</strong> you use it, starting with your email account: that is the account that lets someone reset all your other accounts.</li>
          <li><strong>Turn on two-factor authentication</strong> on your important accounts.</li>
          <li><strong>Use a different password for each account</strong>, with a password manager.</li>
          <li><strong>Check your email account</strong>: unknown sign-ins, forwarding rules that have been added, sent messages you did not write. Our <Link href={en('/adresse-mail-piratee')}>hacked email address</Link> guide details the signs and the steps to take.</li>
        </ol>
      ),
    },
    {
      id: 'adresse',
      title: 'Password and email address: the pair attackers are after',
      body: (
        <>
          <p>A breach almost always contains the email address and password pair. Attackers then try this pair on hundreds of other sites: this is known as “credential stuffing”. A unique password blocks the attack. A unique address per site makes it even harder, because the stolen username is useless anywhere else.</p>
          <p>That is the principle of the <Link href={en('/alias-email-anonyme')}>email alias</Link>: a different address for each site, forwarded to your inbox. If a site leaks, only its alias is exposed, you switch it off, and you know where the leak came from.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Frequently asked questions',
  faq: [
    { q: 'What does “compromised password” mean?', a: 'A password is compromised when it appears in a known data breach. Even if it comes from another account, it is on the lists attackers try first: it should no longer be used anywhere.' },
    { q: 'Is it risky to type my password on this page?', a: 'No: the password never leaves your browser. Only the first 5 characters of its SHA-1 hash are sent, which match hundreds of different passwords. The final comparison happens on your device.' },
    { q: 'My password does not appear: is it safe?', a: 'It is simply not in the known breaches of the Pwned Passwords database. A short password, or one already used elsewhere, remains weak: it should be long, unique for each account and protected by two-factor authentication.' },
    { q: 'Where does the data come from?', a: 'From Pwned Passwords, the database of passwords from breaches published by Have I Been Pwned and used by many security services.' },
    { q: 'What should I do if my password has leaked?', a: 'Change it on every account where you use it, starting with your email account, then turn on two-factor authentication. A password manager helps you use a different password everywhere.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: 'https://haveibeenpwned.com/API/v3#PwnedPasswords', rel: 'noopener', label: 'Pwned Passwords: searching by hash range', by: 'Have I Been Pwned' },
    { href: 'https://blog.cloudflare.com/validating-leaked-passwords-with-k-anonymity/', rel: 'noopener', label: 'Validating leaked passwords with k-anonymity', by: 'Cloudflare' },
  ],
}

export const MOT_DE_PASSE_COMPROMIS: Record<Lang, GuideContent> = { fr, en: english }
