import type { Metadata } from 'next'
import { Transparence } from '@/components/pages/Transparence'
import { contentMetadata } from '@/lib/content/i18n'
import { TRANSPARENCE, TRANSPARENCE_PATH } from '@/lib/content/transparence'

export const metadata: Metadata = contentMetadata(TRANSPARENCE_PATH, 'fr', TRANSPARENCE.fr.meta)

export default function TransparencePage() {
  return <Transparence lang="fr" />
}
