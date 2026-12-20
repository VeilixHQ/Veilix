import type { Metadata } from 'next'
import { FaitsVerifies } from '@/components/pages/FaitsVerifies'
import { contentMetadata } from '@/lib/content/i18n'
import { FAITS_PATH, FAITS_VERIFIES } from '@/lib/content/faits-verifies'

export const metadata: Metadata = contentMetadata(FAITS_PATH, 'en', FAITS_VERIFIES.en.meta)

export default function VerifiedFactsPage() {
  return <FaitsVerifies lang="en" />
}
