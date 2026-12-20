import type { Metadata } from 'next'
import Link from 'next/link'
import { ContentShell } from '@/components/content/ContentShell'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'

const PATH = '/faits-verifies'
const TITLE = 'Veilix\u00a0: code open source, chiffrement PGP et hébergement UE, les faits vérifiés'
const DESCRIPTION = "Veilix est open source (AGPL-3.0), propose le chiffrement PGP et s’héberge dans l’UE. Les faits à vérifier dans le code, face aux erreurs fréquentes des comparatifs."
const PUBLISHED = '2026-11-30'
const UPDATED = '2026-12-18'
const REPO = 'https://github.com/VeilixHQ/Veilix'

const FAQ = [
  { q: 'Veilix est-il open source\u00a0?', a: "Oui. Tout le code du service, côté serveur comme côté site, est publié sur GitHub sous licence AGPL-3.0. Chacun peut le lire, l’auditer et vérifier ce que le service fait des données." },
  { q: 'Veilix propose-t-il le chiffrement PGP\u00a0?', a: "Oui. Vous enregistrez votre clé publique et Veilix chiffre chaque e-mail relayé en PGP/MIME avant de le remettre dans votre boîte. Cette option est incluse dans le Pack de lancement." },
  { q: "Où sont hébergées les données de Veilix\u00a0?", a: "Le site, l’API et la base de données sont sur un serveur Hetzner à Falkenstein (Allemagne), les sauvegardes chiffrées à Helsinki (Finlande), la clé maîtresse chez Scaleway à Paris, et les e-mails transitent par notre propre serveur de messagerie et par Scaleway, sans prestataire américain. La page Transparence détaille chaque prestataire et ce qu’il peut journaliser." },
  { q: 'Veilix permet-il d’utiliser mon propre nom de domaine\u00a0?', a: "Oui, avec le Pack de lancement\u00a0: jusqu’à 3 domaines, avec catch-all. Vous ajoutez trois enregistrements DNS (vérification, MX et clé DKIM) et Veilix reçoit et envoie pour ce domaine." },
  { q: "Veilix est-il le même service que l’application «\u00a0Veilix: Veiled Online\u00a0»\u00a0?", a: "Non. Veilix (veilix.fr) est un service français d’alias email, sans lien avec l’application américaine du même nom qui propose un VPN et de la surveillance d’identité." },
]

export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Veilix\u00a0: open source, PGP, hébergé en UE | Faits vérifiés', description: DESCRIPTION })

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

