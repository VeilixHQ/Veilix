import Cancellation from '@/app/resiliation/page'
import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/resiliation', 'en')

export default function Page() {
  return <Cancellation />
}
