import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'

const PATH = '/email-jetable'
const TITLE = 'Email jetable ou alias\u00a0: lequel choisir pour protéger votre adresse\u00a0?'
const DESCRIPTION = "Mail jetable, email temporaire ou alias\u00a0: à quoi sert chaque solution, leurs limites, et quand préférer un alias durable pour protéger votre adresse."
const PUBLISHED = '2026-11-28'
const UPDATED = '2026-12-13'

const FAQ = [
  { q: 'Comment créer une adresse mail jetable\u00a0?', a: "Il suffit d’ouvrir un service d’email temporaire\u00a0: une adresse est générée immédiatement, sans inscription. Elle expire ensuite, ou reste accessible à quiconque connaît son nom selon le service. Pour un compte que vous comptez garder, préférez un alias." },
  { q: 'Une adresse mail jetable est-elle sécurisée\u00a0?', a: "Elle protège votre adresse personnelle, mais pas vos messages\u00a0: sur de nombreux services, la boîte n’a pas de mot de passe et toute personne qui connaît l’adresse peut la lire. N’y recevez jamais de code de connexion, de facture ou de document personnel." },
  { q: 'Peut-on transformer une adresse jetable en vraie adresse ?', a: "Non. Une adresse jetable dépend du service qui l’a créée et de sa durée de vie. Si un compte important y est rattaché, changez l’adresse du compte dès que possible pour un alias ou votre adresse habituelle." },
  { q: 'Un alias est-il gratuit\u00a0?', a: "Certains services proposent quelques alias gratuits. Veilix est payant\u00a0: 4,50 € par mois ou 36 € par an pour 100 alias actifs, avec un essai gratuit de 14 jours." },
  { q: 'Un site peut-il refuser un alias\u00a0?', a: "C’est possible\u00a0: certains sites refusent les domaines d’alias ou d’adresses jetables qu’ils connaissent. Dans ce cas, utilisez votre adresse habituelle. Les domaines personnalisés du Pack de lancement de Veilix contournent ce problème\u00a0: vos alias portent alors votre propre nom de domaine." },
]

export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Email jetable\u00a0: limites et alternative durable | Veilix', description: DESCRIPTION })

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <TableScroll label={`Tableau : ${head.join(', ')}`}>
      <table>
        <thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </TableScroll>
  )
}

