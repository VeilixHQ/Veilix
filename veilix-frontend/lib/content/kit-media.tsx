import Link from 'next/link'
import { localizedHref } from '@/lib/i18n-routes'

const en = (href: string) => localizedHref(href, 'en')

export const KIT_PATH = '/kit-media'
export const KIT_UPDATED = '2026-12-13'

const LOGO_FILES = [
  { file: '/vlx-white.svg', format: 'SVG', bg: '#060608' },
  { file: '/vlx-black.svg', format: 'SVG', bg: '#ffffff' },
  { file: '/logo.png', format: 'PNG 512 × 512', bg: '#f1f5f9' },
  { file: '/vlx-mark.svg', format: 'SVG', bg: '#edf2fb' },
  { file: '/vlx-mark-white.png', format: 'PNG 845 × 759', bg: '#0b1630' },
]

const COLOR_HEXES = ['#0B1630', '#EDF2FB', '#CCDBFD', '#ABC4FF', '#FFFFFF']

const withLogos = (texts: [string, string][]) => LOGO_FILES.map((logo, i) => ({ name: texts[i][0], usage: texts[i][1], ...logo }))
const withColors = (names: string[]) => COLOR_HEXES.map((hex, i) => ({ name: names[i], hex }))

const fr = {
  meta: { title: 'Kit média\u00a0: logos, couleurs et faits clés | Veilix', description: 'Logos, couleurs, typographie, présentation et faits clés de Veilix, le service français d’alias email, Open Source et hébergé en Europe.' },
  articleTitle: 'Kit média de Veilix',
  breadcrumb: 'Kit média',
  h1: 'Kit média',
  lead: <>Tout ce qu’il faut pour parler de Veilix&nbsp;: présentation, faits clés, logos et couleurs. Vous pouvez les utiliser librement dans un article, un comparatif ou une vidéo consacrés au service.</>,
  overview: {
    title: 'Veilix en quelques mots',
    text: 'Veilix est un service français d’alias e-mail, Open Source et hébergé en Europe. Chaque site reçoit une adresse différente, qui relaie les messages vers votre boîte personnelle sans jamais la dévoiler. Sans compte, sans mot de passe, et sans archive de vos e-mails.',
  },
  facts: {
    title: 'Faits clés',
    label: 'Faits clés',
    rows: [
      ['Nom', 'Veilix (avec une majuscule, sans espace)'],
      ['Site', 'veilix.fr'],
      ['Catégorie', 'Service d’alias e-mail (relais)'],
      ['Statut', 'Bêta privée sur invitation à partir du 1er décembre 2026, bêta publique ouverte à tous le 5 janvier 2027, lancement officiel le 1er février 2027'],
      ['Hébergement', 'Union européenne\u00a0: Hetzner (Falkenstein et Helsinki), Scaleway (Paris), serveur de messagerie Veilix (Stalwart)'],
      ['Tarifs', 'Pro\u00a0: 4,50\u00a0€ par mois ou 36\u00a0€ par an, 14\u00a0jours d’essai. Pack de lancement\u00a0: 49\u00a0€ par an, limité à 100 exemplaires'],
      ['Code source', 'Open source, licence AGPL-3.0'],
      ['Engagements', 'No Account, No Logs, Open Source'],
    ],
  },
  logos: {
    title: 'Logos',
    download: 'Télécharger',
    items: withLogos([
      ['Logo blanc', 'Sur fond sombre'],
      ['Logo noir', 'Sur fond clair'],
      ["Icône d’application", 'Avatars et icônes'],
      ['Symbole', 'Fond transparent'],
      ['Symbole blanc', 'Fond transparent'],
    ]),
    rules: (
      <ul>
        <li>Gardez un espace libre autour du logo, au moins égal à la moitié de sa hauteur.</li>
        <li>Ne déformez pas le logo, ne changez pas ses couleurs et n’y ajoutez pas d’effet.</li>
        <li>N’utilisez pas le logo pour laisser entendre un partenariat ou une approbation de Veilix.</li>
      </ul>
    ),
  },
  colors: {
    title: 'Couleurs',
    items: withColors(['Encre Veilix', 'Voile 1', 'Voile 4', 'Voile 7', 'Blanc']),
  },
  typography: {
    title: 'Typographie',
    body: <p>Le site et le nom Veilix sont écrits en <strong>Instrument Sans</strong>, une police libre disponible sur Google Fonts&nbsp;: graisse 600 pour les titres, 400 pour le texte courant. Les adresses e-mail et les clés sont composées en <strong>IBM Plex Mono</strong>.</p>,
  },
  contact: {
    title: 'Contact presse',
    body: <p>Pour une interview, un accès à la bêta ou une information qui ne figure pas ici, écrivez à <a href="mailto:contact@veilix.fr">contact@veilix.fr</a> ou passez par la page <Link href="/contact">Contact</Link>. Pour en savoir plus sur le projet, voir <Link href="/a-propos">À propos</Link> et <Link href="/transparence">Transparence</Link>.</p>,
  },
}

