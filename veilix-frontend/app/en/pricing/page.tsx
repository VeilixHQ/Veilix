import Pricing from '@/app/pricing/page'
import { JsonLd } from '@/components/JsonLd'
import { FAQS } from '@/lib/pricing-faq'
import { faqJsonLd, sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/pricing', 'en')

export default function Page() {
  return (
    <>
      <JsonLd data={faqJsonLd(FAQS.en, 'en')} />
      <Pricing />
    </>
  )
}
