import { FAQS } from '@/lib/pricing-faq'
import { faqJsonLd, sitePageMetadata } from '@/lib/content/site-pages'
import { JsonLd } from '@/components/JsonLd'

export const metadata = sitePageMetadata('/pricing', 'fr')

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={faqJsonLd(FAQS.fr, 'fr')} />
      {children}
    </>
  )
}
