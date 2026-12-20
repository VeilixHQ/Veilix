import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { ADRESSE_MAIL_PIRATEE } from '@/lib/content/adresse-mail-piratee'

export const metadata: Metadata = guideMetadata(ADRESSE_MAIL_PIRATEE.fr, 'fr')

export default function AdresseMailPiratee() {
  return <Guide content={ADRESSE_MAIL_PIRATEE.fr} lang="fr" />
}
