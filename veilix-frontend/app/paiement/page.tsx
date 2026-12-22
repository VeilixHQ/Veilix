import { headers } from 'next/headers'
import { preload } from 'react-dom'
import { PagePaiement } from '@/components/paiement/PagePaiement'
import { SCRIPT_STRIPE } from '@/components/paiement/script'

export default async function Paiement() {
  const nonce = (await headers()).get('x-nonce') ?? undefined
  preload(SCRIPT_STRIPE, { as: 'script', nonce })
  return <PagePaiement />
}
