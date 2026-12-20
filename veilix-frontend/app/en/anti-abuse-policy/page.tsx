import type { Metadata } from 'next'
import { PolitiqueAntiAbus } from '@/components/pages/PolitiqueAntiAbus'
import { contentMetadata } from '@/lib/content/i18n'
import { ABUSE_PATH, ANTI_ABUSE } from '@/lib/content/politique-anti-abus'

export const metadata: Metadata = contentMetadata(ABUSE_PATH, 'en', ANTI_ABUSE.en.meta)

export default function AntiAbusePolicyPage() {
  return <PolitiqueAntiAbus lang="en" />
}
