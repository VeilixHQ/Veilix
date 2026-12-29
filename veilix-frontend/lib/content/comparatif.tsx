import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'
import { price } from '@/lib/content/i18n'

const en = (href: string) => localizedHref(href, 'en')

export const COMPARATIF_PATH = '/comparatif/meilleurs-alias-email'
export const COMPARATIF_PUBLISHED = '2026-11-25'
export const COMPARATIF_UPDATED = '2026-12-29'

export type Cell = string | { text: string; plan: string }

const fr = {
  meta: { title: "Meilleur alias email en 2026\u00a0: 6 services comparés | Veilix", description: "Les services d’alias email comparés\u00a0: SimpleLogin, Proton Pass, addy.io, Firefox Relay, DuckDuckGo et Veilix. Prix, réponses, et ce que les autres font mieux." },
  articleTitle: "Meilleurs services d’alias email en 2026\u00a0: Veilix face à SimpleLogin, Proton Pass, addy.io, Firefox Relay et DuckDuckGo",
  breadcrumb: 'Comparatif des alias e-mail',
  ldBreadcrumb: 'Comparatif des alias email',
  tableLabel: 'Tableau\u00a0: ',
  faq: [
    { q: "Quel est le meilleur service d’alias email en 2026\u00a0?", a: "Cela dépend de ce qui compte pour vous. Pour une offre gratuite, SimpleLogin (10 alias, réponse incluse) ou DuckDuckGo (avec son navigateur ou son extension). Pour un petit prix avec la réponse depuis l’alias, addy.io Lite, à 1 $ par mois, ou Firefox Relay Premium, à 0,99 € par mois, tous deux facturés à l’année. Si vous refusez un compte avec mot de passe et voulez un service open source hébergé dans l’Union européenne, Veilix est le seul de ce comparatif à réunir les trois." },
    { q: 'Quelle est la meilleure alternative à SimpleLogin\u00a0?', a: "Si vous voulez éviter un compte avec mot de passe et un service rattaché à un grand groupe, Veilix\u00a0: inscription par clé et phrase de 12 mots, code open source sous licence AGPL-3.0, hébergement en Allemagne et inventaire public des données conservées. addy.io est une autre alternative indépendante et open source, hébergée aux Pays-Bas. SimpleLogin garde l’avantage d’une offre gratuite, d’applications mobiles et de domaines personnalisés illimités." },
    { q: 'Veilix ou Proton Pass\u00a0?', a: "Proton Pass est d’abord un gestionnaire de mots de passe, avec des alias intégrés et 10 alias gratuits. Veilix est un service d’alias dédié, sans mot de passe, hébergé dans l’Union européenne. Si vous utilisez déjà Proton, Pass est pratique\u00a0; si vous voulez un outil d’alias indépendant, Veilix est conçu pour cela." },
    { q: 'Quelle est la meilleure alternative à Firefox Relay\u00a0?', a: "Firefox Relay offre 50 masques gratuits, mais sans possibilité de répondre, et même en Premium la réponse n’est possible que dans les 3 mois suivant la réception. Veilix permet de répondre depuis l’alias dès l’offre Pro, sans limite de durée." },
    { q: "DuckDuckGo Email Protection est gratuit\u00a0: pourquoi payer un service d’alias\u00a0?", a: "DuckDuckGo Email Protection est gratuit et permet de répondre, mais il faut son navigateur ou son extension (Firefox, Chrome, Edge, Brave ou Opera) pour s’inscrire, et le code de son service de messagerie n’est pas publié à notre connaissance. Veilix est payant, Open Source, fonctionne depuis n’importe quel navigateur et documente publiquement chaque donnée conservée." },
    { q: "Veilix ou Masquer mon adresse e-mail d’Apple\u00a0?", a: "Masquer mon adresse e-mail est inclus dans iCloud+, dès 0,99 € par mois, et se gère depuis un iPhone, un iPad, un Mac ou le site iCloud.com. C’est pratique si tous vos appareils sont des Apple. Veilix fonctionne depuis n’importe quel navigateur, publie son code et s’adresse à ceux qui veulent un service d’alias indépendant d’un fabricant." },
  ],
  h1: <>Meilleurs services d’alias email en 2026&nbsp;: Veilix face à SimpleLogin, Proton Pass, addy.io, Firefox Relay et DuckDuckGo</>,
  lead: <>Veilix, projet français indépendant, est le seul service de ce comparatif qui réunit trois critères&nbsp;: une inscription <strong>sans mot de passe</strong>, depuis n’importe quel navigateur, un code <strong>entièrement open source</strong> et un hébergement <strong>dans l’Union européenne</strong>. addy.io coche les deux derniers, SimpleLogin le deuxième et, en partie, le troisième.</>,
  intro: 'Ce comparatif est publié par Veilix\u00a0: nous sommes juge et partie. Pour que vous puissiez tout vérifier, chaque affirmation sur un concurrent renvoie à sa page officielle, en bas de page, et nous indiquons aussi ce que les autres font mieux. Prix et fonctions revérifiés entre le 21 et le 23\u00a0décembre 2026.',
  factsPointer: <>Des comparatifs tiers décrivent Veilix à tort comme étant à code fermé et sans chiffrement PGP&nbsp;: la page <Link href="/faits-verifies">Faits vérifiés</Link> donne les preuves dans le code.</>,
  table: {
    title: 'Le comparatif en un coup d’œil',
    head: ['Critère', 'Veilix', 'SimpleLogin', 'Proton Pass', 'addy.io', 'Firefox Relay', 'DuckDuckGo'],
    rows: [
      ['Inscription', { text: 'Clé + phrase de 12 mots, aucun mot de passe', plan: 'Adresse de contact facultative dès la bêta publique' }, 'Compte avec mot de passe ou compte Proton', 'Compte Proton avec mot de passe', 'Compte avec e\u2011mail et mot de passe', 'Compte Mozilla obligatoire', 'Navigateur ou extension DuckDuckGo obligatoire'],
      ['Code source', 'Open source (AGPL-3.0)', 'Open source (AGPL-3.0)', 'Open source', 'Open source (AGPL-3.0)', 'Open source (MPL-2.0)', 'Non publié à notre connaissance'],
      ['Société', 'Projet français indépendant', 'Proton AG (Suisse) depuis 2022', 'Proton AG (Suisse)', 'Développeur indépendant (Royaume\u2011Uni)', 'Mozilla (États\u2011Unis)', 'DuckDuckGo (États\u2011Unis)'],
      ['Infrastructure', "Serveur Hetzner à Falkenstein (Allemagne), clé maîtresse chez Scaleway, e\u2011mails en région UE", 'Serveurs Proton et UpCloud, en Allemagne, Suisse, Pays\u2011Bas et France', 'Serveurs en Suisse, en Allemagne et en Norvège', 'Serveur à Amsterdam, secours à Varsovie', 'E\u2011mails acheminés via Amazon SES', 'Non précisé sur ses pages'],
      ['Nombre d’alias', { text: '100 alias actifs avec le Pro', plan: 'Illimités avec le Pack de lancement' }, '10 en gratuit, illimités en Premium', '10 en gratuit, illimités en Pass Plus', 'Gratuit\u00a0: illimités sur votre sous\u2011domaine, 10 sur ses domaines. Pro\u00a0: illimités', '50 en gratuit, illimités en Premium', 'Illimités'],
      ["Répondre depuis l’alias", { text: 'Oui', plan: 'Dès l’offre Pro' }, 'Oui, même en gratuit', 'Oui', 'Payant (dès Lite)', 'Premium uniquement, et seulement dans les 3 mois', 'Oui'],
      ["Écrire en premier depuis l’alias", 'Pas encore', 'Premium', 'Pass Plus', 'Payant (dès Lite)', 'Non présenté', 'Oui, avec une adresse spéciale («\u00a0_at_\u00a0»)'],
      ["Bloquer un expéditeur ou un domaine", 'Oui, par adresse ou domaine entier', 'Oui, par expéditeur', 'Non présenté', 'Payant (liste de blocage)', 'E\u2011mails promotionnels seulement (Premium)', 'Non présenté'],
      ['Chiffrement PGP', { text: 'Oui', plan: 'Pack de lancement' }, 'Premium uniquement', 'Non présenté', 'Oui', 'Non présenté', 'Non présenté'],
      ['Domaines personnalisés', { text: 'Oui, jusqu’à 3, catch-all inclus', plan: 'Pack de lancement' }, 'Oui, illimités (Premium)', 'Oui, illimités (Pass Plus)', 'Oui (1 en Lite, 20 en Pro)', 'Sous-domaine Relay (Premium)', 'Non présenté'],
      ['Signal de fuite', { text: 'Expéditeur inhabituel signalé sur un alias', plan: 'Pack de lancement' }, 'Surveillance du dark web (Premium)', 'Surveillance du dark web (Pass Plus)', 'Non présenté', 'Non présenté', 'Non présenté'],
      ['Offre gratuite', 'Essai de 14 jours, moyen de paiement requis', '10 alias, 1 boîte, réponse incluse', '10 alias', '10 alias sur ses domaines, sans réponse, 10\u00a0Mo par mois', '50 masques, sans réponse', 'Gratuit'],
      ['Prix de l’offre complète', { text: 'Pro\u00a0: 4,50\u00a0€/mois ou 36\u00a0€/an', plan: 'Pack de lancement\u00a0: 49\u00a0€/an' }, '4\u00a0$/mois ou 36\u00a0$/an', 'Pass Plus\u00a0: 35,88\u00a0$/an', 'Lite\u00a0: 1\u00a0$/mois, Pro\u00a0: 3\u00a0$/mois, facturés à l’année', 'Premium\u00a0: 0,99\u00a0€/mois facturé à l’année, ou 1,99\u00a0€/mois', 'Gratuit'],
    ] as Cell[][],
    note: <>«&nbsp;Non présenté&nbsp;»&nbsp;: fonction absente des pages officielles consultées. Prix en dollars pour les services américains, suisses et britanniques, tels qu’affichés sur leurs sites. Le Pack de lancement est limité à 100 exemplaires&nbsp;: une fois épuisé, seul le Pro reste proposé, sans les fonctions marquées «&nbsp;Pack de lancement&nbsp;».</>,
  },
  sections: [
    {
      id: 'pourquoi-veilix',
      title: <>Ce qui distingue Veilix</>,
      body: (
        <>
          <h3>Aucun mot de passe à vous faire voler</h3>
          <p>Les autres services de ce comparatif vous font créer un compte classique, ou vous imposent leur navigateur. Chez Veilix, votre accès est une <strong>clé générée dans votre navigateur</strong>, récupérable par passkey, fichier de récupération ou phrase de 12 mots, sans que Veilix puisse ouvrir votre compte à votre place. Pas de mot de passe à réutiliser, à oublier ou à voir fuiter. L’adresse de contact, demandée pendant la bêta privée et facultative ensuite, est chiffrée et sert uniquement à vous écrire au sujet de votre compte et du service, jamais à vous connecter.</p>
          <h3>Serveurs en Europe, documenté donnée par donnée</h3>
          <p>Le site, l’API et la base de données sont sur un serveur Hetzner (société allemande) à Falkenstein, en Allemagne, la clé maîtresse chez Scaleway (société française). Les e-mails passent par notre propre serveur de messagerie et par Scaleway, sans prestataire américain&nbsp;; seul le paiement passe par Stripe, une société américaine&nbsp;: nous l’écrivons noir sur blanc plutôt que de promettre une souveraineté complète. La page <Link href="/transparence">Transparence</Link> liste chaque donnée conservée, sa protection et sa durée, d’après le code source. Peu de services publient un inventaire aussi précis.</p>
          <h3>Tout l’essentiel dès l’offre Pro</h3>
          <p>Réponse depuis l’alias, pièces jointes, blocage d’expéditeurs par adresse ou par domaine entier, statistiques par alias&nbsp;: tout est inclus dès Pro, alors que plusieurs concurrents réservent la réponse ou le blocage à leurs offres payantes. Le Pack de lancement, limité à 100 exemplaires, ajoute les alias illimités, le chiffrement PGP, l’API, les domaines personnalisés et le signalement des expéditeurs inhabituels.</p>
        </>
      ),
    },
    {
      id: 'simplelogin',
      title: <>Veilix vs SimpleLogin</>,
      body: (
        <>
          <p>SimpleLogin est un service sérieux, open source et complet&nbsp;: réponse depuis l’alias même en gratuit, extensions et applications mobiles, blocage d’expéditeurs. Premium ajoute les alias et les domaines personnalisés illimités, le catch-all, le chiffrement PGP, l’envoi d’un premier e-mail depuis un alias et les fonctions payantes de Proton Pass. Ses serveurs sont fournis par Proton et UpCloud, dans des centres de données en Allemagne, en Suisse, aux Pays-Bas et en France. Il appartient depuis 2022 à <strong>Proton AG</strong>, un groupe suisse&nbsp;: votre outil d’alias dépend de la stratégie d’un grand groupe. Son offre gratuite plafonne à <strong>10 alias et une seule boîte</strong>, et il faut un compte classique, avec mot de passe ou via Proton.</p>
          <p><strong>Pour qui</strong>&nbsp;: SimpleLogin est plus complet aujourd’hui, et c’est le bon choix si vous voulez une offre gratuite, des applications ou des domaines illimités. Veilix convient si vous voulez un outil indépendant, sans mot de passe, hébergé dans l’Union européenne et documenté donnée par donnée. Le détail, et la marche à suivre pour changer&nbsp;: <Link href="/comparatif/alternative-simplelogin">alternative à SimpleLogin</Link>.</p>
        </>
      ),
    },
    {
      id: 'proton-pass',
      title: <>Veilix vs Proton Pass</>,
      body: (
        <>
          <p>Proton Pass est d’abord un <strong>gestionnaire de mots de passe</strong>, open source, qui crée des alias «&nbsp;hide-my-email&nbsp;» au moment de vos inscriptions. La réponse depuis l’alias est possible, l’offre gratuite compte <strong>10 alias</strong>, et Pass Plus, à 35,88 $ par an, ajoute des alias illimités, l’envoi d’un premier e-mail depuis un alias, vos propres domaines et la surveillance du dark web.</p>
          <p><strong>Pour qui</strong>&nbsp;: si vous utilisez déjà Proton et voulez tout réunir dans un seul outil, Proton Pass est très pratique. Si vous voulez un service d’alias dédié, sans compte à mot de passe, indépendant et hébergé dans l’Union européenne, Veilix est conçu pour cela.</p>
        </>
      ),
    },
    {
      id: 'addy',
      title: <>Veilix vs addy.io</>,
      body: (
        <>
          <p>addy.io est un service indépendant et open source, recommandé par Privacy Guides avec SimpleLogin. Il est hébergé à Amsterdam, avec un serveur de secours à Varsovie. Son offre gratuite annonce des alias «&nbsp;illimités&nbsp;», mais sur un sous-domaine à votre nom&nbsp;: sur ses domaines partagés, c’est <strong>10 alias actifs</strong> au maximum, sans réponse, sans blocage d’expéditeur et avec <strong>10 Mo de bande passante par mois</strong>. L’offre Lite, à 1 $ par mois facturé à l’année, permet de répondre et d’écrire depuis un alias, jusqu’à 50 envois par jour, et ajoute la liste de blocage et un domaine personnalisé. L’offre Pro, à 3 $ par mois facturé à l’année ou 4 $ au mois, porte la limite à 200 envois par jour et accepte 20 domaines.</p>
          <p><strong>Pour qui</strong>&nbsp;: addy.io est l’une des options les moins chères pour répondre et écrire depuis un alias, avec plusieurs années d’existence. Veilix inclut la réponse et le blocage dès le Pro, sans compte à mot de passe, avec un inventaire public des données conservées.</p>
        </>
      ),
    },
    {
      id: 'firefox-relay',
      title: <>Veilix vs Firefox Relay</>,
      body: (
        <>
          <p>Firefox Relay propose <strong>50 masques gratuits</strong>, sans possibilité de répondre. La réponse est réservée au Premium, et seulement <strong>dans les 3 mois</strong> suivant la réception du message. Relay ne filtre pas le spam lui-même&nbsp;: ses e-mails passent par <strong>Amazon SES</strong>, qui bloque le spam et les logiciels malveillants. Les pièces jointes sont transmises jusqu’à 10 Mo, et Mozilla <strong>ne recommande pas ses masques pour les e-mails très importants</strong> ou ceux dont vous devez recevoir les pièces jointes. Relay a l’avantage d’être intégré à Firefox et de proposer aussi des masques de numéro de téléphone. En France, le Premium coûte 0,99 € par mois facturé à l’année, ou 1,99 € au mois.</p>
          <p><strong>Pour qui</strong>&nbsp;: Relay convient bien aux inscriptions secondaires, surtout si vous utilisez Firefox. Pour des échanges suivis, avec réponse sans limite de durée et blocage d’expéditeurs, Veilix est plus adapté.</p>
        </>
      ),
    },
    {
      id: 'duckduckgo',
      title: <>Veilix vs DuckDuckGo Email Protection</>,
      body: (
        <>
          <p>DuckDuckGo Email Protection est gratuit et permet de répondre depuis une adresse Duck. On peut aussi écrire en premier, en adressant le message à une adresse spéciale où «&nbsp;@&nbsp;» devient «&nbsp;_at_&nbsp;». Il faut en revanche passer par <strong>son navigateur ou son extension</strong> pour s’inscrire. C’est le service d’une société américaine, et à notre connaissance le code de son service de messagerie n’est pas publié&nbsp;: difficile de vérifier ce qui arrive réellement à vos e-mails. Ses pages d’aide ne présentent pas de chiffrement PGP.</p>
          <p><strong>Pour qui</strong>&nbsp;: DuckDuckGo est un bon choix gratuit si vous utilisez déjà son navigateur. Veilix fonctionne depuis n’importe quel navigateur, publie son code et documente chaque donnée sur sa page <Link href="/transparence">Transparence</Link>.</p>
        </>
      ),
    },
    {
      id: 'apple',
      title: <>Et Masquer mon adresse e-mail d’Apple&nbsp;?</>,
      body: (
        <>
          <p>Masquer mon adresse e-mail est inclus dans <strong>iCloud+</strong>, dès 0,99 € par mois avec 50 Go de stockage. Il crée des adresses aléatoires depuis les réglages d’un iPhone, d’un iPad ou d’un Mac, ou depuis iCloud.com, et vous pouvez lire les e-mails reçus et y répondre. Le même forfait comprend le Relais privé iCloud et un domaine de messagerie personnalisé. C’est le service d’une société américaine, et il n’est pas open source.</p>
          <p><strong>Pour qui</strong>&nbsp;: pratique si tous vos appareils sont des Apple. Veilix s’adresse à ceux qui veulent un service d’alias indépendant d’un fabricant, utilisable depuis n’importe quel navigateur.</p>
        </>
      ),
    },
    {
      id: 'mieux-ailleurs',
      title: <>Ce que les autres font mieux</>,
      body: (
        <ul>
          <li><strong>Une offre gratuite</strong>&nbsp;: SimpleLogin, Proton Pass, addy.io, Firefox Relay et DuckDuckGo en proposent une. Veilix n’en a pas&nbsp;: il offre un essai de 14 jours, moyen de paiement requis, puis le Pro à 4,50 € par mois ou 36 € par an.</li>
          <li><strong>Le prix</strong>&nbsp;: addy.io Lite coûte 1 $ par mois facturé à l’année, avec la réponse, l’écriture depuis un alias et la liste de blocage. Firefox Relay Premium coûte 0,99 € par mois facturé à l’année, avec la réponse et des masques illimités.</li>
          <li><strong>Les domaines personnalisés</strong>&nbsp;: illimités chez SimpleLogin et Proton Pass, jusqu’à 20 chez addy.io, alors que Veilix en accepte 3 au plus, avec le Pack de lancement.</li>
          <li><strong>Les extensions et applications</strong>&nbsp;: SimpleLogin, Proton Pass, addy.io et DuckDuckGo s’intègrent au navigateur ou au téléphone, et Relay est intégré à Firefox. Le générateur de Bitwarden sait créer des alias SimpleLogin, addy.io, Firefox Relay, Fastmail, Forward Email ou DuckDuckGo. Veilix s’utilise depuis son site web.</li>
          <li><strong>Écrire en premier depuis un alias</strong>&nbsp;: possible chez SimpleLogin (Premium), Proton Pass (Pass Plus), addy.io (dès Lite) et DuckDuckGo. Veilix permet de répondre, pas encore d’initier un nouvel échange.</li>
          <li><strong>La fin de l’abonnement</strong>&nbsp;: chez SimpleLogin, les alias déjà créés continuent de fonctionner. Chez Veilix, ils sont conservés mais ne transfèrent plus.</li>
          <li><strong>L’ancienneté et la reconnaissance</strong>&nbsp;: ces services fonctionnent depuis plusieurs années, et Privacy Guides recommande addy.io et SimpleLogin. Veilix est un service récent, avec une bêta publique à partir du 5&nbsp;janvier 2027 et un lancement officiel le 1er&nbsp;février 2027&nbsp;: il n’a encore ni avis d’utilisateurs ni audit externe publié.</li>
        </ul>
      ),
    },
    {
      id: 'choisir',
      title: <>Quel service choisir selon votre besoin</>,
      body: (
        <ul>
          <li><strong>Vous voulez du gratuit</strong>&nbsp;: SimpleLogin (10 alias, réponse incluse) ou DuckDuckGo, si vous utilisez son navigateur ou son extension.</li>
          <li><strong>Vous voulez un petit prix avec la réponse</strong>&nbsp;: addy.io Lite, à 1 $ par mois, ou Firefox Relay Premium, à 0,99 € par mois, facturés à l’année.</li>
          <li><strong>Vous utilisez déjà Proton</strong>&nbsp;: Proton Pass, qui réunit mots de passe et alias.</li>
          <li><strong>Tous vos appareils sont des Apple</strong>&nbsp;: Masquer mon adresse e-mail, inclus dans iCloud+.</li>
          <li><strong>Vous voulez protéger vos inscriptions secondaires depuis Firefox</strong>&nbsp;: Firefox Relay.</li>
          <li><strong>Vous refusez un compte avec mot de passe et voulez un service open source, hébergé dans l’Union européenne, sans prestataire e-mail américain</strong>&nbsp;: Veilix.</li>
        </ul>
      ),
    },
  ],
  verdict: {
    title: <>En résumé</>,
    intro: <p>Veilix est notre service. Voici les critères sur lesquels il se distingue&nbsp;; ceux où les autres font mieux sont listés plus haut.</p>,
    label: 'Critères distinctifs\u00a0: Veilix et les autres services',
    head: ['Critère', 'Veilix', 'Les autres'],
    rows: [
      ["Inscription sans mot de passe, depuis n’importe quel navigateur", 'Oui', 'Aucun des cinq, à notre connaissance'],
      ['Code open source', 'Oui', '4 sur 5'],
      ['Hébergement documenté dans l’Union européenne', 'Oui', 'addy.io, et SimpleLogin en partie (UE et Suisse)'],
      ['Inventaire public de chaque donnée conservée', 'Oui', 'Politique de confidentialité, plus ou moins détaillée'],
      ['Projet français indépendant', 'Oui', 'Aucun des cinq'],
    ],
    body: (
      <>
        <p><strong>Et le prix&nbsp;?</strong> Veilix n’est pas le moins cher, et ne cherche pas à l’être&nbsp;: il n’est financé ni par la publicité, ni par la revente de vos données, seulement par ses abonnés. Le Pack de lancement, à 49 € par an, réunit alias illimités, chiffrement PGP, API, domaines personnalisés, signalement des expéditeurs inhabituels et 10 boîtes de réception, avec un <strong>prix garanti tant que votre abonnement reste actif</strong>. L’offre est limitée à 100 exemplaires.</p>
        <p>Veilix s’adresse à ceux qui veulent un service d’alias email sans mot de passe, hébergé dans l’Union européenne, et qui montre exactement ce qu’il fait de leurs données, limites comprises. <Link href="/alias-email-anonyme">Découvrir comment fonctionne Veilix</Link>.</p>
      </>
    ),
  },
  faqSection: { title: 'Questions fréquentes' },
  sources: {
    title: 'Sources',
    body: (
      <>
        <p className="content-small">Pages officielles consultées entre le 25&nbsp;novembre et le 23&nbsp;décembre 2026, prix et fonctions revérifiés entre le 21 et le 23&nbsp;décembre 2026&nbsp;:</p>
        <ul className="content-small">
          <li>SimpleLogin&nbsp;: <a href="https://simplelogin.io/pricing/" rel="nofollow noopener">simplelogin.io/pricing</a>, <a href="https://simplelogin.io/faq/" rel="nofollow noopener">simplelogin.io/faq</a>, <a href="https://simplelogin.io/privacy/" rel="nofollow noopener">simplelogin.io/privacy (serveurs)</a>, <a href="https://simplelogin.io/docs/getting-started/block-sender/" rel="nofollow noopener">simplelogin.io/docs (blocage d’expéditeur)</a>, <a href="https://simplelogin.io/about/" rel="nofollow noopener">simplelogin.io/about</a>, <a href="https://github.com/simple-login/app" rel="nofollow noopener">github.com/simple-login/app</a></li>
          <li>Proton Pass&nbsp;: <a href="https://proton.me/pass/pricing" rel="nofollow noopener">proton.me/pass/pricing</a>, <a href="https://proton.me/fr/pass/aliases" rel="nofollow noopener">proton.me/fr/pass/aliases</a>, <a href="https://proton.me/pass/privacy-policy" rel="nofollow noopener" hrefLang="en">proton.me/pass/privacy-policy (serveurs, en anglais)</a></li>
          <li>addy.io&nbsp;: <a href="https://addy.io/pricing/" rel="nofollow noopener">addy.io/pricing</a>, <a href="https://addy.io/features/" rel="nofollow noopener">addy.io/features</a>, <a href="https://addy.io/faq/" rel="nofollow noopener">addy.io/faq</a>, <a href="https://github.com/anonaddy/anonaddy" rel="nofollow noopener">github.com/anonaddy/anonaddy</a></li>
          <li>Firefox Relay&nbsp;: <a href="https://relay.firefox.com/premium/" rel="nofollow noopener">relay.firefox.com/premium</a>, <a href="https://relay.firefox.com/faq/" rel="nofollow noopener">relay.firefox.com/faq</a>, <a href="https://github.com/mozilla/fx-private-relay" rel="nofollow noopener">github.com/mozilla/fx-private-relay</a></li>
          <li>DuckDuckGo&nbsp;: <a href="https://duckduckgo.com/duckduckgo-help-pages/email-protection/" rel="nofollow noopener">pages d’aide Email Protection</a>, <a href="https://duckduckgo.com/duckduckgo-help-pages/email-protection/duck-addresses/how-do-i-compose-a-new-email" rel="nofollow noopener">écrire un nouvel e-mail</a></li>
          <li>Apple&nbsp;: <a href="https://support.apple.com/fr-fr/105078" rel="nofollow noopener">support.apple.com (Masquer mon adresse e-mail)</a>, <a href="https://support.apple.com/fr-fr/guide/icloud/mme38e1602db/icloud" rel="nofollow noopener">support.apple.com (iCloud.com)</a>, <a href="https://www.apple.com/fr/icloud/" rel="nofollow noopener">apple.com/fr/icloud</a></li>
          <li>Bitwarden&nbsp;: <a href="https://bitwarden.com/help/generator/" rel="nofollow noopener">bitwarden.com/help/generator</a></li>
          <li>Privacy Guides&nbsp;: <a href="https://www.privacyguides.org/en/email-aliasing/" rel="nofollow noopener" hrefLang="en">privacyguides.org/en/email-aliasing</a> (en anglais)</li>
        </ul>
        <p className="content-small">Une information est inexacte ou a changé&nbsp;? Écrivez à <a href="mailto:contact@veilix.fr">contact@veilix.fr</a>&nbsp;: nous corrigeons rapidement.</p>
      </>
    ),
  },
}

