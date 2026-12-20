import type { Metadata } from 'next'
import { Home } from '@/components/pages/Home'

const TITLE = 'Veilix: anonymous and secure email aliases'
const DESCRIPTION = 'One email alias per website, so your address stays private. No password and no archive of your emails, Open Source, hosted in Europe. A contact address is requested during the beta.'

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: '/en', languages: { 'fr-FR': '/', en: '/en', 'x-default': '/' } },
  openGraph: { type: 'website', url: '/en', siteName: 'Veilix', locale: 'en_GB', title: TITLE, description: DESCRIPTION, images: [{ url: '/opengraph-image.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/twitter-image.png'] },
}

export default function Page() {
  return <Home />
}
