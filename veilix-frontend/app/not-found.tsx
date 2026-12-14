import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Page introuvable',
  robots: { index: false, follow: true },
  alternates: { canonical: null },
}

export default function NotFound() {
  return (
    <main id="contenu" className="lost">
      <p className="lost__code" aria-hidden="true">404</p>
      <h1 className="ui-h2">Page introuvable</h1>
      <p className="lost__text">Cette page n’existe pas ou a été déplacée. L’adresse est peut-être incomplète.</p>
      <div className="lost__actions">
        <Link href="/" className="ui-btn ui-btn--primary">Retour à l’accueil</Link>
        <Link href="/faq" className="ui-btn ui-btn--secondary">Questions fréquentes</Link>
      </div>
    </main>
  )
}