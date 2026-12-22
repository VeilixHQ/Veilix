import Withdrawal from '@/app/retractation/page'
import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/retractation', 'en')

export default function Page() {
  return <Withdrawal />
}
