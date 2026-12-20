import type { Metadata } from 'next'
import { Guide, guideMetadata } from '@/components/pages/Guide'
import { PasswordCheck } from '@/components/tools/PasswordCheck'
import { MOT_DE_PASSE_COMPROMIS } from '@/lib/content/mot-de-passe-compromis'

export const metadata: Metadata = guideMetadata(MOT_DE_PASSE_COMPROMIS.fr, 'fr')

export default function MotDePasseCompromis() {
  return <Guide content={MOT_DE_PASSE_COMPROMIS.fr} lang="fr" tool={<PasswordCheck lang="fr" />} />
}
