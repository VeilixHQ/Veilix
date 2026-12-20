import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { EMAIL_JETABLE } from '@/lib/content/email-jetable'

export const metadata: Metadata = guideMetadata(EMAIL_JETABLE.en, 'en')

export default function DisposableEmail() {
  return <Guide content={EMAIL_JETABLE.en} lang="en" />
}
