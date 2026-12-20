import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { TEMP_MAIL } from '@/lib/content/temp-mail'

export const metadata: Metadata = guideMetadata(TEMP_MAIL.en, 'en')

export default function EnglishTempMail() {
  return <Guide content={TEMP_MAIL.en} lang="en" />
}
