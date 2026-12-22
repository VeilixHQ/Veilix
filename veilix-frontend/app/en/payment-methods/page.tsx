import type { Metadata } from 'next'
import { MoyensPaiement } from '@/components/pages/MoyensPaiement'
import { contentMetadata } from '@/lib/content/i18n'
import { MOYENS_PAIEMENT, PAIEMENT_PATH } from '@/lib/content/moyens-paiement'

export const metadata: Metadata = contentMetadata(PAIEMENT_PATH, 'en', MOYENS_PAIEMENT.en.meta)

export default function PaymentMethodsPage() {
  return <MoyensPaiement lang="en" />
}
