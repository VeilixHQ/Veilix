import type { Metadata } from 'next'
import { FAQS } from '@/lib/pricing-faq'
import { JsonLd } from '@/components/JsonLd'

export const metadata: Metadata = {
  title: "Tarifs\u00a0: alias email dès 3 € par mois, essai 14 jours",
  description: "Tarifs de Veilix\u00a0: offre Pro dès 3 € par mois (36 € par an), Pack de lancement à 49 € par an, alias illimités. Essai gratuit de 14 jours avec Pro.",
  alternates: { canonical: '/pricing' },
  openGraph: { title: "Tarifs Veilix\u00a0: alias email dès 3 € par mois, essai 14 jours", description: "Tarifs de Veilix\u00a0: offre Pro dès 3 € par mois (36 € par an), Pack de lancement à 49 € par an, alias illimités. Essai gratuit de 14 jours avec Pro.", siteName: 'Veilix', type: 'website', locale: 'fr_FR', images: [{ url: '/opengraph-image.png', width: 1200, height: 630 }], url: '/pricing' },
}

const FAQ_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQS.fr.map(item => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={FAQ_JSON_LD} />
      {children}
    </>
  )
}
