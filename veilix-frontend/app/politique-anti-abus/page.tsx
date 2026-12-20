import type { Metadata } from 'next'
import { PolitiqueAntiAbus } from '@/components/pages/PolitiqueAntiAbus'
import { contentMetadata } from '@/lib/content/i18n'
import { ABUSE_PATH, ANTI_ABUSE } from '@/lib/content/politique-anti-abus'

export const metadata: Metadata = contentMetadata(ABUSE_PATH, 'fr', ANTI_ABUSE.fr.meta)

export default function PolitiqueAntiAbusPage() {
  return <PolitiqueAntiAbus lang="fr" />
}
