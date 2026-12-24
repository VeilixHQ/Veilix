import Link from 'next/link'
import { GuideTable, type GuideContent } from '@/components/pages/Guide'
import { localizedHref } from '@/lib/i18n-routes'
import type { Lang } from '@/lib/translations'

const en = (href: string) => localizedHref(href, 'en')

const SOURCES = {
  pricing: 'https://simplelogin.io/pricing/',
  faq: 'https://simplelogin.io/faq/',
  about: 'https://simplelogin.io/about/',
  proton: 'https://proton.me/blog/proton-and-simplelogin-join-forces',
  addy: 'https://addy.io/pricing/',
}

const fr: GuideContent = {
  path: '/comparatif/alternative-simplelogin',
  metaTitle: 'Alternative à SimpleLogin en français\u00a0: Veilix comparé',
  title: 'Alternative à SimpleLogin en français\u00a0: ce que Veilix fait en plus et en moins',
  description: 'Alternative à SimpleLogin\u00a0: prix, alias, réponse, domaines, PGP et propriétaire comparés avec Veilix. Quand rester chez SimpleLogin, et comment changer.',
  published: '2026-12-24',
  updated: '2026-12-24',
  breadcrumb: 'Alternative à SimpleLogin',
  schemaBreadcrumb: 'Alternative à SimpleLogin',
  heading: <>Alternative à SimpleLogin en français&nbsp;: ce que Veilix fait en plus et en moins</>,
  intro: <p className="lead"><strong>Veilix est une alternative française à SimpleLogin&nbsp;: un service d’alias email sans mot de passe, Open Source, hébergé dans l’Union européenne, à 36&nbsp;€ par an.</strong> SimpleLogin garde l’avantage d’une offre gratuite, d’applications mobiles et de domaines illimités. Nous publions cette page et vendons Veilix&nbsp;: chaque affirmation renvoie donc à sa source.</p>,
  updatedLabel: 'Mis à jour le 24 décembre 2026',
  sections: [
    {
      id: 'comparaison',
      title: 'SimpleLogin et Veilix, point par point',
      body: (
        <>
          <GuideTable
            lang="fr"
            head={['Critère', 'SimpleLogin', 'Veilix']}
            rows={[
              ['Offre gratuite', 'Oui\u00a0: 10 alias, 1 boîte, réponse incluse', 'Non\u00a0: essai de 14 jours, moyen de paiement requis'],
              ['Prix', 'Premium\u00a0: 4\u00a0$ par mois ou 36\u00a0$ par an', 'Pro\u00a0: 4,50 € par mois ou 36 € par an. Pack de lancement\u00a0: 49 € par an, 100 exemplaires'],
              ['Alias', 'Illimités avec Premium', '100 actifs avec Pro, illimités avec le Pack'],
              ['Connexion', 'Compte avec mot de passe, ou compte Proton', 'Clé créée dans votre navigateur, sans mot de passe'],
              ['Répondre depuis l’alias', 'Oui, même gratuitement', 'Oui, dès Pro'],
              ['Écrire en premier', 'Oui, avec Premium', 'Pas encore'],
              ['Domaines personnalisés', 'Illimités avec Premium', '3 au plus, avec le Pack'],
              ['Chiffrement PGP', 'Avec Premium', 'Avec le Pack'],
              ['Applications et extensions', 'Oui', 'Non\u00a0: site web'],
              ['Code', 'Open source, AGPL-3.0', 'Open Source, AGPL-3.0'],
              ['Propriétaire', 'Proton AG, en Suisse', 'Entrepreneur français indépendant'],
              ['À la fin de l’abonnement', 'Les alias déjà créés continuent de fonctionner', 'Les alias sont conservés mais ne transfèrent plus'],
            ]}
          />
          <p className="content-small">Prix et fonctions de SimpleLogin relus sur son site le 24&nbsp;décembre 2026.</p>
        </>
      ),
    },
    {
      id: 'veilix',
      title: 'Ce que Veilix fait en plus',
      body: (
        <ul>
          <li><strong>Aucun mot de passe à protéger.</strong> Votre accès est une clé créée dans votre navigateur. Vous la retrouvez avec une passkey, un fichier ou une phrase de 12 mots. Un mot de passe qui n’existe pas ne peut pas fuiter.</li>
          <li><strong>Chaque donnée est listée.</strong> La page <Link href="/transparence">Transparence</Link> indique ce qui est gardé, pourquoi et combien de temps, limites comprises.</li>
          <li><strong>Une aide en français</strong>, par la personne qui développe le service.</li>
          <li><strong>Un service indépendant.</strong> SimpleLogin a rejoint Proton en 2022. Si vous préférez ne pas confier vos alias, votre messagerie et vos mots de passe au même groupe, Veilix les sépare.</li>
        </ul>
      ),
    },
    {
      id: 'rester',
      title: 'Quand rester chez SimpleLogin',
      body: (
        <>
          <p>SimpleLogin est un bon service, plus ancien et plus complet que Veilix aujourd’hui. Gardez-le si&nbsp;:</p>
          <ul>
            <li>dix alias gratuits vous suffisent&nbsp;;</li>
            <li>vous voulez une application mobile ou une extension de navigateur&nbsp;;</li>
            <li>vous devez écrire en premier depuis un alias&nbsp;;</li>
            <li>vous utilisez plus de trois domaines&nbsp;;</li>
            <li>vous voulez que vos alias transfèrent encore après la fin de l’abonnement&nbsp;: c’est le cas chez SimpleLogin, pas chez Veilix.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'changer',
      title: 'Passer de SimpleLogin à Veilix sans rien perdre',
      body: (
        <>
          <p>Aucun service ne peut reprendre une adresse qui appartient à un autre&nbsp;: un alias en <code>@simplelogin.com</code> reste chez SimpleLogin. Le changement se fait donc en douceur.</p>
          <ol>
            <li><strong>Gardez votre compte SimpleLogin ouvert.</strong> Vos alias déjà créés continuent de transférer, même après la fin de Premium.</li>
            <li><strong>Créez vos nouveaux alias dans Veilix</strong>, un par site.</li>
            <li><strong>Changez d’abord les comptes qui comptent</strong>&nbsp;: achats, abonnements, administrations. Remplacez l’adresse dans les réglages du site, puis confirmez l’e-mail reçu.</li>
            <li><strong>Coupez l’ancien alias</strong> quand plus rien d’utile n’y arrive.</li>
          </ol>
          <p>Si vos alias utilisent <strong>votre propre domaine</strong>, c’est plus simple&nbsp;: avec le Pack de lancement, vous reliez ce domaine à Veilix et vous activez l’adresse attrape-tout. Vos adresses restent les mêmes.</p>
        </>
      ),
    },
    {
      id: 'autres',
      title: 'Les autres alternatives à SimpleLogin',
      body: (
        <>
          <p><strong>addy.io</strong> est l’autre service indépendant et open source&nbsp;: une offre gratuite limitée à 10&nbsp;Mo par mois, puis Lite à 1&nbsp;$ et Pro à 3&nbsp;$ par mois, facturés à l’année. C’est le choix le moins cher pour répondre et écrire depuis un alias. <strong>Firefox Relay</strong> et <strong>DuckDuckGo</strong> conviennent à un usage simple et gratuit.</p>
          <p>Le <Link href="/comparatif/meilleurs-alias-email">comparatif complet des services d’alias email</Link> détaille chacun d’eux, avec ce que les autres font mieux que nous.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Questions fréquentes',
  faq: [
    { q: 'Quelle est la meilleure alternative à SimpleLogin\u00a0?', a: 'Cela dépend de votre priorité. Pour un service français, sans mot de passe et indépendant d’un grand groupe\u00a0: Veilix, à 36\u00a0€ par an. Pour le prix le plus bas\u00a0: addy.io Lite, à 1\u00a0$ par mois facturé à l’année. Pour du gratuit sans rien installer d’autre que son navigateur\u00a0: DuckDuckGo.' },
    { q: 'SimpleLogin appartient-il à Proton\u00a0?', a: 'Oui. SimpleLogin a rejoint Proton AG, une société suisse, en 2022. Il reste proposé comme un service séparé.' },
    { q: 'Existe-t-il une alternative française à SimpleLogin\u00a0?', a: 'Oui, Veilix. Le service est développé en France, son interface et son aide sont en français, et ses serveurs sont en Allemagne, avec des sauvegardes en Finlande.' },
    { q: 'Veilix a-t-il une offre gratuite\u00a0?', a: 'Non. Le plan Pro s’essaie pendant 14 jours, avec un moyen de paiement, et rien n’est débité avant la fin. Il coûte ensuite 36\u00a0€ par an ou 4,50\u00a0€ par mois.' },
    { q: 'Puis-je importer mes alias SimpleLogin dans Veilix\u00a0?', a: 'Pas ceux qui utilisent un domaine de SimpleLogin\u00a0: ils lui appartiennent. Si vos alias utilisent votre propre domaine, vous pouvez relier ce domaine à Veilix avec le Pack de lancement et garder les mêmes adresses.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: SOURCES.pricing, rel: 'nofollow noopener', label: 'Tarifs de SimpleLogin', by: 'SimpleLogin' },
    { href: SOURCES.faq, rel: 'nofollow noopener', label: 'Questions fréquentes, fin de l’abonnement', by: 'SimpleLogin' },
    { href: SOURCES.about, rel: 'nofollow noopener', label: 'À propos de SimpleLogin', by: 'SimpleLogin' },
    { href: SOURCES.proton, rel: 'nofollow noopener', label: 'Proton et SimpleLogin s’associent', by: 'Proton' },
    { href: SOURCES.addy, rel: 'nofollow noopener', label: 'Tarifs d’addy.io', by: 'addy.io' },
  ],
}

const english: GuideContent = {
  path: '/en/comparison/simplelogin-alternative',
  metaTitle: 'SimpleLogin alternative: Veilix compared | Veilix',
  title: 'SimpleLogin alternative: what Veilix does better, and what it does not',
  description: 'Looking for a SimpleLogin alternative? Prices, aliases, replies, domains, PGP and ownership compared with Veilix, when to stay, and how to switch.',
  published: '2026-12-24',
  updated: '2026-12-24',
  breadcrumb: 'SimpleLogin alternative',
  schemaBreadcrumb: 'SimpleLogin alternative',
  heading: 'SimpleLogin alternative: what Veilix does better, and what it does not',
  intro: <p className="lead"><strong>Veilix is a French alternative to SimpleLogin: an email alias service with no password, Open Source, hosted in the European Union, at €36 a year.</strong> SimpleLogin keeps the advantage of a free plan, mobile apps and unlimited domains. We publish this page and we sell Veilix, so every claim links to its source.</p>,
  updatedLabel: 'Updated 24 December 2026',
  sections: [
    {
      id: 'comparaison',
      title: 'SimpleLogin and Veilix, point by point',
      body: (
        <>
          <GuideTable
            lang="en"
            head={['Criterion', 'SimpleLogin', 'Veilix']}
            rows={[
              ['Free plan', 'Yes: 10 aliases, 1 mailbox, replies included', 'No: 14-day trial, payment method required'],
              ['Price', 'Premium: $4 a month or $36 a year', 'Pro: €4.50 a month or €36 a year. Launch pack: €49 a year, 100 copies'],
              ['Aliases', 'Unlimited with Premium', '100 active with Pro, unlimited with the Launch pack'],
              ['Sign-in', 'Account with a password, or Proton account', 'Key created in your browser, no password'],
              ['Reply from the alias', 'Yes, even on the free plan', 'Yes, from Pro'],
              ['Write first', 'Yes, with Premium', 'Not yet'],
              ['Custom domains', 'Unlimited with Premium', 'Up to 3, with the Launch pack'],
              ['PGP encryption', 'With Premium', 'With the Launch pack'],
              ['Apps and extensions', 'Yes', 'No: website'],
              ['Code', 'Open source, AGPL-3.0', 'Open Source, AGPL-3.0'],
              ['Owner', 'Proton AG, in Switzerland', 'Independent French entrepreneur'],
              ['When the subscription ends', 'Aliases you already created keep working', 'Aliases are kept but no longer forward'],
            ]}
          />
          <p className="content-small">SimpleLogin prices and features read again on its website on 24&nbsp;December 2026.</p>
        </>
      ),
    },
    {
      id: 'veilix',
      title: 'What Veilix does better',
      body: (
        <ul>
          <li><strong>No password to protect.</strong> Your access is a key created in your browser. You recover it with a passkey, a file or a 12-word phrase. A password that does not exist cannot leak.</li>
          <li><strong>Every piece of data is listed.</strong> The <Link href={en('/transparence')}>Transparency</Link> page says what is kept, why and for how long, limits included.</li>
          <li><strong>Support from the person who builds the service.</strong></li>
          <li><strong>An independent service.</strong> SimpleLogin joined Proton in 2022. If you would rather not trust the same group with your aliases, your inbox and your passwords, Veilix keeps them apart.</li>
        </ul>
      ),
    },
    {
      id: 'rester',
      title: 'When to stay with SimpleLogin',
      body: (
        <>
          <p>SimpleLogin is a good service, older and more complete than Veilix today. Keep it if:</p>
          <ul>
            <li>ten free aliases are enough for you;</li>
            <li>you want a mobile app or a browser extension;</li>
            <li>you need to write first from an alias;</li>
            <li>you use more than three domains;</li>
            <li>you want your aliases to keep forwarding after the subscription ends: they do at SimpleLogin, not at Veilix.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'changer',
      title: 'Move from SimpleLogin to Veilix without losing anything',
      body: (
        <>
          <p>No service can take over an address that belongs to another one: an alias ending in <code>@simplelogin.com</code> stays with SimpleLogin. So you switch gradually.</p>
          <ol>
            <li><strong>Keep your SimpleLogin account open.</strong> The aliases you already created keep forwarding, even after Premium ends.</li>
            <li><strong>Create your new aliases in Veilix</strong>, one per site.</li>
            <li><strong>Change the accounts that matter first</strong>: shopping, subscriptions, public services. Replace the address in the site’s settings, then confirm the email you receive.</li>
            <li><strong>Switch off the old alias</strong> once nothing useful arrives there.</li>
          </ol>
          <p>If your aliases use <strong>your own domain</strong>, it is simpler: with the Launch pack, you connect that domain to Veilix and turn on the catch-all address. Your addresses stay the same.</p>
        </>
      ),
    },
    {
      id: 'autres',
      title: 'Other SimpleLogin alternatives',
      body: (
        <>
          <p><strong>addy.io</strong> is the other independent, open source service: a free plan limited to 10&nbsp;MB a month, then Lite at $1 and Pro at $3 a month, billed yearly. It is the cheapest way to reply and write from an alias. <strong>Firefox Relay</strong> and <strong>DuckDuckGo</strong> suit simple, free use.</p>
          <p>The <Link href={en('/comparatif/meilleurs-alias-email')}>full comparison of email alias services</Link> covers each of them, including what the others do better than us.</p>
        </>
      ),
    },
  ],
  faqTitle: 'Frequently asked questions',
  faq: [
    { q: 'What is the best alternative to SimpleLogin?', a: 'It depends on your priority. For a French service with no password, independent of a large group: Veilix, at €36 a year. For the lowest price: addy.io Lite, at $1 a month billed yearly. For something free with nothing to install but a browser: DuckDuckGo.' },
    { q: 'Does SimpleLogin belong to Proton?', a: 'Yes. SimpleLogin joined Proton AG, a Swiss company, in 2022. It is still offered as a separate service.' },
    { q: 'Is there a European alternative to SimpleLogin?', a: 'Yes. Veilix is developed in France, with servers in Germany and backups in Finland. addy.io is hosted in the Netherlands and run from the United Kingdom.' },
    { q: 'Does Veilix have a free plan?', a: 'No. You can try the Pro plan for 14 days with a payment method, and nothing is charged before the end. It then costs €36 a year or €4.50 a month.' },
    { q: 'Can I import my SimpleLogin aliases into Veilix?', a: 'Not those that use a SimpleLogin domain: they belong to SimpleLogin. If your aliases use your own domain, you can connect that domain to Veilix with the Launch pack and keep the same addresses.' },
  ],
  sourcesTitle: 'Sources',
  sources: [
    { href: SOURCES.pricing, rel: 'nofollow noopener', label: 'SimpleLogin pricing', by: 'SimpleLogin' },
    { href: SOURCES.faq, rel: 'nofollow noopener', label: 'FAQ, end of the subscription', by: 'SimpleLogin' },
    { href: SOURCES.about, rel: 'nofollow noopener', label: 'About SimpleLogin', by: 'SimpleLogin' },
    { href: SOURCES.proton, rel: 'nofollow noopener', label: 'Proton and SimpleLogin join forces', by: 'Proton' },
    { href: SOURCES.addy, rel: 'nofollow noopener', label: 'addy.io pricing', by: 'addy.io' },
  ],
}

export const ALTERNATIVE_SIMPLELOGIN: Record<Lang, GuideContent> = { fr, en: english }
