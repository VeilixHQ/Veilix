import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { connection } from 'next/server'
import localFont from 'next/font/local'
import './globals.css'
import '@/components/ui/ui.css'
import { ChannelCapture } from '@/components/ChannelCapture'
import { SharedDeviceGuard } from '@/components/SharedDeviceGuard'
import { SkipLink } from '@/components/SkipLink'
import { JsonLd } from '@/components/JsonLd'

const sans = localFont({
  src: '../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2',
  weight: '400 700',
  style: 'normal',
  display: 'swap',
  preload: false,
  variable: '--font-instrument',
})

const mono = localFont({
  src: [
    { path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2', weight: '500', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--font-plex',
})

const SITE_URL = 'https://veilix.fr'
const DESCRIPTION = "Un alias email par site, votre adresse reste privée. Sans mot de passe ni archive de vos e-mails, open source, hébergé en Europe. Adresse de contact demandée en bêta."

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Veilix\u00a0: alias email anonymes et sécurisés',
    template: '%s | Veilix',
  },
  description: DESCRIPTION,
  applicationName: 'Veilix',
  keywords: ['alias email', 'adresse email alias', 'email jetable', 'protéger son adresse email', 'anti-spam', 'vie privée', 'chiffrement PGP', 'open source', 'hébergé en Europe'],
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    siteName: 'Veilix',
    locale: 'fr_FR',
    title: 'Veilix\u00a0: alias email anonymes et sécurisés',
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Veilix\u00a0: alias email anonymes et sécurisés',
    description: DESCRIPTION,
  },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
}

const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#organization`,
      name: 'Veilix',
      alternateName: ['Veilix.fr', 'VeilixHQ'],
      url: SITE_URL,
      logo: `${SITE_URL}/logo.png`,
      email: 'contact@veilix.fr',
      foundingDate: '2026',
      description: "Service d’alias email anonymes et sécurisés, open source et hébergé en Europe.",
      disambiguatingDescription: "Veilix (veilix.fr) est un service d’alias email\u00a0: il génère une adresse e-mail différente pour chaque site et relaie les messages vers l’adresse personnelle de l’utilisateur, qui reste privée.",
      slogan: 'Des alias email anonymes et sécurisés.',
      areaServed: { '@type': 'Place', name: 'Europe' },
      knowsAbout: ['Alias email', 'Protection de la vie privée', 'Lutte contre le spam', 'Chiffrement PGP'],
      sameAs: ['https://github.com/VeilixHQ/Veilix', 'https://x.com/VeilixHQ'],
    },
    {
      '@type': 'WebApplication',
      '@id': `${SITE_URL}/#application`,
      name: 'Veilix',
      url: SITE_URL,
      description: "Créez un alias email différent pour chaque site\u00a0: les messages sont relayés vers votre adresse e-mail personnelle, qui reste privée. Sans mot de passe, et sans e-mail pour se connecter (pendant la bêta, une adresse de contact chiffrée est demandée à l’inscription), adresses chiffrées, code open source sous licence AGPL-3.0, hébergé en Europe.",
      applicationCategory: 'SecurityApplication',
      operatingSystem: 'Web',
      inLanguage: 'fr-FR',
      isAccessibleForFree: false,
      license: 'https://www.gnu.org/licenses/agpl-3.0.html',
      featureList: [
        'Alias email aléatoires, un par site',
        "Réponse depuis l’alias sans révéler votre adresse",
        "Blocage d’expéditeurs par adresse ou par domaine",
        'Alertes de fuite',
        'Chiffrement PGP des e-mails relayés',
        'Clés API',
        "Connexion sans e-mail ni mot de passe",
        'Hébergement dans l’Union européenne',
      ],
      offers: [
        { '@type': 'Offer', name: 'Pro (mensuel)', price: '4.50', priceCurrency: 'EUR', url: `${SITE_URL}/pricing` },
        { '@type': 'Offer', name: 'Pro (annuel)', price: '36.00', priceCurrency: 'EUR', url: `${SITE_URL}/pricing` },
        { '@type': 'Offer', name: 'Pack de lancement (annuel)', price: '49.00', priceCurrency: 'EUR', url: `${SITE_URL}/pricing` },
      ],
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
    {
      '@type': 'SoftwareSourceCode',
      '@id': `${SITE_URL}/#source`,
      name: 'Veilix',
      codeRepository: 'https://github.com/VeilixHQ/Veilix',
      license: 'https://www.gnu.org/licenses/agpl-3.0.html',
      programmingLanguage: ['Python', 'TypeScript'],
      runtimePlatform: 'Web',
      about: { '@id': `${SITE_URL}/#application` },
      author: { '@id': `${SITE_URL}/#organization` },
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'Veilix',
      alternateName: ['Veilix.fr', 'Veilix alias email'],
      url: SITE_URL,
      inLanguage: 'fr-FR',
      publisher: { '@id': `${SITE_URL}/#organization` },
    },
  ],
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection()
  const lang = (await headers()).get('x-veilix-lang') === 'en' ? 'en' : 'fr'
  return (
    <html lang={lang} data-scroll-behavior="smooth" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <SkipLink lang={lang} />
        <JsonLd data={STRUCTURED_DATA} />
        <ChannelCapture />
        <SharedDeviceGuard />
        {children}
      </body>
    </html>
  )
}