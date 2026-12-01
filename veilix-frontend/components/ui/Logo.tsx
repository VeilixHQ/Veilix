import Link from 'next/link'
import Image from 'next/image'

export function Logo({ href = '/', label = 'Veilix, accueil', size = 'md' }: { href?: string; label?: string; size?: 'sm' | 'md' }) {
  const scale = size === 'sm' ? 46 : 54
  const box = size === 'sm' ? { w: 20, h: 18, o: -13 } : { w: 23, h: 21, o: -16 }
  return (
    <Link href={href} aria-label={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 9, textDecoration: 'none', color: 'var(--ink)', flex: 'none' }}>
      <span aria-hidden style={{ width: box.w, height: box.h, position: 'relative', overflow: 'hidden', flex: 'none' }}>
        <Image src="/vlx-black.svg" alt="" width={scale} height={scale} priority style={{ position: 'absolute', left: box.o, top: box.o, width: scale, height: scale, maxWidth: 'none' }} />
      </span>
      <span style={{ fontSize: size === 'sm' ? 17 : 19, fontWeight: 650, letterSpacing: '-0.025em', lineHeight: 1 }}>Veilix</span>
    </Link>
  )
}
