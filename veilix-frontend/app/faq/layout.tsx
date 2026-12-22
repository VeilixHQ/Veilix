import { PT } from '@/lib/translations-pages'
import { faqJsonLd, sitePageMetadata } from '@/lib/content/site-pages'
import { JsonLd } from '@/components/JsonLd'

export const metadata = sitePageMetadata('/faq', 'fr')

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={faqJsonLd(PT.fr.faq.categories.flatMap(category => category.items.map(({ q, a }) => ({ q, a }))), 'fr')} />
      {children}
    </>
  )
}
