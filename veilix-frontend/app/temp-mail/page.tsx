import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { InlineWaitlist } from '@/components/InlineWaitlist'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import { TableScroll } from '@/components/content/TableScroll'

const PATH = '/temp-mail'
const TITLE = 'Temp mail : les services d’email temporaire comparés, et quand préférer un alias'
const DESCRIPTION = 'Temp mail, tempmail, 10 minute mail : comment fonctionne un email temporaire, les services connus, leurs vraies limites, et la solution pour garder une adresse.'
const PUBLISHED = '2026-11-28'
const UPDATED = '2026-11-28'

const FAQ = [
  { q: 'Qu’est-ce qu’un temp mail ?', a: 'Un temp mail, ou email temporaire, est une adresse créée en un clic sur un site spécialisé, sans inscription. Les messages reçus s’affichent directement sur la page du service, puis l’adresse ou les messages expirent au bout d’une durée fixée par le service.' },
  { q: 'Un temp mail est-il anonyme ?', a: 'Le site où vous vous inscrivez ne connaît pas votre adresse habituelle. En revanche, le service de temp mail voit votre connexion, et sur certains services toute personne qui connaît l’adresse peut lire les messages. Ce n’est donc pas un outil de confidentialité pour des échanges personnels.' },
  { q: 'Pourquoi un site refuse-t-il mon adresse temporaire ?', a: 'De nombreux sites utilisent des listes de domaines d’email temporaire et refusent les adresses qui en font partie, pour limiter les faux comptes. Les domaines des services les plus connus y figurent presque toujours.' },
  { q: 'Peut-on garder une adresse temporaire ?', a: 'Pas de façon fiable : l’adresse dépend du service qui l’a créée, de sa durée de vie et de sa politique de suppression. Pour une adresse que vous gardez sans donner la vôtre, il faut un alias, qui relaie les messages vers votre propre boîte tant que vous le laissez actif.' },
  { q: 'Quelle est la différence entre un temp mail et un alias ?', a: 'Le temp mail est une boîte éphémère hébergée par le service, souvent sans mot de passe. L’alias est une adresse permanente qui transfère les messages vers votre boîte personnelle : vous seul les lisez, vous pouvez répondre, et vous le désactivez quand vous voulez.' },
]

export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Temp mail : comparatif des emails temporaires gratuits | Veilix', description: DESCRIPTION })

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

