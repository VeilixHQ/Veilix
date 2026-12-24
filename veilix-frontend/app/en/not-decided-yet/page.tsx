import Undecided from '@/app/pas-encore-decide/page'
import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = { ...sitePageMetadata('/pas-encore-decide', 'en'), robots: { index: false, follow: true } }

export default function Page() {
  return <Undecided />
}
