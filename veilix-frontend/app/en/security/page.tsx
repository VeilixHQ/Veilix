import Security from '@/app/securite/page'
import { sitePageMetadata } from '@/lib/site-pages'

export const metadata = sitePageMetadata('/securite', 'en')

export default function Page() {
  return <Security />
}