const enContent: typeof fr = {
  meta: { title: 'Media kit: logos, colours and key facts | Veilix', description: 'Logos, colours, typography, overview and key facts about Veilix, the French email alias service, Open Source and hosted in Europe.' },
  articleTitle: 'Veilix media kit',
  breadcrumb: 'Media kit',
  h1: 'Media kit',
  lead: <>Everything you need to talk about Veilix: overview, key facts, logos and colours. You are free to use them in an article, a comparison or a video about the service.</>,
  overview: {
    title: 'Veilix in a few words',
    text: 'Veilix is a French email alias service, Open Source and hosted in Europe. Each website gets a different address, which relays messages to your personal inbox without ever revealing it. No account, no password, and no archive of your emails.',
  },
  facts: {
    title: 'Key facts',
    label: 'Key facts',
    rows: [
      ['Name', 'Veilix (with a capital letter, no space)'],
      ['Website', 'veilix.fr'],
      ['Category', 'Email alias service (relay)'],
      ['Status', 'Private beta by invitation from 1 December 2026, public beta open to everyone on 5 January 2027, official launch on 1 February 2027'],
      ['Hosting', 'European Union: Hetzner (Falkenstein and Helsinki), Scaleway (Paris), Veilix mail server (Stalwart)'],
      ['Pricing', 'Pro: €4.50 a month or €36 a year, 14-day trial. Launch pack: €49 a year, limited to 100 copies'],
      ['Source code', 'Open source, AGPL-3.0 licence'],
      ['Commitments', 'No Account, No Logs, Open Source'],
    ],
  },
  logos: {
    title: 'Logos',
    download: 'Download',
    items: withLogos([
      ['White logo', 'On a dark background'],
      ['Black logo', 'On a light background'],
      ['App icon', 'Avatars and icons'],
      ['Symbol', 'Transparent background'],
      ['White symbol', 'Transparent background'],
    ]),
    rules: (
      <ul>
        <li>Keep a clear space around the logo at least equal to half its height.</li>
        <li>Do not distort the logo, change its colours or add effects to it.</li>
        <li>Do not use the logo to suggest a partnership with Veilix or its endorsement.</li>
      </ul>
    ),
  },
  colors: {
    title: 'Colours',
    items: withColors(['Veilix ink', 'Veil 1', 'Veil 4', 'Veil 7', 'White']),
  },
  typography: {
    title: 'Typography',
    body: <p>The website and the Veilix name are set in <strong>Instrument Sans</strong>, a free typeface available on Google Fonts: weight 600 for headings, 400 for body text. Email addresses and keys are set in <strong>IBM Plex Mono</strong>.</p>,
  },
  contact: {
    title: 'Press contact',
    body: <p>For an interview, access to the beta or information you cannot find here, write to <a href="mailto:contact@veilix.fr">contact@veilix.fr</a> or use the <Link href={en('/contact')}>Contact</Link> page. To find out more about the project, see <Link href={en('/a-propos')}>About</Link> and <Link href={en('/transparence')}>Transparency</Link>.</p>,
  },
}

export const KIT_MEDIA = { fr, en: enContent }
