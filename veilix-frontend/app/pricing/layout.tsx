import type { Metadata } from 'next'
import { FAQS } from '@/lib/pricing-faq'

export const metadata: Metadata = {
  title: "Tarifs : alias email dès 5,99 € par mois, essai 14 jours",
  description: "Tarifs de Veilix : offre Pro à 5,99 € par mois, Pack de lancement à 82,80 € par an ou alias à l'unité avec les crédits. Essai gratuit de 14 jours.",
  alternates: { canonical: '/pricing' },
  openGraph: { title: "Tarifs Veilix : alias email dès 5,99 € par mois, essai 14 jours", description: "Tarifs de Veilix : offre Pro à 5,99 € par mois, Pack de lancement à 82,80 € par an ou alias à l'unité avec les crédits. Essai gratuit de 14 jours.", siteName: 'Veilix', type: 'website', locale: 'fr_FR', images: [{ url: '/opengraph-image.png', width: 1200, height: 630 }], url: '/pricing' },
}

const FAQ_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQS.fr.map(item => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_JSON_LD) }} />
      {children}
    </>
  )
}
