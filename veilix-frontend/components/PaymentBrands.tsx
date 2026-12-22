import Image from 'next/image'
import type { PaymentBrand } from '@/lib/content/moyens-paiement'
import { brandSrc } from '@/lib/content/moyens-paiement'
import './payment-brands.css'

export function PaymentBrandList({ brands, labelled = false, label }: { brands: PaymentBrand[]; labelled?: boolean; label?: string }) {
  return (
    <ul className={labelled ? 'pay-brands pay-brands--labelled' : 'pay-brands'} aria-label={label}>
      {brands.map(brand => (
        <li key={brand.id} className="pay-brands__item">
          <Image src={brandSrc(brand.id)} alt={labelled ? '' : brand.name} width={52} height={33} className="pay-brands__logo" unoptimized />
          {labelled && <span>{brand.name}</span>}
        </li>
      ))}
    </ul>
  )
}
