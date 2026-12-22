import type { Metadata } from 'next'

const DESCRIPTION = 'Exercez en ligne votre droit de rétractation sur un abonnement Veilix\u00a0: résiliation immédiate, remboursement intégral et accusé de réception par e-mail.'

export const metadata: Metadata = {
  title: 'Rétractation',
  description: DESCRIPTION,
  alternates: { canonical: '/retractation' },
  openGraph: { title: 'Rétractation | Veilix', description: DESCRIPTION, siteName: 'Veilix', type: 'website', locale: 'fr_FR', images: [{ url: '/opengraph-image.png', width: 1200, height: 630 }], url: '/retractation' },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
