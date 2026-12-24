import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { ALTERNATIVE_SIMPLELOGIN } from '@/lib/content/alternative-simplelogin'

export const metadata: Metadata = guideMetadata(ALTERNATIVE_SIMPLELOGIN.en, 'en')

export default function SimpleLoginAlternative() {
  return <Guide content={ALTERNATIVE_SIMPLELOGIN.en} lang="en" />
}
