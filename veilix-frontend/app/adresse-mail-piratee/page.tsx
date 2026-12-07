import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { InlineWaitlist } from '@/components/InlineWaitlist'
import { articleJsonLd, pageMetadata } from '@/lib/seo'

const PATH = '/adresse-mail-piratee'
const TITLE = 'Comment savoir si mon adresse mail a été piratée, et que faire ?'
const DESCRIPTION = 'Pour savoir si votre adresse mail a été piratée : testez-la gratuitement sur Have I Been Pwned, repérez les 6 signes d’une boîte piratée et suivez les 6 gestes à faire tout de suite.'
const PUBLISHED = '2026-11-29'
const UPDATED = '2026-12-07'

const FAQ = [
  { q: 'Comment savoir si mon adresse mail a été piratée ?', a: 'Deux vérifications. 1) Saisissez l’adresse sur Have I Been Pwned ou Mozilla Monitor pour savoir si elle figure dans une fuite de données. 2) Dans votre boîte, cherchez une connexion inconnue, des messages envoyés que vous n’avez pas écrits ou une règle de transfert ajoutée. Un seul de ces signes suffit pour changer le mot de passe.' },
  { q: 'Comment savoir si mon mail a été piraté gratuitement ?', a: 'Have I Been Pwned et Mozilla Monitor sont gratuits : saisissez votre adresse pour voir les fuites connues qui la contiennent. Pour la boîte elle-même, consultez l’historique des connexions dans les paramètres de sécurité de votre messagerie.' },
  { q: 'Que faire si mon adresse mail a été piratée ?', a: 'Changez le mot de passe pour un mot de passe long et unique, déconnectez tous les appareils, supprimez les règles de transfert inconnues, activez la double authentification, puis changez les mots de passe des comptes importants et prévenez vos contacts.' },
  { q: 'Comment savoir si mon adresse mail a fuité ?', a: 'Saisissez-la sur Have I Been Pwned ou Mozilla Monitor : ces services gratuits indiquent dans quelles fuites de données connues elle apparaît, avec la date et le type de données exposées.' },
  { q: 'Mon adresse est dans une fuite : ma boîte est-elle piratée ?', a: 'Pas forcément. Cela signifie qu’un site où vous aviez un compte a perdu ses données. Votre boîte n’est piratée que si quelqu’un s’y connecte : changez le mot de passe s’il a pu fuiter, et surveillez les signes décrits sur cette page.' },
  { q: 'Peut-on supprimer son adresse d’une fuite ?', a: 'Non : une fois copiées, les données circulent. On peut seulement rendre l’adresse moins utile aux pirates, avec un mot de passe unique et la double authentification, ou utiliser des adresses différentes pour chaque site à l’avenir.' },
  { q: 'Pourquoi je reçois plus de spam et de faux mails ?', a: 'Les adresses issues de fuites sont revendues et réutilisées pour le spam et l’hameçonnage. Un faux mail qui cite un service dont vous êtes client n’est pas une preuve qu’il est authentique.' },
  { q: 'Faut-il changer d’adresse mail ?', a: 'Rarement : c’est long et toutes vos inscriptions en dépendent. Il vaut mieux sécuriser la boîte actuelle et, pour les nouvelles inscriptions, donner un alias par site plutôt que votre adresse.' },
]

export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Comment savoir si mon adresse mail a été piratée ? | Veilix', description: DESCRIPTION })

