import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { TEMP_MAIL } from '@/lib/content/temp-mail'

export const metadata: Metadata = guideMetadata(TEMP_MAIL.fr, 'fr')

export default function TempMail() {
  return <Guide content={TEMP_MAIL.fr} lang="fr" />
}