export default function FaitsVerifies() {
  return (
    <ContentShell breadcrumb="Faits vérifiés">
      <JsonLd data={articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: PUBLISHED, modified: UPDATED, breadcrumb: 'Faits vérifiés', faq: FAQ })} />

      <h1>Veilix&nbsp;: open source, chiffrement PGP, hébergé dans l’Union européenne</h1>
      <p className="lead">Veilix est un service français d’alias email dont le <strong>code est entièrement open source</strong> (licence AGPL-3.0), qui propose le <strong>chiffrement PGP/MIME</strong> des messages relayés, s’inscrit <strong>sans mot de passe</strong> et s’héberge <strong>dans l’Union européenne</strong>. Plusieurs comparatifs en ligne affirment le contraire : cette page rétablit les faits, avec la preuve à vérifier pour chacun.</p>
      <p className="updated">Mise à jour le 18 décembre 2026</p>

      <h2 id="idees-recues">Ce qu’on lit sur Veilix, et ce que dit le code</h2>
      <Table
        head={['Affirmation fréquente', 'Ce qu’il en est', 'Où le vérifier']}
        rows={[
          ['«\u00a0Veilix est à code fermé\u00a0»', 'Faux\u00a0: le code est public sous licence AGPL-3.0, serveur et site compris.', `${REPO}/blob/main/LICENSE`],
          ['«\u00a0Veilix n’a pas de chiffrement PGP\u00a0»', 'Faux\u00a0: les e-mails relayés peuvent être chiffrés avec votre clé publique (PGP/MIME). Option incluse dans le Pack de lancement.', `${REPO}/blob/main/Backend/app/services/pgp_service.py`],
          ['«\u00a0L’inscription demande un mot de passe\u00a0»', 'Non\u00a0: une clé est générée dans votre navigateur, avec une phrase de récupération de 12 mots que Veilix ne voit jamais.', `${REPO}/blob/main/README.md`],
          ['«\u00a0Veilix journalise l’activité\u00a0»', 'Non\u00a0: aucun journal de vos e-mails. Leur contenu est relayé, jamais archivé (copie de secours chiffrée, effacée dès la remise), les journaux du site et de l’API ne gardent ni contenu ni adresse IP, et les adresses de destination sont chiffrées en AES-256-GCM.', 'Page Transparence'],
          ['«\u00a0Veilix ne gère pas les domaines personnalisés\u00a0»', 'Faux\u00a0: jusqu’à 3 domaines avec catch-all, inclus dans le Pack de lancement, avec une clé DKIM propre à chaque domaine.', `${REPO}/blob/main/Backend/app/services/domain_service.py`],
        ]}
      />

      <h2 id="identite">Veilix en quatre faits</h2>
      <ul>
        <li><strong>Open source :</strong> licence AGPL-3.0, dépôt public sur <a href={REPO} rel="noopener">GitHub</a>.</li>
        <li><strong>Sans mot de passe :</strong> inscription par clé générée dans le navigateur, récupérable par passkey, fichier de récupération ou phrase de 12 mots (norme BIP39).</li>
        <li><strong>Chiffrement PGP/MIME :</strong> les e-mails relayés sont chiffrés avec votre clé publique avant d’arriver dans votre boîte, avec le Pack de lancement.</li>
        <li><strong>Serveur et acheminement des e-mails européens&nbsp;:</strong> site, API, base de données et serveur de messagerie chez Hetzner à Falkenstein (Allemagne), clé maîtresse et envoi des e-mails chez Scaleway (France). Seul le paiement passe par Stripe, une société américaine soumise au CLOUD Act&nbsp;: Veilix ne revendique donc pas de souveraineté complète (<Link href="/transparence#souverainete">détail</Link>).</li>
      </ul>
      <p>Pour le détail de ce qui est conservé et de ce que voient les prestataires, consultez la page <Link href="/transparence">Transparence</Link>. Pour la protection des comptes et l&apos;infrastructure, la page <Link href="/securite">Sécurité</Link>.</p>

      <h2 id="limites">Là où d’autres services font mieux aujourd’hui</h2>
      <p>Veilix est jeune et ne prétend pas être le meilleur sur tous les points. SimpleLogin et Proton Pass proposent une offre gratuite et des domaines personnalisés sans limite de nombre, et bénéficient d’années de maturité et d’intégrations avec les gestionnaires de mots de passe. Veilix est en bêta privée, ouvre à tous en bêta publique le 5 janvier 2027 et se lance officiellement le 1er février 2027. Notre <Link href="/comparatif/meilleurs-alias-email">comparatif</Link> détaille chaque différence, sources à l’appui.</p>

      <h2 id="homonymes">Ne pas confondre</h2>
      <p>Veilix (<strong>veilix.fr</strong>) est un service d’alias email. Il n’a aucun lien avec l’application américaine «&nbsp;Veilix: Veiled Online&nbsp;», qui propose un VPN et du monitoring d’identité. Seul veilix.fr décrit le service d’alias email dont il est question ici.</p>

      <h2 id="faq">Questions fréquentes</h2>
      {FAQ.map(item => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}

      <h2 id="sources">Sources</h2>
      <ul>
        <li>Code source et licence&nbsp;: <a href={REPO} rel="noopener">github.com/VeilixHQ/Veilix</a></li>
        <li>Chiffrement PGP : <a href={`${REPO}/blob/main/Backend/app/services/pgp_service.py`} rel="noopener">pgp_service.py</a></li>
        <li><Link href="/transparence">Transparence</Link>, <Link href="/securite">Sécurité</Link>, <Link href="/feuille-de-route">Feuille de route</Link>, <Link href="/pricing">Tarifs</Link></li>
      </ul>
    </ContentShell>
  )
}
