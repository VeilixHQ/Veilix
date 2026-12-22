import About from '@/app/a-propos/page'
import { JsonLd } from '@/components/JsonLd'
import { aboutJsonLd, sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/a-propos', 'en')

export default function Page() {
  return (
    <>
      <JsonLd data={aboutJsonLd('en')} />
      <About />
    </>
  )
}
