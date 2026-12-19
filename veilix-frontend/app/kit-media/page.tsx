import type { Metadata } from 'next'
import Link from 'next/link'
import Image from 'next/image'
import { ContentShell } from '@/components/content/ContentShell'
import { articleJsonLd, pageMetadata } from '@/lib/seo'
import { TableScroll } from '@/components/content/TableScroll'
import { JsonLd } from '@/components/JsonLd'

const PATH = '/kit-media'
const TITLE = 'Kit média de Veilix'
const DESCRIPTION = 'Logos, couleurs, typographie, présentation et faits clés de Veilix, le service d’alias email anonymes open source hébergé en Europe.'
const UPDATED = '2026-12-13'

const LOGOS = [
  { name: 'Logo blanc', usage: 'Sur fond sombre', file: '/vlx-white.svg', format: 'SVG', bg: '#060608' },
  { name: 'Logo noir', usage: 'Sur fond clair', file: '/vlx-black.svg', format: 'SVG', bg: '#ffffff' },
  { name: "Icône d'application", usage: 'Avatars et icônes', file: '/logo.png', format: 'PNG 512 × 512', bg: '#f1f5f9' },
  { name: 'Symbole', usage: 'Fond transparent', file: '/vlx-mark.svg', format: 'SVG', bg: '#edf2fb' },
  { name: 'Symbole blanc', usage: 'Fond transparent', file: '/vlx-mark-white.png', format: 'PNG 845 × 759', bg: '#0b1630' },
]

const COLORS = [
  { name: 'Encre Veilix', hex: '#0B1630' },
  { name: 'Voile 1', hex: '#EDF2FB' },
  { name: 'Voile 4', hex: '#CCDBFD' },
  { name: 'Voile 7', hex: '#ABC4FF' },
  { name: 'Blanc', hex: '#FFFFFF' },
]


export const metadata: Metadata = pageMetadata({ path: PATH, title: 'Kit média | Veilix', description: DESCRIPTION })

export default function KitMedia() {
  return (
    <ContentShell breadcrumb="Kit média">
      <JsonLd data={articleJsonLd({ path: PATH, title: TITLE, description: DESCRIPTION, published: UPDATED, modified: UPDATED, breadcrumb: 'Kit média' })} />

      <h1>Kit média</h1>
      <p className="lead">Tout ce qu&apos;il faut pour parler de Veilix : présentation, faits clés, logos et couleurs. Vous pouvez les utiliser librement dans un article, un comparatif ou une vidéo consacrés au service.</p>
      <p className="updated">Mise à jour le 13 décembre 2026</p>

      <h2 id="presentation">Veilix en quelques mots</h2>
      <div className="note">
        <p>Veilix est un service d&apos;alias email anonymes, open source et hébergé en Europe. Chaque site reçoit une adresse différente, qui relaie les messages vers votre boîte personnelle sans jamais la dévoiler. Sans compte, sans mot de passe, et sans archive de vos e-mails.</p>
      </div>

      <h2 id="faits">Faits clés</h2>
      <TableScroll label="Faits clés">
        <table>
          <tbody>
            {[
              ['Nom', 'Veilix (avec une majuscule, sans espace)'],
              ['Site', 'veilix.fr'],
              ['Catégorie', "Service d'alias email (relais)"],
              ['Statut', 'Bêta privée sur invitation à partir du 1er décembre 2026, bêta publique ouverte à tous le 5 janvier 2027, lancement officiel le 1er février 2027'],
              ['Hébergement', 'Union européenne : Hetzner (Falkenstein et Helsinki), Scaleway (Paris), serveur de messagerie Veilix (Stalwart)'],
              ['Code source', 'Open source, licence AGPL-3.0'],
              ['Engagements', 'No Account, No Logs, Open Source'],
            ].map(([k, v]) => <tr key={k}><td className="kit-key"><strong>{k}</strong></td><td>{v}</td></tr>)}
          </tbody>
        </table>
      </TableScroll>

      <h2 id="logos">Logos</h2>
      <div className="kit-grid">
        {LOGOS.map(logo => (
          <div key={logo.file} className="kit-card">
            <div className="kit-card__stage" style={{ ['--kit-bg' as string]: logo.bg }}>
              <Image src={logo.file} alt={logo.name} width={84} height={84} className="kit-card__logo" />
            </div>
            <div className="kit-card__body">
              <div className="kit-card__name">{logo.name}</div>
              <div className="kit-card__meta">{logo.usage}, {logo.format}</div>
              <a href={logo.file} download className="kit-card__link">Télécharger</a>
            </div>
          </div>
        ))}
      </div>
      <ul>
        <li>Gardez un espace libre autour du logo, au moins égal à la moitié de sa hauteur.</li>
        <li>Ne déformez pas le logo, ne changez pas ses couleurs et n&apos;y ajoutez pas d&apos;effet.</li>
        <li>N&apos;utilisez pas le logo pour laisser entendre un partenariat ou une approbation de Veilix.</li>
      </ul>

      <h2 id="couleurs">Couleurs</h2>
      <div className="kit-grid kit-grid--colors">
        {COLORS.map(color => (
          <div key={color.hex} className="kit-card">
            <div className="kit-card__swatch" style={{ ['--kit-bg' as string]: color.hex }} />
            <div className="kit-card__body kit-card__body--tight">
              <div className="kit-card__name">{color.name}</div>
              <code>{color.hex}</code>
            </div>
          </div>
        ))}
      </div>

      <h2 id="typographie">Typographie</h2>
      <p>Le site et le nom Veilix sont écrits en <strong>Instrument Sans</strong>, une police libre disponible sur Google Fonts : graisse 600 pour les titres, 400 pour le texte courant. Les adresses e-mail et les clés sont composées en <strong>IBM Plex Mono</strong>.</p>

      <h2 id="contact">Contact presse</h2>
      <p>Pour une interview, un accès à la bêta ou une information qui ne figure pas ici, écrivez à <a href="mailto:contact@veilix.fr">contact@veilix.fr</a> ou passez par la page <Link href="/contact">Contact</Link>. Pour en savoir plus sur le projet, voir <Link href="/a-propos">À propos</Link> et <Link href="/transparence">Transparence</Link>.</p>
    </ContentShell>
  )
}
