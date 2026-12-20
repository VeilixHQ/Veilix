import type { Metadata } from 'next'
import { FaitsVerifies } from '@/components/pages/FaitsVerifies'
import { contentMetadata } from '@/lib/content/i18n'
import { FAITS_PATH, FAITS_VERIFIES } from '@/lib/content/faits-verifies'

export const metadata: Metadata = contentMetadata(FAITS_PATH, 'fr', FAITS_VERIFIES.fr.meta)

export default function FaitsVerifiesPage() {
  return <FaitsVerifies lang="fr" />
}
