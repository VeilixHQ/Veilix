import Beta from '@/app/beta/page'
import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/beta', 'en')

export default function Page() {
  return <Beta />
}
