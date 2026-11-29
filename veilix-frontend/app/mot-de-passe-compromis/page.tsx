import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { InlineWaitlist } from '@/components/InlineWaitlist'
import { PasswordCheck } from '@/components/tools/PasswordCheck'
import { articleJsonLd, pageMetadata } from '@/lib/seo'

const PATH = '/mot-de-passe-compromis'
const TITLE = 'Mot de passe compromis : vérifiez s’il a fuité, sans jamais l’envoyer'
const DESCRIPTION = 'Vérifiez gratuitement si votre mot de passe apparaît dans une fuite de données, sans le transmettre à personne. Ce que signifie le résultat et que faire ensuite.'
const PUBLISHED = '2026-11-29'
const UPDATED = '2026-11-29'

const FAQ = [
  { q: 'Que veut dire « mot de passe compromis » ?', a: 'Un mot de passe est compromis quand il figure dans une fuite de données connue. Même s’il vient d’un autre compte, il fait partie des listes que les pirates essaient en premier : il ne doit plus être utilisé nulle part.' },
  { q: 'Est-ce risqué de taper mon mot de passe sur cette page ?', a: 'Non : le mot de passe ne quitte pas votre navigateur. Seuls les 5 premiers caractères de son empreinte SHA-1 sont envoyés, ce qui correspond à des centaines de mots de passe différents. La comparaison finale se fait sur votre appareil.' },
  { q: 'Mon mot de passe n’apparaît pas : est-il sûr ?', a: 'Il n’est simplement pas dans les fuites connues de la base Pwned Passwords. Un mot de passe court ou déjà utilisé ailleurs reste fragile : il doit être long, unique pour chaque compte, et protégé par la double authentification.' },
  { q: 'D’où viennent les données ?', a: 'De Pwned Passwords, la base de mots de passe issus de fuites publiée par Have I Been Pwned et consultée par de nombreux services de sécurité.' },
  { q: 'Que faire si mon mot de passe a fuité ?', a: 'Changez-le sur chaque compte où vous l’utilisez, en commençant par votre boîte mail, puis activez la double authentification. Un gestionnaire de mots de passe aide à avoir un mot de passe différent partout.' },
]

export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Mot de passe compromis : vérifier s’il a fuité | Veilix', description: DESCRIPTION })

export default function MotDePasseCompromis() {
  return (
    <ContentShell breadcrumb="Mot de passe compromis">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: PUBLISHED, modified: UPDATED, breadcrumb: 'Mot de passe compromis', faq: FAQ })) }} />

      <h1>Mot de passe compromis : vérifiez s&apos;il a fuité, sans jamais l&apos;envoyer</h1>
      <p className="lead">Un mot de passe compromis est un mot de passe qui figure dans une fuite de données connue. Testez le vôtre ci-dessous : la vérification se fait dans votre navigateur, et votre mot de passe n&apos;est transmis à personne, pas même à Veilix.</p>
      <p className="updated">Mise à jour le 29 novembre 2026</p>

      <PasswordCheck />

      <h2 id="fonctionnement">Comment la vérification protège votre mot de passe</h2>
      <ol>
        <li>Votre navigateur calcule l&apos;empreinte SHA-1 du mot de passe, une suite de 40 caractères.</li>
        <li>Seuls les <strong>5 premiers caractères</strong> de cette empreinte sont envoyés à Veilix, qui interroge la base Pwned Passwords sans lui transmettre votre adresse IP.</li>
        <li>La réponse contient des centaines d&apos;empreintes qui commencent par ces 5 caractères. Votre navigateur cherche la vôtre dans cette liste.</li>
      </ol>
      <p>Ni Veilix ni Have I Been Pwned ne peuvent donc savoir quel mot de passe vous avez testé, et rien n&apos;est conservé. Cette méthode, dite d&apos;anonymat k, est celle utilisée par de nombreux gestionnaires de mots de passe.</p>

      <h2 id="que-faire">Votre mot de passe apparaît dans une fuite : que faire ?</h2>
      <ol>
        <li><strong>Changez-le partout</strong> où vous l&apos;utilisez, en commençant par votre boîte mail : c&apos;est elle qui permet de réinitialiser tous vos autres comptes.</li>
        <li><strong>Activez la double authentification</strong> sur vos comptes importants.</li>
        <li><strong>Utilisez un mot de passe différent pour chaque compte</strong>, avec un gestionnaire de mots de passe.</li>
        <li><strong>Vérifiez votre boîte mail</strong> : connexions inconnues, règles de transfert ajoutées, messages envoyés que vous n&apos;avez pas écrits. Notre guide <Link href="/adresse-mail-piratee">adresse mail piratée</Link> détaille les signes et les gestes.</li>
      </ol>

      <h2 id="adresse">Mot de passe et adresse email : le duo que cherchent les pirates</h2>
      <p>Une fuite contient presque toujours le couple adresse email et mot de passe. Les pirates essaient ensuite ce couple sur des centaines d&apos;autres sites : c&apos;est le « bourrage d&apos;identifiants ». Un mot de passe unique bloque l&apos;attaque. Une adresse unique par site la rend encore plus difficile, car l&apos;identifiant volé ne sert nulle part ailleurs.</p>
      <p>C&apos;est le principe de l&apos;<Link href="/alias-email-anonyme">alias email</Link> : une adresse différente pour chaque site, relayée vers votre boîte. Si un site fuite, seul son alias est exposé, vous le désactivez, et vous savez d&apos;où vient la fuite.</p>

      <h2 id="faq">Questions fréquentes</h2>
      {FAQ.map(item => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}

      <h2 id="sources">Sources</h2>
      <ul>
        <li><a href="https://haveibeenpwned.com/API/v3#PwnedPasswords" rel="noopener">Pwned Passwords : recherche par plage d&apos;empreintes</a> (Have I Been Pwned)</li>
        <li><a href="https://blog.cloudflare.com/validating-leaked-passwords-with-k-anonymity/" rel="noopener">Vérifier les mots de passe ayant fuité avec l&apos;anonymat k</a> (Cloudflare)</li>
      </ul>

      <h2 id="essayer">Une adresse différente pour chaque site</h2>
      <InlineWaitlist pitch="Un alias par site : si un site fuite, seul son alias est exposé, et vous le coupez en un clic." />
    </ContentShell>
  )
}