export default function TempMail() {
  return (
    <ContentShell breadcrumb="Temp mail">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: PUBLISHED, modified: UPDATED, breadcrumb: 'Temp mail', faq: FAQ })) }} />

      <h1>Temp mail : les services d&apos;email temporaire comparés, et quand préférer un alias</h1>
      <p className="lead">Un temp mail (on dit aussi tempmail, temporary mail, email temporaire ou 10 minute mail) est une adresse créée en un clic pour recevoir un message sans donner la vôtre. C&apos;est parfait pour un code ou un lien de confirmation. C&apos;est risqué pour tout compte que vous comptez garder.</p>
      <p className="updated">Mise à jour le 28 novembre 2026</p>

      <h2 id="fonctionnement">Comment fonctionne un temp mail</h2>
      <p>Vous ouvrez le site d&apos;un service d&apos;email temporaire : une adresse sur son domaine est générée immédiatement, sans compte ni mot de passe. Les messages envoyés à cette adresse s&apos;affichent sur la page du service. Au bout d&apos;un délai fixé par le service, de quelques minutes à quelques jours, l&apos;adresse ou les messages disparaissent.</p>
      <p>Le site où vous vous inscrivez ne voit donc jamais votre adresse habituelle. C&apos;est tout l&apos;intérêt, et c&apos;est aussi la limite : vous ne contrôlez ni la durée de vie de l&apos;adresse, ni qui peut lire la boîte.</p>

      <h2 id="services">Les services de temp mail les plus connus</h2>
      <Table
        head={['Service', 'Durée de vie', 'Accès à la boîte', 'À savoir']}
        rows={[
          ['YOPmail', 'Messages conservés 8 jours', 'Sans mot de passe : toute personne qui connaît le nom de la boîte peut la lire', 'Service français très utilisé, donc domaine souvent refusé par les sites'],
          ['10 Minute Mail', 'Adresse valable 10 minutes, prolongeable', 'Depuis la page du service, sans compte', 'Réception seule : impossible de répondre'],
          ['Guerrilla Mail', 'Messages effacés au bout d’une heure', 'Depuis la page du service, sans compte', 'Permet aussi d’envoyer des messages'],
        ]}
      />
      <p>Ces services remplissent bien leur rôle : recevoir un message rapidement, sans laisser votre adresse. Leurs conditions évoluent, vérifiez-les sur leur site avant de vous en servir pour quelque chose d&apos;important.</p>

      <h2 id="quand">Quand un temp mail suffit</h2>
      <ul>
        <li>Télécharger une seule fois un document, un guide ou un livre blanc.</li>
        <li>Recevoir un code de réduction ponctuel.</li>
        <li>Se connecter à un wifi public qui exige une adresse.</li>
        <li>Tester un service en quelques minutes, sans intention de le garder.</li>
      </ul>

      <h2 id="risques">Les risques d&apos;une adresse temporaire</h2>
      <ul>
        <li><strong>Boîte lisible par d&apos;autres</strong> : sur les services sans mot de passe, quelqu&apos;un qui devine ou retrouve l&apos;adresse lit vos messages, y compris un lien de réinitialisation de mot de passe.</li>
        <li><strong>Compte impossible à récupérer</strong> : une fois l&apos;adresse expirée, la récupération du compte part dans le vide.</li>
        <li><strong>Messages perdus</strong> : une facture, une confirmation de commande ou une alerte de sécurité arrivée trop tard n&apos;est jamais lue.</li>
        <li><strong>Adresse refusée</strong> : de nombreux sites bloquent les domaines d&apos;email temporaire connus.</li>
        <li><strong>Pas de réponse possible</strong> : la plupart des services ne permettent pas de répondre, ou seulement depuis une adresse partagée.</li>
      </ul>
      <div className="note">
        <p>Ne recevez jamais sur un temp mail un code de connexion, un document d&apos;identité, une facture ou un message de votre banque.</p>
      </div>

      <h2 id="comparatif">Temp mail ou alias : le comparatif</h2>
      <Table
        head={['Critère', 'Temp mail', 'Alias (Veilix)']}
        rows={[
          ['Durée de vie', 'Minutes à quelques jours', 'Tant que vous le gardez actif'],
          ['Qui lit les messages', 'Parfois toute personne qui connaît l’adresse', 'Vous seul, dans votre propre boîte'],
          ['Votre adresse est cachée', 'Oui', 'Oui'],
          ['Répondre', 'Rarement', 'Oui, depuis l’alias'],
          ['Récupérer le compte plus tard', 'Impossible après expiration', 'Oui'],
          ['Couper les messages', 'L’adresse expire seule', 'Désactivation en un clic'],
          ['Prix', 'Gratuit', 'Dès 2,39 € les 10 alias, ou 5,99 € par mois'],
        ]}
      />

      <h2 id="garder">Garder une adresse temporaire : l&apos;alias</h2>
      <p>Si vous utilisez un temp mail pour ne pas donner votre adresse à un site que vous comptez garder, l&apos;<Link href="/alias-email-anonyme">alias email</Link> est la solution durable :</p>
      <ul>
        <li>une adresse différente pour chaque site, qui transfère les messages vers <strong>votre boîte habituelle</strong> ;</li>
        <li>vous pouvez <strong>répondre</strong> depuis l&apos;alias sans révéler votre adresse ;</li>
        <li>vous le <strong>désactivez</strong> s&apos;il reçoit du spam ou s&apos;il fuite, sans toucher aux autres ;</li>
        <li>un alias par site vous montre <strong>quel site a laissé fuiter</strong> votre adresse.</li>
      </ul>
      <p>Pour la différence avec l&apos;email jetable au sens large, lisez notre guide <Link href="/email-jetable">email jetable ou alias</Link>. Pour choisir un service d&apos;alias, consultez le <Link href="/comparatif/meilleurs-alias-email">comparatif des services d&apos;alias</Link>.</p>

      <h2 id="faq">Questions fréquentes</h2>
      {FAQ.map(item => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}

      <h2 id="sources">Sources</h2>
      <ul>
        <li><a href="https://www.journaldugeek.com/telecharger/communication-et-mobiles/messagerie-instantanee-webmail/yopmail.html" rel="nofollow noopener">YOPmail : conservation des messages pendant 8 jours</a> (Journal du Geek)</li>
        <li><a href="https://www.clubic.com/telecharger-fiche443916-yopmail.html" rel="nofollow noopener">YOPmail : boîtes consultables sans identifiant ni mot de passe</a> (Clubic)</li>
        <li><a href="https://10minutemail.com/compare/10minutemail-vs-guerrillamail" rel="nofollow noopener">10 Minute Mail : durée de 10 minutes prolongeable, réception seule</a> (page publiée par le service)</li>
        <li><a href="https://www.techradar.com/reviews/guerrilla-mail-secure-email" rel="nofollow noopener">Guerrilla Mail : test du service</a> (TechRadar)</li>
      </ul>

      <h2 id="essayer">Une adresse temporaire qui dure</h2>
      <InlineWaitlist pitch="Un alias par site, relayé vers votre boîte : l’avantage du temp mail, sans la boîte publique ni l’expiration." />
    </ContentShell>
  )
}
