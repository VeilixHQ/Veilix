import type { Metadata } from 'next'
import { Transparence } from '@/components/pages/Transparence'
import { contentMetadata } from '@/lib/content/i18n'
import { TRANSPARENCE, TRANSPARENCE_PATH } from '@/lib/content/transparence'

export const metadata: Metadata = contentMetadata(TRANSPARENCE_PATH, 'en', TRANSPARENCE.en.meta)

export default function TransparencyPage() {
  return <Transparence lang="en" />
}
