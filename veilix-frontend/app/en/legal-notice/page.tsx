import LegalNotice from '@/app/mentions-legales/page'
import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/mentions-legales', 'en')

export default function Page() {
  return <LegalNotice />
}
