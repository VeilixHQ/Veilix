import { aboutJsonLd, sitePageMetadata } from '@/lib/content/site-pages'
import { JsonLd } from '@/components/JsonLd'

export const metadata = sitePageMetadata('/a-propos', 'fr')

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={aboutJsonLd('fr')} />
      {children}
    </>
  )
}
