import type { Metadata } from 'next'
import { FeuilleDeRoute } from '@/components/pages/FeuilleDeRoute'
import { contentMetadata } from '@/lib/content/i18n'
import { ROADMAP, ROADMAP_PATH } from '@/lib/content/feuille-de-route'

export const metadata: Metadata = contentMetadata(ROADMAP_PATH, 'fr', ROADMAP.fr.meta)

export default function FeuilleDeRoutePage() {
  return <FeuilleDeRoute lang="fr" />
}
