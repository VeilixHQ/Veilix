import Link from 'next/link'
import { GuideTable, type GuideContent } from '@/components/pages/Guide'
import { localizedHref } from '@/lib/i18n-routes'
import type { Lang } from '@/lib/translations'

const en = (href: string) => localizedHref(href, 'en')

const fr: GuideContent = {
  path: '/email-jetable',
  metaTitle: 'Email jetable\u00a0: limites et alternative durable | Veilix',
  title: 'Email jetable ou alias\u00a0: lequel choisir pour protéger votre adresse\u00a0?',
  description: 'Mail jetable, email temporaire ou alias\u00a0: à quoi sert chaque solution, leurs limites, et quand préférer un alias durable pour protéger votre adresse.',
  published: '2026-11-28',
  updated: '2026-12-23',
  breadcrumb: 'E-mail jetable',
  schemaBreadcrumb: 'Email jetable',
  heading: <>Email jetable ou alias&nbsp;: lequel choisir pour protéger votre adresse&nbsp;?</>,
  intro: <p className="lead">Un email jetable, qu’on appelle aussi adresse mail temporaire, mail éphémère, mail poubelle ou fausse adresse mail, sert à s’inscrire quelque part sans donner sa vraie adresse. C’est pratique pour un usage unique, mais risqué pour tout compte que vous comptez garder. L’alias email répond au même besoin, en durable.</p>,
  updatedLabel: 'Mis à jour le 23 décembre 2026',
  sections: [
    {
      id: 'definition',
      title: <>Qu’est-ce qu’un email jetable&nbsp;?</>,
      body: (
        <>
          <p>Un email jetable est une adresse créée en un instant, sans inscription, par un service d’email temporaire. Vous la donnez à un site, vous lisez le message reçu (un lien de confirmation, un code), puis vous l’oubliez.</p>
          <p>Selon le service, l’adresse expire au bout de quelques minutes ou de quelques jours, ou reste ouverte sans mot de passe&nbsp;: toute personne qui connaît son nom peut alors lire les messages.</p>
        </>
      ),
    },
    {
      id: 'quand',
      title: 'Quand l’email jetable suffit',
      body: (
        <>
          <ul>
            <li>Télécharger un document ou un livre blanc une seule fois.</li>
            <li>Obtenir un code de réduction ponctuel.</li>
            <li>Accéder à un wifi public qui demande une adresse.</li>
            <li>Tester un service que vous ne garderez pas.</li>
          </ul>
          <p>Dans ces cas, un service gratuit d’email temporaire fait très bien l’affaire&nbsp;: nous comparons les plus connus dans notre guide <Link href="/temp-mail">temp mail</Link>.</p>
        </>
      ),
    },
    {
      id: 'limites',
      title: 'Les limites de l’email jetable',
      body: (
        <ul>
          <li><strong>Messages perdus</strong>&nbsp;: une facture, une confirmation de commande ou une alerte de sécurité arrivée après l’expiration ne vous parvient jamais.</li>
          <li><strong>Compte irrécupérable</strong>&nbsp;: si vous oubliez votre mot de passe, la réinitialisation part vers une adresse qui n’existe plus.</li>
          <li><strong>Boîte souvent publique</strong>&nbsp;: sans mot de passe, quelqu’un d’autre peut lire vos messages et réinitialiser votre compte à votre place.</li>
          <li><strong>Domaines bloqués</strong>&nbsp;: de nombreux sites refusent les adresses des services jetables qu’ils connaissent.</li>
          <li><strong>Réponse difficile</strong>&nbsp;: selon le service, vous ne pouvez pas répondre, ou alors depuis une adresse que tout le monde peut utiliser.</li>
        </ul>
      ),
    },
    {
      id: 'alias',
      title: 'L’alias, une adresse jetable qui dure',
      body: (
        <>
          <p>Un <Link href="/alias-email-anonyme">alias email</Link> garde l’avantage principal de l’adresse jetable (le site ne connaît pas votre adresse) sans ses inconvénients&nbsp;:</p>
          <ul>
            <li>il reste actif tant que vous le souhaitez et relaie les messages vers <strong>votre propre boîte</strong>, que vous seul lisez&nbsp;;</li>
            <li>vous pouvez <strong>répondre</strong> depuis l’alias <Link href="/blog/envoyer-un-mail-anonyme">sans révéler votre adresse</Link>&nbsp;;</li>
            <li>vous le <strong>désactivez</strong> en un clic s’il reçoit du spam ou s’il fuite&nbsp;;</li>
            <li>un alias par site vous montre <strong>qui a revendu ou laissé fuiter</strong> votre adresse.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'comparatif',
      title: <>Email jetable, alias Gmail ou alias dédié&nbsp;: le comparatif</>,
      body: (
        <>
          <GuideTable
            lang="fr"
            head={['Critère', 'Email jetable', 'Alias Gmail avec +', 'Alias dédié (Veilix)']}
            rows={[
              ['Durée de vie', 'Minutes à quelques jours', 'Permanente', 'Tant que vous le gardez actif'],
              ['Qui peut lire les messages', 'Souvent toute personne qui connaît l’adresse', 'Vous', 'Vous'],
              ['Adresse personnelle cachée', 'Oui', 'Non, elle reste lisible avant le +', 'Oui'],
              ['Répondre', 'Rarement', 'Oui, depuis votre adresse réelle', 'Oui, depuis l’alias'],
              ['Récupérer un compte', 'Incertain\u00a0: adresse expirée ou lisible par d’autres', 'Oui', 'Oui'],
              ['Couper les messages', 'Selon le service', 'Par filtres', 'Désactivation en un clic'],
              ['Prix', 'Gratuit', 'Gratuit', '4,50 € par mois ou 36 € par an'],
            ]}
          />
          <p>Les services d’email temporaire répondent bien au besoin ponctuel. Ils ne sont pas conçus pour les comptes que vous gardez&nbsp;: banque, administration, achats, réseaux sociaux.</p>
        </>
      ),
    },
    {
      id: 'choisir',
      title: <>Quelle solution choisir&nbsp;?</>,
      body: (
        <>
          <ol>
            <li><strong>Usage unique et sans importance</strong>&nbsp;: un email jetable gratuit suffit.</li>
            <li><strong>Compte que vous garderez</strong> (boutique, newsletter, service en ligne)&nbsp;: un alias, pour pouvoir le couper plus tard sans perdre l’accès.</li>
            <li><strong>Comptes sensibles</strong> (banque, impôts, santé)&nbsp;: votre adresse habituelle, protégée par un mot de passe fort et la double authentification.</li>
          </ol>
          <p>Les différences entre services d’alias, dont SimpleLogin, Proton Pass et Firefox Relay, sont détaillées dans notre <Link href="/comparatif/meilleurs-alias-email">comparatif</Link>. Les prix de Veilix sont sur la page <Link href="/pricing">Tarifs</Link>, avec un essai gratuit de 14 jours.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    { q: 'Comment créer une adresse mail jetable\u00a0?', a: 'Il suffit d’ouvrir un service d’email temporaire\u00a0: une adresse est générée immédiatement, sans inscription. Elle expire ensuite, ou reste accessible à quiconque connaît son nom selon le service. Pour un compte que vous comptez garder, préférez un alias.' },
    { q: 'Une adresse mail jetable est-elle sécurisée\u00a0?', a: 'Elle protège votre adresse personnelle, mais pas vos messages\u00a0: sur de nombreux services, la boîte n’a pas de mot de passe et toute personne qui connaît l’adresse peut la lire. N’y recevez jamais de code de connexion, de facture ou de document personnel.' },
    { q: 'Peut-on transformer une adresse jetable en vraie adresse\u00a0?', a: 'Non. Une adresse jetable dépend du service qui l’a créée et de sa durée de vie. Si un compte important y est rattaché, changez l’adresse du compte dès que possible pour un alias ou votre adresse habituelle.' },
    { q: 'Un alias est-il gratuit\u00a0?', a: 'Certains services proposent quelques alias gratuits. Veilix est payant\u00a0: 4,50 € par mois ou 36 € par an pour 100 alias actifs, avec un essai gratuit de 14 jours.' },
    { q: 'Un site peut-il refuser un alias\u00a0?', a: 'C’est possible\u00a0: certains sites refusent les domaines d’alias ou d’adresses jetables qu’ils connaissent. Dans ce cas, utilisez votre adresse habituelle. Les domaines personnalisés du Pack de lancement de Veilix contournent ce problème\u00a0: vos alias portent alors votre propre nom de domaine.' },
  ],
}

const english: GuideContent = {
  path: '/en/disposable-email',
  metaTitle: 'Disposable email: limits and a lasting alternative | Veilix',
  title: 'Disposable email or alias: which should you use to protect your address?',
  description: 'Disposable email, temporary email or alias: what each one is for, their limits, and when a lasting alias is the better way to protect your address.',
  published: '2026-11-28',
  updated: '2026-12-23',
  breadcrumb: 'Disposable email',
  schemaBreadcrumb: 'Disposable email',
  heading: 'Disposable email or alias: which should you use to protect your address?',
  intro: <p className="lead">A disposable email address, also called a temporary email, throwaway email, burner email or fake email address, lets you sign up somewhere without giving your real address. It is handy for one-off use, but risky for any account you intend to keep. An email alias meets the same need, for the long term.</p>,
  updatedLabel: 'Updated 23 December 2026',
  sections: [
    {
      id: 'definition',
      title: 'What is a disposable email address?',
      body: (
        <>
          <p>A disposable email address is created in an instant, with no sign-up, by a temporary email service. You give it to a site, read the message you receive (a confirmation link, a code), then forget about it.</p>
          <p>Depending on the service, the address expires after a few minutes or a few days, or stays open with no password: anyone who knows its name can then read the messages.</p>
        </>
      ),
    },
    {
      id: 'quand',
      title: 'When a disposable email is enough',
      body: (
        <>
          <ul>
            <li>Downloading a document or a white paper once.</li>
            <li>Getting a one-off discount code.</li>
            <li>Connecting to public Wi-Fi that asks for an address.</li>
            <li>Trying a service you will not keep.</li>
          </ul>
          <p>In these cases, a free temporary email service does the job perfectly well: we compare the best-known ones in our <Link href={en('/temp-mail')}>temp mail</Link> guide.</p>
        </>
      ),
    },
    {
      id: 'limites',
      title: 'The limits of disposable email',
      body: (
        <ul>
          <li><strong>Lost messages</strong>: an invoice, an order confirmation or a security alert that arrives after the address has expired never reaches you.</li>
          <li><strong>Unrecoverable account</strong>: if you forget your password, the reset link goes to an address that no longer exists.</li>
          <li><strong>Often a public inbox</strong>: with no password, someone else can read your messages and reset your account in your place.</li>
          <li><strong>Blocked domains</strong>: many sites reject addresses from the disposable email services they know.</li>
          <li><strong>Hard to reply</strong>: depending on the service, you cannot reply, or only from an address anyone can use.</li>
        </ul>
      ),
    },
    {
      id: 'alias',
      title: 'An alias: a disposable address that lasts',
      body: (
        <>
          <p>An <Link href={en('/alias-email-anonyme')}>email alias</Link> keeps the main advantage of a disposable address (the site does not know your address) without its drawbacks:</p>
          <ul>
            <li>it stays active for as long as you want and forwards messages to <strong>your own inbox</strong>, which only you read;</li>
            <li>you can <strong>reply</strong> from the alias <Link href="/en/blog/send-anonymous-email">without revealing your address</Link>;</li>
            <li>you <strong>switch it off</strong> in one click if it receives spam or leaks;</li>
            <li>one alias per site shows you <strong>who sold or leaked</strong> your address.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'comparatif',
      title: 'Disposable email, Gmail alias or dedicated alias: the comparison',
      body: (
        <>
          <GuideTable
            lang="en"
            head={['Criterion', 'Disposable email', 'Gmail alias with +', 'Dedicated alias (Veilix)']}
            rows={[
              ['Lifespan', 'Minutes to a few days', 'Permanent', 'For as long as you keep it active'],
              ['Who can read the messages', 'Often anyone who knows the address', 'You', 'You'],
              ['Personal address hidden', 'Yes', 'No, it stays readable before the +', 'Yes'],
              ['Replying', 'Rarely', 'Yes, from your real address', 'Yes, from the alias'],
              ['Recovering an account', 'Uncertain: address expired or readable by others', 'Yes', 'Yes'],
              ['Stopping messages', 'Depends on the service', 'With filters', 'Switched off in one click'],
              ['Price', 'Free', 'Free', '€4.50 per month or €36 per year'],
            ]}
          />
          <p>Temporary email services meet a one-off need well. They are not designed for the accounts you keep: banking, government services, shopping, social networks.</p>
        </>
      ),
    },
    {
      id: 'choisir',
      title: 'Which option should you choose?',
      body: (
        <>
          <ol>
            <li><strong>One-off, unimportant use</strong>: a free disposable email is enough.</li>
            <li><strong>An account you will keep</strong> (online shop, newsletter, online service): an alias, so you can cut it off later without losing access.</li>
            <li><strong>Sensitive accounts</strong> (bank, taxes, health): your usual address, protected by a strong password and two-factor authentication.</li>
          </ol>
          <p>The differences between alias services, including SimpleLogin, Proton Pass and Firefox Relay, are covered in our <Link href={en('/comparatif/meilleurs-alias-email')}>comparison</Link>. Veilix prices are on the <Link href={en('/pricing')}>Pricing</Link> page, with a 14-day free trial.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Frequently asked questions',
  faq: [
    { q: 'How do I create a disposable email address?', a: 'Just open a temporary email service: an address is generated immediately, with no sign-up. It then expires or, depending on the service, remains accessible to anyone who knows its name. For an account you intend to keep, use an alias instead.' },
    { q: 'Is a disposable email address secure?', a: 'It protects your personal address, but not your messages: on many services the inbox has no password and anyone who knows the address can read it. Never receive a login code, an invoice or a personal document there.' },
    { q: 'Can a disposable address be turned into a real address?', a: 'No. A disposable address depends on the service that created it and on its lifespan. If an important account is linked to it, change the account’s address as soon as possible to an alias or your usual address.' },
    { q: 'Is an alias free?', a: 'Some services offer a few free aliases. Veilix is a paid service: €4.50 per month or €36 per year for 100 active aliases, with a 14-day free trial.' },
    { q: 'Can a site refuse an alias?', a: 'It can: some sites reject the alias or disposable address domains they know. In that case, use your usual address. The custom domains in the Veilix Launch pack get around this problem: your aliases then carry your own domain name.' },
  ],
}

export const EMAIL_JETABLE: Record<Lang, GuideContent> = { fr, en: english }
