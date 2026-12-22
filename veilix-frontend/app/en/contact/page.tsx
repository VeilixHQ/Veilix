import Contact from '@/app/contact/page'
import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/contact', 'en')

export default function Page() {
  return <Contact />
}
