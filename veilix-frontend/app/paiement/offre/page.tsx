import type { Metadata } from 'next'
import { ChangementOffre } from '@/components/paiement/ChangementOffre'

export const metadata: Metadata = { title: 'Changer d’offre' }

export default function Offre() {
  return <ChangementOffre />
}
