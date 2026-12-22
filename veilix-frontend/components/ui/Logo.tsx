import Link from 'next/link'

export function LogoMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size * (75 / 84)} viewBox="8 12.5 84 75" aria-hidden focusable="false">
      <g fill="currentColor">
        <polygon points="91.00,14.06 68.80,15.23 44.84,62.37 44.45,46.40 9.00,33.35 9.39,39.97 10.75,47.76 12.90,54.19 16.60,61.39 22.05,68.80 29.06,76.00 38.61,83.60 43.28,86.71 44.25,86.71 64.12,68.99" />
        <polygon points="44.84,42.70 44.64,20.88 39.58,13.09 23.80,14.45 16.40,16.40 9.00,19.71 9.19,30.81" />
      </g>
    </svg>
  )
}

const HOME_LABEL = { fr: 'Veilix, accueil', en: 'Veilix, home' }

export function Logo({ href = '/', label, size = 'md', lang = 'fr', prefetch }: { href?: string; label?: string; size?: 'sm' | 'md'; lang?: 'fr' | 'en'; prefetch?: boolean }) {
  return (
    <Link href={href} prefetch={prefetch} aria-label={label ?? HOME_LABEL[lang]} className="ui-logo" data-size={size}>
      <LogoMark size={size === 'sm' ? 20 : 23} />
      <span>Veilix</span>
    </Link>
  )
}
