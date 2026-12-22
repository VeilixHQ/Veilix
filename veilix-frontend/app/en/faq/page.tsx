import Faq from '@/app/faq/page'
import { JsonLd } from '@/components/JsonLd'
import { PT } from '@/lib/translations-pages'
import { faqJsonLd, sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/faq', 'en')

export default function Page() {
  return (
    <>
      <JsonLd data={faqJsonLd(PT.en.faq.categories.flatMap(category => category.items.map(({ q, a }) => ({ q, a }))), 'en')} />
      <Faq />
    </>
  )
}