const eur = (amount: number) => price(amount, 'EUR')
const usd = (amount: number) => price(amount, 'USD')

const enContent: typeof fr = {
  meta: { title: 'Best email alias service in 2026: 6 compared | Veilix', description: 'The best email alias services compared: SimpleLogin, Proton Pass, addy.io, Firefox Relay, DuckDuckGo and Veilix. Prices, replies, and what others do better.' },
  articleTitle: 'Best email alias services in 2026: Veilix vs SimpleLogin, Proton Pass, addy.io, Firefox Relay and DuckDuckGo',
  breadcrumb: 'Email alias comparison',
  ldBreadcrumb: 'Email alias comparison',
  tableLabel: 'Table: ',
  faq: [
    { q: 'What is the best email alias service in 2026?', a: `It depends on what matters to you. For a free plan, SimpleLogin (10 aliases, replies included) or DuckDuckGo (with its browser or its extension). For a low price with replies from the alias, addy.io Lite, at ${usd(1)} a month, or Firefox Relay Premium, at ${eur(0.99)} a month, both billed yearly. If you refuse to create an account with a password and want an open source service hosted in the European Union, Veilix is the only one in this comparison to offer all three.` },
    { q: 'What is the best alternative to SimpleLogin?', a: 'If you want to avoid an account with a password and a service owned by a large group, Veilix: sign-up with a key and a 12-word phrase, open source code under the AGPL-3.0 licence, hosting in Germany and a public inventory of the data kept. addy.io is another independent, open source alternative, hosted in the Netherlands. SimpleLogin keeps the advantage of a free plan, mobile apps and unlimited custom domains.' },
    { q: 'Veilix or Proton Pass?', a: 'Proton Pass is first and foremost a password manager, with built-in aliases and 10 free aliases. Veilix is a dedicated alias service, with no password, hosted in the European Union. If you already use Proton, Pass is convenient; if you want an independent alias tool, Veilix is built for that.' },
    { q: 'What is the best alternative to Firefox Relay?', a: 'Firefox Relay offers 50 free masks, but with no way to reply, and even with Premium, replying is only possible within 3 months of receiving the message. Veilix lets you reply from the alias from the Pro plan, with no time limit.' },
    { q: 'DuckDuckGo Email Protection is free: why pay for an alias service?', a: 'DuckDuckGo Email Protection is free and lets you reply, but you need its browser or its extension (Firefox, Chrome, Edge, Brave or Opera) to sign up, and as far as we know the code of its email service is not published. Veilix is paid, Open Source, works from any browser and publicly documents every piece of data it keeps.' },
    { q: 'Veilix or Apple Hide My Email?', a: `Hide My Email is included in iCloud+, from ${eur(0.99)} a month, and is managed from an iPhone, an iPad, a Mac or the iCloud.com website. It is convenient if all your devices are made by Apple. Veilix works from any browser, publishes its code and is built for people who want an alias service that does not depend on a device maker.` },
  ],
  h1: <>Best email alias services in 2026: Veilix vs SimpleLogin, Proton Pass, addy.io, Firefox Relay and DuckDuckGo</>,
  lead: <>Veilix, an independent French project, is the only service in this comparison that meets three criteria: sign-up <strong>without a password</strong>, from any browser, <strong>fully open source</strong> code and hosting <strong>in the European Union</strong>. addy.io ticks the last two, SimpleLogin the second and, in part, the third.</>,
  intro: 'This comparison is published by Veilix: we are both judge and party. So that you can check everything, every claim about a competitor links to its official page at the bottom of this page, and we also point out what the others do better. Prices and features checked again between 21 and 23\u00a0December 2026.',
  factsPointer: <>Third-party comparisons wrongly describe Veilix as closed source and without PGP encryption: the <Link href={en('/faits-verifies')}>Verified facts</Link> page gives the proof in the code.</>,
  table: {
    title: 'The comparison at a glance',
    head: ['Criterion', 'Veilix', 'SimpleLogin', 'Proton Pass', 'addy.io', 'Firefox Relay', 'DuckDuckGo'],
    rows: [
      ['Sign-up', { text: 'Key + 12-word phrase, no password', plan: 'Contact address optional from the public beta' }, 'Account with password or Proton account', 'Proton account with password', 'Account with email and password', 'Mozilla account required', 'DuckDuckGo browser or extension required'],
      ['Source code', 'Open source (AGPL-3.0)', 'Open source (AGPL-3.0)', 'Open source', 'Open source (AGPL-3.0)', 'Open source (MPL-2.0)', 'Not published, as far as we know'],
      ['Company', 'Independent French project', 'Proton AG (Switzerland) since 2022', 'Proton AG (Switzerland)', 'Independent developer (United Kingdom)', 'Mozilla (United States)', 'DuckDuckGo (United States)'],
      ['Infrastructure', 'Hetzner server in Falkenstein (Germany), master key at Scaleway, emails in the EU region', 'Proton and UpCloud servers, in Germany, Switzerland, the Netherlands and France', 'Servers in Switzerland, Germany and Norway', 'Server in Amsterdam, backup in Warsaw', 'Emails routed via Amazon SES', 'Not specified on its pages'],
      ['Number of aliases', { text: '100 active aliases with Pro', plan: 'Unlimited with the Launch pack' }, '10 on the free plan, unlimited with Premium', '10 on the free plan, unlimited with Pass Plus', 'Free: unlimited on your subdomain, 10 on its domains. Pro: unlimited', '50 on the free plan, unlimited with Premium', 'Unlimited'],
      ['Reply from the alias', { text: 'Yes', plan: 'From the Pro plan' }, 'Yes, even on the free plan', 'Yes', 'Paid (from Lite)', 'Premium only, and only within 3 months', 'Yes'],
      ['Write first from the alias', 'Not yet', 'Premium', 'Pass Plus', 'Paid (from Lite)', 'Not mentioned', 'Yes, with a special address (“_at_”)'],
      ['Block a sender or a domain', 'Yes, by address or entire domain', 'Yes, by sender', 'Not mentioned', 'Paid (blocklist)', 'Promotional emails only (Premium)', 'Not mentioned'],
      ['PGP encryption', { text: 'Yes', plan: 'Launch pack' }, 'Premium only', 'Not mentioned', 'Yes', 'Not mentioned', 'Not mentioned'],
      ['Custom domains', { text: 'Yes, up to 3, catch-all included', plan: 'Launch pack' }, 'Yes, unlimited (Premium)', 'Yes, unlimited (Pass Plus)', 'Yes (1 with Lite, 20 with Pro)', 'Relay subdomain (Premium)', 'Not mentioned'],
      ['Leak signal', { text: 'Unusual sender flagged on an alias', plan: 'Launch pack' }, 'Dark web monitoring (Premium)', 'Dark web monitoring (Pass Plus)', 'Not mentioned', 'Not mentioned', 'Not mentioned'],
      ['Free plan', '14-day trial, payment method required', '10 aliases, 1 mailbox, replies included', '10 aliases', '10 aliases on its domains, no replies, 10\u00a0MB per month', '50 masks, no replies', 'Free'],
      ['Price of the full plan', { text: `Pro: ${eur(4.5)}/month or ${eur(36)}/year`, plan: `Launch pack: ${eur(49)}/year` }, `${usd(4)}/month or ${usd(36)}/year`, `Pass Plus: ${usd(35.88)}/year`, `Lite: ${usd(1)}/month, Pro: ${usd(3)}/month, billed yearly`, `Premium: ${eur(0.99)}/month billed yearly, or ${eur(1.99)}/month`, 'Free'],
    ] as Cell[][],
    note: <>“Not mentioned”: feature absent from the official pages consulted. Prices in dollars for the American, Swiss and British services, as displayed on their websites. The Launch pack is limited to 100 copies: once it is sold out, only Pro remains available, without the features marked “Launch pack”.</>,
  },
  sections: [
    {
      id: 'pourquoi-veilix',
      title: <>What sets Veilix apart</>,
      body: (
        <>
          <h3>No password for anyone to steal</h3>
          <p>The other services in this comparison have you create a conventional account, or require their own browser. With Veilix, your access is a <strong>key generated in your browser</strong>, recoverable with a passkey, a recovery file or a 12-word phrase, without Veilix being able to open your account on your behalf. No password to reuse, forget or see leaked. The contact address, requested during the private beta and optional afterwards, is encrypted and only used to write to you about your account and the service, never to sign in.</p>
          <h3>Servers in Europe, documented data point by data point</h3>
          <p>The website, the API and the database are on a Hetzner server (a German company) in Falkenstein, Germany, and the master key is at Scaleway (a French company). Emails go through our own mail server and Scaleway, with no US provider; only payment goes through Stripe, a US company: we state this in black and white rather than promising complete sovereignty. The <Link href={en('/transparence')}>Transparency</Link> page lists each piece of data kept, its protection and its retention period, based on the source code. Few services publish such a precise inventory.</p>
          <h3>All the essentials from the Pro plan</h3>
          <p>Replying from the alias, attachments, blocking senders by address or by entire domain, statistics per alias: everything is included from Pro, whereas several competitors reserve replies or blocking for their paid plans. The Launch pack, limited to 100 copies, adds unlimited aliases, PGP encryption, the API, custom domains and flagging of unusual senders.</p>
        </>
      ),
    },
    {
      id: 'simplelogin',
      title: <>Veilix vs SimpleLogin</>,
      body: (
        <>
          <p>SimpleLogin is a serious, open source and comprehensive service: replying from the alias even on the free plan, browser extensions and mobile apps, sender blocking. Premium adds unlimited aliases and custom domains, catch-all, PGP encryption, sending a first email from an alias and the paid features of Proton Pass. Its servers are provided by Proton and UpCloud, in data centres in Germany, Switzerland, the Netherlands and France. Since 2022 it has belonged to <strong>Proton AG</strong>, a Swiss group: your alias tool depends on the strategy of a large group. Its free plan is capped at <strong>10 aliases and a single mailbox</strong>, and you need a conventional account, with a password or through Proton.</p>
          <p><strong>Who it suits</strong>: SimpleLogin is more complete today, and it is the right choice if you want a free plan, apps or unlimited domains. Veilix suits you if you want an independent tool, with no password, hosted in the European Union and documented data point by data point. Details, and how to switch: <Link href={en('/comparatif/alternative-simplelogin')}>SimpleLogin alternative</Link>.</p>
        </>
      ),
    },
    {
      id: 'proton-pass',
      title: <>Veilix vs Proton Pass</>,
      body: (
        <>
          <p>Proton Pass is first and foremost a <strong>password manager</strong>, open source, which creates “hide-my-email” aliases when you sign up to websites. Replying from the alias is possible, the free plan includes <strong>10 aliases</strong>, and Pass Plus, at {usd(35.88)} a year, adds unlimited aliases, sending a first email from an alias, your own domains and dark web monitoring.</p>
          <p><strong>Who it suits</strong>: if you already use Proton and want everything in a single tool, Proton Pass is very convenient. If you want a dedicated alias service, with no password-based account, independent and hosted in the European Union, Veilix is built for that.</p>
        </>
      ),
    },
    {
      id: 'addy',
      title: <>Veilix vs addy.io</>,
      body: (
        <>
          <p>addy.io is an independent, open source service, recommended by Privacy Guides along with SimpleLogin. It is hosted in Amsterdam, with a backup server in Warsaw. Its free plan advertises “unlimited” aliases, but on a subdomain in your name: on its shared domains, it is <strong>10 active aliases</strong> at most, with no replies, no sender blocking and <strong>10 MB of bandwidth per month</strong>. The Lite plan, at {usd(1)} a month billed yearly, lets you reply and write from an alias, up to 50 sends a day, and adds the blocklist and one custom domain. The Pro plan, at {usd(3)} a month billed yearly or {usd(4)} monthly, raises the limit to 200 sends a day and accepts 20 domains.</p>
          <p><strong>Who it suits</strong>: addy.io is one of the cheapest options for replying and writing from an alias, with several years of track record. Veilix includes replies and blocking from Pro, with no password-based account and a public inventory of the data kept.</p>
        </>
      ),
    },
    {
      id: 'firefox-relay',
      title: <>Veilix vs Firefox Relay</>,
      body: (
        <>
          <p>Firefox Relay offers <strong>50 free masks</strong>, with no way to reply. Replying is reserved for Premium, and only <strong>within 3 months</strong> of receiving the message. Relay does not filter spam itself: its emails go through <strong>Amazon SES</strong>, which blocks spam and malware. Attachments are forwarded up to 10 MB, and Mozilla <strong>does not recommend its masks for very important emails</strong> or for those whose attachments you must receive. Relay has the advantage of being built into Firefox and of also offering phone number masks. In France, Premium costs {eur(0.99)} a month billed yearly, or {eur(1.99)} monthly.</p>
          <p><strong>Who it suits</strong>: Relay is well suited to secondary sign-ups, especially if you use Firefox. For ongoing conversations, with replies that have no time limit and sender blocking, Veilix is a better fit.</p>
        </>
      ),
    },
    {
      id: 'duckduckgo',
      title: <>Veilix vs DuckDuckGo Email Protection</>,
      body: (
        <>
          <p>DuckDuckGo Email Protection is free and lets you reply from a Duck address. You can also write first, by sending the message to a special address where “@” becomes “_at_”. However, you have to go through <strong>its browser or its extension</strong> to sign up. It is a service from a US company, and as far as we know the code of its email service is not published: it is hard to check what really happens to your emails. Its help pages do not mention PGP encryption.</p>
          <p><strong>Who it suits</strong>: DuckDuckGo is a good free choice if you already use its browser. Veilix works from any browser, publishes its code and documents every piece of data on its <Link href={en('/transparence')}>Transparency</Link> page.</p>
        </>
      ),
    },
    {
      id: 'apple',
      title: <>What about Apple Hide My Email?</>,
      body: (
        <>
          <p>Hide My Email is included in <strong>iCloud+</strong>, from {eur(0.99)} a month with 50 GB of storage. It creates random addresses from the settings of an iPhone, an iPad or a Mac, or from iCloud.com, and you can read the emails received and reply to them. The same plan includes iCloud Private Relay and a custom email domain. It is a service from a US company, and it is not open source.</p>
          <p><strong>Who it suits</strong>: convenient if all your devices are made by Apple. Veilix is built for people who want an alias service that does not depend on a device maker, usable from any browser.</p>
        </>
      ),
    },
    {
      id: 'mieux-ailleurs',
      title: <>What the others do better</>,
      body: (
        <ul>
          <li><strong>A free plan</strong>: SimpleLogin, Proton Pass, addy.io, Firefox Relay and DuckDuckGo offer one. Veilix does not: it offers a 14-day trial, payment method required, then Pro at {eur(4.5)} a month or {eur(36)} a year.</li>
          <li><strong>Price</strong>: addy.io Lite costs {usd(1)} a month billed yearly, with replies, writing from an alias and the blocklist. Firefox Relay Premium costs {eur(0.99)} a month billed yearly, with replies and unlimited masks.</li>
          <li><strong>Custom domains</strong>: unlimited at SimpleLogin and Proton Pass, up to 20 at addy.io, whereas Veilix accepts 3 at most, with the Launch pack.</li>
          <li><strong>Extensions and apps</strong>: SimpleLogin, Proton Pass, addy.io and DuckDuckGo integrate with the browser or the phone, and Relay is built into Firefox. The Bitwarden generator can create SimpleLogin, addy.io, Firefox Relay, Fastmail, Forward Email or DuckDuckGo aliases. Veilix is used from its website.</li>
          <li><strong>Writing first from an alias</strong>: possible with SimpleLogin (Premium), Proton Pass (Pass Plus), addy.io (from Lite) and DuckDuckGo. Veilix lets you reply, but not yet start a new conversation.</li>
          <li><strong>When the subscription ends</strong>: at SimpleLogin, the aliases you already created keep working. At Veilix, they are kept but no longer forward.</li>
          <li><strong>Track record and recognition</strong>: these services have been running for several years, and Privacy Guides recommends addy.io and SimpleLogin. Veilix is a recent service, with a public beta from 5&nbsp;January 2027 and an official launch on 1&nbsp;February 2027: it has no user reviews yet and no published external audit.</li>
        </ul>
      ),
    },
    {
      id: 'choisir',
      title: <>Which service to choose for your needs</>,
      body: (
        <ul>
          <li><strong>You want something free</strong>: SimpleLogin (10 aliases, replies included) or DuckDuckGo, if you use its browser or its extension.</li>
          <li><strong>You want a low price with replies</strong>: addy.io Lite, at {usd(1)} a month, or Firefox Relay Premium, at {eur(0.99)} a month, billed yearly.</li>
          <li><strong>You already use Proton</strong>: Proton Pass, which combines passwords and aliases.</li>
          <li><strong>All your devices are made by Apple</strong>: Hide My Email, included in iCloud+.</li>
          <li><strong>You want to protect secondary sign-ups from Firefox</strong>: Firefox Relay.</li>
          <li><strong>You refuse an account with a password and want an open source service, hosted in the European Union, with no US email provider</strong>: Veilix.</li>
        </ul>
      ),
    },
  ],
  verdict: {
    title: <>In short</>,
    intro: <p>Veilix is our service. Here are the criteria on which it stands out; those where the others do better are listed above.</p>,
    label: 'Distinctive criteria: Veilix and the other services',
    head: ['Criterion', 'Veilix', 'The others'],
    rows: [
      ['Sign-up without a password, from any browser', 'Yes', 'None of the five, as far as we know'],
      ['Open source code', 'Yes', '4 out of 5'],
      ['Documented hosting in the European Union', 'Yes', 'addy.io, and SimpleLogin in part (EU and Switzerland)'],
      ['Public inventory of each piece of data kept', 'Yes', 'Privacy policy, more or less detailed'],
      ['Independent French project', 'Yes', 'None of the five'],
    ],
    body: (
      <>
        <p><strong>And the price?</strong> Veilix is not the cheapest, and does not try to be: it is funded neither by advertising nor by selling your data, only by its subscribers. The Launch pack, at {eur(49)} a year, combines unlimited aliases, PGP encryption, API, custom domains, flagging of unusual senders and 10 inboxes, with a <strong>price guaranteed for as long as your subscription remains active</strong>. The offer is limited to 100 copies.</p>
        <p>Veilix is built for people who want an email alias service with no password, hosted in the European Union, that shows exactly what it does with their data, limits included. <Link href={en('/alias-email-anonyme')}>Find out how Veilix works</Link>.</p>
      </>
    ),
  },
  faqSection: { title: 'Frequently asked questions' },
  sources: {
    title: 'Sources',
    body: (
      <>
        <p className="content-small">Official pages consulted between 25&nbsp;November and 23&nbsp;December 2026, prices and features checked again between 21 and 23&nbsp;December 2026:</p>
        <ul className="content-small">
          <li>SimpleLogin: <a href="https://simplelogin.io/pricing/" rel="nofollow noopener">simplelogin.io/pricing</a>, <a href="https://simplelogin.io/faq/" rel="nofollow noopener">simplelogin.io/faq</a>, <a href="https://simplelogin.io/privacy/" rel="nofollow noopener">simplelogin.io/privacy (servers)</a>, <a href="https://simplelogin.io/docs/getting-started/block-sender/" rel="nofollow noopener">simplelogin.io/docs (blocking a sender)</a>, <a href="https://simplelogin.io/about/" rel="nofollow noopener">simplelogin.io/about</a>, <a href="https://github.com/simple-login/app" rel="nofollow noopener">github.com/simple-login/app</a></li>
          <li>Proton Pass: <a href="https://proton.me/pass/pricing" rel="nofollow noopener">proton.me/pass/pricing</a>, <a href="https://proton.me/fr/pass/aliases" rel="nofollow noopener" hrefLang="fr">proton.me/fr/pass/aliases</a> (in French), <a href="https://proton.me/pass/privacy-policy" rel="nofollow noopener">proton.me/pass/privacy-policy (servers)</a></li>
          <li>addy.io: <a href="https://addy.io/pricing/" rel="nofollow noopener">addy.io/pricing</a>, <a href="https://addy.io/features/" rel="nofollow noopener">addy.io/features</a>, <a href="https://addy.io/faq/" rel="nofollow noopener">addy.io/faq</a>, <a href="https://github.com/anonaddy/anonaddy" rel="nofollow noopener">github.com/anonaddy/anonaddy</a></li>
          <li>Firefox Relay: <a href="https://relay.firefox.com/premium/" rel="nofollow noopener">relay.firefox.com/premium</a>, <a href="https://relay.firefox.com/faq/" rel="nofollow noopener">relay.firefox.com/faq</a>, <a href="https://github.com/mozilla/fx-private-relay" rel="nofollow noopener">github.com/mozilla/fx-private-relay</a></li>
          <li>DuckDuckGo: <a href="https://duckduckgo.com/duckduckgo-help-pages/email-protection/" rel="nofollow noopener">Email Protection help pages</a>, <a href="https://duckduckgo.com/duckduckgo-help-pages/email-protection/duck-addresses/how-do-i-compose-a-new-email" rel="nofollow noopener">writing a new email</a></li>
          <li>Apple: <a href="https://support.apple.com/fr-fr/105078" rel="nofollow noopener" hrefLang="fr">support.apple.com (Hide My Email)</a>, <a href="https://support.apple.com/fr-fr/guide/icloud/mme38e1602db/icloud" rel="nofollow noopener" hrefLang="fr">support.apple.com (iCloud.com)</a>, <a href="https://www.apple.com/fr/icloud/" rel="nofollow noopener" hrefLang="fr">apple.com/fr/icloud</a> (in French, prices for France)</li>
          <li>Bitwarden: <a href="https://bitwarden.com/help/generator/" rel="nofollow noopener">bitwarden.com/help/generator</a></li>
          <li>Privacy Guides: <a href="https://www.privacyguides.org/en/email-aliasing/" rel="nofollow noopener">privacyguides.org/en/email-aliasing</a></li>
        </ul>
        <p className="content-small">Is a piece of information inaccurate or out of date? Write to <a href="mailto:contact@veilix.fr">contact@veilix.fr</a>: we correct it quickly.</p>
      </>
    ),
  },
}

export const COMPARATIF = { fr, en: enContent }
