import { sitePageMetadata } from '@/lib/content/site-pages'

export const metadata = sitePageMetadata('/beta', 'fr')

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