export default function AdresseMailPiratee() {
  return (
    <ContentShell breadcrumb="Adresse mail piratée">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: PUBLISHED, modified: UPDATED, breadcrumb: 'Adresse mail piratée', faq: FAQ })) }} />

      <h1>Comment savoir si mon adresse mail a été piratée, et que faire ?</h1>
      <p className="lead"><strong>Pour savoir si votre adresse mail a été piratée, saisissez-la sur Have I Been Pwned ou Mozilla Monitor (gratuit) : ils indiquent si elle figure dans une fuite de données.</strong> Si votre boîte elle-même est piratée, des signes ne trompent pas : connexion inconnue, messages envoyés que vous n&apos;avez pas écrits, règle de transfert ajoutée. Voici comment vérifier chaque cas, puis quoi faire.</p>
      <p className="updated">Mise à jour le 7 décembre 2026</p>

      <h2 id="fuite">1. Vérifier si votre adresse figure dans une fuite</h2>
      <p>Deux services gratuits font référence :</p>
      <ul>
        <li><a href="https://haveibeenpwned.com/" rel="noopener">Have I Been Pwned</a> : vous saisissez votre adresse, le site liste les fuites connues qui la contiennent, avec la date et les données exposées (mot de passe, téléphone, adresse postale…).</li>
        <li><a href="https://monitor.mozilla.org/" rel="noopener">Mozilla Monitor</a> : le service de Mozilla, qui s&apos;appuie sur les mêmes données et peut vous prévenir des nouvelles fuites.</li>
      </ul>
      <p>Apparaître dans une fuite ne veut pas dire que votre boîte est piratée. Cela veut dire qu&apos;un site où vous aviez un compte a perdu ses données. Le risque dépend de ce qui a fuité : si un mot de passe en faisait partie, changez-le partout où vous l&apos;utilisez. Vous pouvez tester un mot de passe sans le dévoiler avec notre <Link href="/mot-de-passe-compromis">vérificateur de mot de passe compromis</Link>.</p>

      <h2 id="signes">2. Les signes d&apos;une boîte mail piratée</h2>
      <ul>
        <li>Une <strong>alerte de connexion</strong> depuis un appareil ou un pays que vous ne connaissez pas.</li>
        <li>Des <strong>messages envoyés</strong> que vous n&apos;avez pas écrits, ou des contacts qui reçoivent des mails étranges « de votre part ».</li>
        <li>Une <strong>règle de transfert ou un filtre</strong> que vous n&apos;avez pas créé : c&apos;est une technique courante pour lire vos mails en silence.</li>
        <li>Un <strong>numéro ou une adresse de récupération</strong> modifiés.</li>
        <li>Des <strong>mails de réinitialisation de mot de passe</strong> que vous n&apos;avez pas demandés, sur d&apos;autres sites.</li>
        <li>Un mot de passe qui <strong>ne fonctionne plus</strong>.</li>
      </ul>

      <h2 id="que-faire">3. Que faire tout de suite</h2>
      <ol>
        <li><strong>Changez le mot de passe</strong> de votre boîte mail pour un mot de passe long et unique. Si vous ne pouvez plus vous connecter, utilisez la procédure de récupération de votre fournisseur.</li>
        <li><strong>Déconnectez tous les appareils</strong> depuis les paramètres de sécurité du compte.</li>
        <li><strong>Supprimez les règles de transfert et les filtres</strong> que vous ne reconnaissez pas, et vérifiez vos informations de récupération.</li>
        <li><strong>Activez la double authentification.</strong></li>
        <li><strong>Changez les mots de passe des comptes importants</strong> (banque, achats, réseaux sociaux) : la boîte mail permet de les réinitialiser.</li>
        <li><strong>Prévenez vos contacts</strong> si des messages ont été envoyés en votre nom.</li>
      </ol>
      <div className="note">
        <p>Dans les semaines qui suivent une fuite, les faux mails se multiplient : faux colis, fausse banque, faux remboursement. Ne cliquez sur aucun lien inattendu, même s&apos;il cite un service dont vous êtes client.</p>
      </div>

      <h2 id="eviter">4. Éviter que la prochaine fuite expose votre vraie adresse</h2>
      <p>Une adresse donnée partout finit dans plusieurs fuites, puis dans les listes de spam et d&apos;hameçonnage. La parade est de ne plus la donner : un <Link href="/alias-email-anonyme">alias email</Link> différent pour chaque site, relayé vers votre boîte.</p>
      <ul>
        <li>Si un site fuite, seul son alias est exposé : vous le <strong>désactivez</strong> et le spam s&apos;arrête.</li>
        <li>Vous savez <strong>quel site</strong> a laissé fuiter l&apos;adresse.</li>
        <li>Un faux mail qui arrive sur l&apos;alias de votre banque alors qu&apos;il prétend venir d&apos;un transporteur se repère tout de suite.</li>
      </ul>
      <p>Pour l&apos;actualité des fuites et des piratages, consultez notre <Link href="/blog">blog</Link>. Pour comparer les services d&apos;alias, voyez le <Link href="/comparatif/meilleurs-alias-email">comparatif</Link>.</p>

      <h2 id="faq">Questions fréquentes</h2>
      {FAQ.map(item => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}

      <h2 id="sources">Sources</h2>
      <ul>
        <li><a href="https://haveibeenpwned.com/" rel="noopener">Have I Been Pwned</a> (Troy Hunt)</li>
        <li><a href="https://monitor.mozilla.org/" rel="noopener">Mozilla Monitor</a> (Mozilla)</li>
      </ul>

      <h2 id="essayer">Ne plus donner votre vraie adresse</h2>
      <InlineWaitlist pitch="Un alias par site : la prochaine fuite n’exposera qu’un alias, que vous coupez en un clic." />
    </ContentShell>
  )
}
