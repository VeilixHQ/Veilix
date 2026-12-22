import Privacy from '@/app/confidentialite/page'
import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/confidentialite', 'en')

export default function Page() {
  return <Privacy />
}
