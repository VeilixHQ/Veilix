import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import { connection } from 'next/server'
import localFont from 'next/font/local'
import './globals.css'
import '@/components/ui/ui.css'
import { ChannelCapture } from '@/components/ChannelCapture'
import { SharedDeviceGuard } from '@/components/SharedDeviceGuard'
import { SkipLink } from '@/components/SkipLink'
import { JsonLd } from '@/components/JsonLd'
import { SignupOpenProvider } from '@/components/SignupOpenProvider'
import { localizedHref } from '@/lib/i18n-routes'
import { readSignupOpen } from '@/lib/signup-server'
import type { Lang } from '@/lib/translations'

const sans = localFont({
  src: '../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2',
  weight: '400 700',
  style: 'normal',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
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
const DESCRIPTION = "Un alias email par site, votre adresse reste privée. Sans mot de passe, Open Source, hébergé en Europe. Adresse de contact facultative dès la bêta publique."

export const viewport: Viewport = {
  colorScheme: 'only light',
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Veilix\u00a0: alias email, une adresse différente par site',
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
    title: 'Veilix\u00a0: alias email, une adresse différente par site',
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Veilix\u00a0: alias email, une adresse différente par site',
    description: DESCRIPTION,
  },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
}

const STRUCTURED_COPY: Record<Lang, {
  inLanguage: string
  organization: string
  disambiguating: string
  slogan: string
  knowsAbout: string[]
  application: string
  features: string[]
  offers: [string, string, string]
  websiteName: string
}> = {
  fr: {
    inLanguage: 'fr-FR',
    organization: "Service d’alias email\u00a0: une adresse différente pour chaque site, Open Source et hébergé en Europe.",
    disambiguating: "Veilix (veilix.fr) est un service d’alias email\u00a0: il génère une adresse e-mail différente pour chaque site et relaie les messages vers l’adresse personnelle de l’utilisateur, qui reste privée.",
    slogan: 'Une adresse e-mail différente pour chaque site.',
    knowsAbout: ['Alias email', 'Protection de la vie privée', 'Lutte contre le spam', 'Chiffrement PGP'],
    application: "Créez un alias email différent pour chaque site\u00a0: les messages sont relayés vers votre adresse e-mail personnelle, qui reste privée. Sans mot de passe, et sans e-mail pour se connecter (l’adresse de contact, chiffrée, est facultative dès la bêta publique), adresses chiffrées, code open source sous licence AGPL-3.0, hébergé en Europe.",
    features: [
      'Alias email aléatoires, un par site',
      "Réponse depuis l’alias sans révéler votre adresse",
      "Blocage d’expéditeurs par adresse ou par domaine",
      'Signalement des expéditeurs inhabituels',
      'Chiffrement PGP des e-mails relayés',
      'Clés API',
      'Domaines personnalisés et adresse attrape-tout',
      "Connexion sans e-mail ni mot de passe",
      'Hébergement dans l’Union européenne',
    ],
    offers: ['Pro (mensuel)', 'Pro (annuel)', 'Pack de lancement (annuel)'],
    websiteName: 'Veilix alias email',
  },
  en: {
    inLanguage: 'en',
    organization: 'Email alias service: a different address for each website, Open Source and hosted in Europe.',
    disambiguating: 'Veilix (veilix.fr) is an email alias service: it creates a different email address for each website and forwards messages to the user’s personal address, which stays private.',
    slogan: 'A different email address for every website.',
    knowsAbout: ['Email aliases', 'Privacy protection', 'Spam prevention', 'PGP encryption'],
    application: 'Create a different email alias for each website: messages are forwarded to your personal email address, which stays private. No password and no login email (the contact address, encrypted, is optional from the public beta), encrypted addresses, open source code under the AGPL-3.0 licence, hosted in Europe.',
    features: [
      'Random email aliases, one per website',
      'Reply from the alias without revealing your address',
      'Block senders by address or by domain',
      'Unusual sender flags',
      'PGP encryption of forwarded emails',
      'API keys',
      'Custom domains and catch-all',
      'Sign in with no email and no password',
      'Hosted in the European Union',
    ],
    offers: ['Pro (monthly)', 'Pro (annual)', 'Launch pack (annual)'],
    websiteName: 'Veilix email alias',
  },
}

const TARIFS: { price: string; billingDuration: string; unitCode: string }[] = [
  { price: '4.50', billingDuration: 'P1M', unitCode: 'MON' },
  { price: '36.00', billingDuration: 'P1Y', unitCode: 'ANN' },
  { price: '49.00', billingDuration: 'P1Y', unitCode: 'ANN' },
]

function structuredData(lang: Lang) {
  const copy = STRUCTURED_COPY[lang]
  const pricing = `${SITE_URL}${localizedHref('/pricing', lang)}`
  return {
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
        description: copy.organization,
        disambiguatingDescription: copy.disambiguating,
        slogan: copy.slogan,
        areaServed: { '@type': 'Place', name: 'Europe' },
        knowsAbout: copy.knowsAbout,
        sameAs: ['https://github.com/VeilixHQ/Veilix', 'https://x.com/VeilixHQ'],
      },
      {
        '@type': 'WebApplication',
        '@id': `${SITE_URL}/#application`,
        name: 'Veilix',
        url: SITE_URL,
        description: copy.application,
        applicationCategory: 'SecurityApplication',
        operatingSystem: 'Web',
        inLanguage: copy.inLanguage,
        isAccessibleForFree: false,
        license: 'https://www.gnu.org/licenses/agpl-3.0.html',
        featureList: copy.features,
        offers: TARIFS.map((tarif, index) => ({
          '@type': 'Offer',
          name: copy.offers[index],
          price: tarif.price,
          priceCurrency: 'EUR',
          priceSpecification: { '@type': 'UnitPriceSpecification', priceCurrency: 'EUR', ...tarif },
          url: pricing,
        })),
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
        alternateName: ['Veilix.fr', copy.websiteName],
        url: SITE_URL,
        inLanguage: copy.inLanguage,
        publisher: { '@id': `${SITE_URL}/#organization` },
      },
    ],
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection()
  const signupOpen = await readSignupOpen()
  const lang: Lang = (await headers()).get('x-veilix-lang') === 'en' ? 'en' : 'fr'
  return (
    <html lang={lang} data-scroll-behavior="smooth" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <SkipLink lang={lang} />
        <JsonLd data={structuredData(lang)} />
        <ChannelCapture />
        <SharedDeviceGuard />
        <SignupOpenProvider open={signupOpen}>{children}</SignupOpenProvider>
      </body>
    </html>
  )
}