export default function EmailJetable() {
  return (
    <ContentShell breadcrumb="Email jetable">
      <JsonLd data={articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: PUBLISHED, modified: UPDATED, breadcrumb: 'Email jetable', faq: FAQ })} />

      <h1>Email jetable ou alias&nbsp;: lequel choisir pour protéger votre adresse&nbsp;?</h1>
      <p className="lead">Un email jetable, qu’on appelle aussi adresse mail temporaire, mail éphémère, mail poubelle ou fausse adresse mail, sert à s’inscrire quelque part sans donner sa vraie adresse. C’est pratique pour un usage unique, mais risqué pour tout compte que vous comptez garder. L’alias email répond au même besoin, en durable.</p>
      <p className="updated">Mise à jour le 13 décembre 2026</p>

      <h2 id="definition">Qu’est-ce qu’un email jetable&nbsp;?</h2>
      <p>Un email jetable est une adresse créée en un instant, sans inscription, par un service d’email temporaire. Vous la donnez à un site, vous lisez le message reçu (un lien de confirmation, un code), puis vous l’oubliez.</p>
      <p>Selon le service, l’adresse expire au bout de quelques minutes ou de quelques jours, ou reste ouverte sans mot de passe&nbsp;: toute personne qui connaît son nom peut alors lire les messages.</p>

      <h2 id="quand">Quand l&apos;email jetable suffit</h2>
      <ul>
        <li>Télécharger un document ou un livre blanc une seule fois.</li>
        <li>Obtenir un code de réduction ponctuel.</li>
        <li>Accéder à un wifi public qui demande une adresse.</li>
        <li>Tester un service que vous ne garderez pas.</li>
      </ul>
      <p>Dans ces cas, un service gratuit d’email temporaire fait très bien l’affaire&nbsp;: nous comparons les plus connus dans notre guide <Link href="/temp-mail">temp mail</Link>.</p>

      <h2 id="limites">Les limites de l’email jetable</h2>
      <ul>
        <li><strong>Messages perdus</strong> : une facture, une confirmation de commande ou une alerte de sécurité arrivée après l’expiration ne vous parvient jamais.</li>
        <li><strong>Compte irrécupérable</strong> : si vous oubliez votre mot de passe, la réinitialisation part vers une adresse qui n’existe plus.</li>
        <li><strong>Boîte souvent publique</strong> : sans mot de passe, quelqu’un d’autre peut lire vos messages et réinitialiser votre compte à votre place.</li>
        <li><strong>Domaines bloqués</strong> : de nombreux sites refusent les adresses des services jetables qu’ils connaissent.</li>
        <li><strong>Réponse difficile</strong> : la plupart de ces services ne permettent pas de répondre, ou alors depuis une adresse que tout le monde peut utiliser.</li>
      </ul>

      <h2 id="alias">L’alias, une adresse jetable qui dure</h2>
      <p>Un <Link href="/alias-email-anonyme">alias email</Link> garde l’avantage principal de l’adresse jetable (le site ne connaît pas votre adresse) sans ses inconvénients&nbsp;:</p>
      <ul>
        <li>il reste actif tant que vous le souhaitez et relaie les messages vers <strong>votre propre boîte</strong>, que vous seul lisez&nbsp;;</li>
        <li>vous pouvez <strong>répondre</strong> depuis l’alias sans révéler votre adresse&nbsp;;</li>
        <li>vous le <strong>désactivez</strong> en un clic s’il reçoit du spam ou s’il fuite&nbsp;;</li>
        <li>un alias par site vous montre <strong>qui a revendu ou laissé fuiter</strong> votre adresse.</li>
      </ul>

      <h2 id="comparatif">Email jetable, alias Gmail ou alias dédié&nbsp;: le comparatif</h2>
      <Table
        head={['Critère', 'Email jetable', 'Alias Gmail avec +', 'Alias dédié (Veilix)']}
        rows={[
          ['Durée de vie', 'Minutes à quelques jours', 'Permanente', 'Tant que vous le gardez actif'],
          ['Qui peut lire les messages', 'Souvent toute personne qui connaît l’adresse', 'Vous', 'Vous'],
          ['Adresse personnelle cachée', 'Oui', 'Non, elle reste lisible avant le +', 'Oui'],
          ['Répondre', 'Rarement', 'Oui, depuis votre adresse réelle', 'Oui, depuis l’alias'],
          ['Récupérer un compte', 'Impossible après expiration', 'Oui', 'Oui'],
          ['Couper les messages', 'Inutile, l’adresse expire', 'Par filtres', 'Désactivation en un clic'],
          ['Prix', 'Gratuit', 'Gratuit', '4,50 € par mois ou 36 € par an'],
        ]}
      />
      <p>Les services d’email temporaire répondent bien au besoin ponctuel. Ils ne sont pas conçus pour les comptes que vous gardez&nbsp;: banque, administration, achats, réseaux sociaux.</p>

      <h2 id="choisir">Quelle solution choisir ?</h2>
      <ol>
        <li><strong>Usage unique et sans importance</strong> : un email jetable gratuit suffit.</li>
        <li><strong>Compte que vous garderez</strong> (boutique, newsletter, service en ligne)&nbsp;: un alias, pour pouvoir le couper plus tard sans perdre l’accès.</li>
        <li><strong>Comptes sensibles</strong> (banque, impôts, santé)&nbsp;: votre adresse habituelle, protégée par un mot de passe fort et la double authentification.</li>
      </ol>
      <p>Les différences entre services d’alias, dont SimpleLogin, Proton Pass et Firefox Relay, sont détaillées dans notre <Link href="/comparatif/meilleurs-alias-email">comparatif</Link>. Les prix de Veilix sont sur la page <Link href="/pricing">Tarifs</Link>, avec un essai gratuit de 14 jours.</p>

      <h2 id="faq">Questions fréquentes</h2>
      {FAQ.map(item => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
    </ContentShell>
  )
}
