import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = { ...sitePageMetadata('/pas-encore-decide', 'fr'), robots: { index: false, follow: true } }

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
