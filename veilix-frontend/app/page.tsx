import type { Metadata } from 'next'
import { Home } from '@/components/pages/Home'

export const metadata: Metadata = {
  alternates: { canonical: '/', languages: { 'fr-FR': '/', en: '/en', 'x-default': '/' } },
}

export default function Page() {
  return <Home />
}
