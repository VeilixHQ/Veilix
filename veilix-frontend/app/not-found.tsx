import type { Metadata } from 'next'
import { NotFoundView } from '@/components/content/NotFoundView'

export const metadata: Metadata = {
  title: 'Page introuvable',
  robots: { index: false, follow: true },
  alternates: { canonical: null },
}

export default function NotFound() {
  return <NotFoundView />
}
