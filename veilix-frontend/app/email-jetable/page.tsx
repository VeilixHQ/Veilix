import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { EMAIL_JETABLE } from '@/lib/content/email-jetable'

export const metadata: Metadata = guideMetadata(EMAIL_JETABLE.fr, 'fr')

export default function EmailJetable() {
  return <Guide content={EMAIL_JETABLE.fr} lang="fr" />
}
