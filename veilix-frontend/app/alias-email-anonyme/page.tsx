import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { ALIAS_EMAIL_ANONYME } from '@/lib/content/alias-email-anonyme'

export const metadata: Metadata = guideMetadata(ALIAS_EMAIL_ANONYME.fr, 'fr')

export default function AliasEmailAnonyme() {
  return <Guide content={ALIAS_EMAIL_ANONYME.fr} lang="fr" />
}
