import type { Metadata } from 'next'
import { Comparatif } from '@/components/pages/Comparatif'
import { contentMetadata } from '@/lib/content/i18n'
import { COMPARATIF, COMPARATIF_PATH } from '@/lib/content/comparatif'

export const metadata: Metadata = contentMetadata(COMPARATIF_PATH, 'fr', COMPARATIF.fr.meta)

export default function ComparatifPage() {
  return <Comparatif lang="fr" />
}
