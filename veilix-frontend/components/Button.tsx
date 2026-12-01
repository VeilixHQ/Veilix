import { ReactNode, ButtonHTMLAttributes, CSSProperties } from 'react'
import Link from 'next/link'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  children: ReactNode
}

const styles: Record<Variant, object> = {
  primary: {
    background: '#7c3aed',
    color: '#fff', border: 'none',
  },
  secondary: {
    background: 'transparent',
    color: 'var(--c-94a3b8)',
    border: '1px solid rgba(var(--ink),0.08)',
  },
  danger: {
    background: 'transparent',
    color: 'var(--c-f87171)',
    border: '1px solid rgba(239,68,68,0.2)',
  },
  ghost: {
    background: 'transparent',
    color: 'var(--c-94a3b8)',
    border: 'none',
  },
}

const sizes: Record<Size, object> = {
  sm: { padding: '6px 12px', fontSize: 12, borderRadius: 7, minHeight: 32 },
  md: { padding: '8px 16px', fontSize: 13, borderRadius: 8, minHeight: 38 },
  lg: { padding: '11px 22px', fontSize: 14, borderRadius: 9, minHeight: 44 },
}

export function Button({ variant = 'primary', size = 'md', loading, disabled, children, style, ...props }: ButtonProps) {
  return (
    <button
      disabled={loading || disabled}
      aria-busy={loading || undefined}
      style={{
        fontWeight: 600, cursor: loading || disabled ? 'not-allowed' : 'pointer',
        opacity: loading || disabled ? 0.6 : 1,
        transition: 'all 0.15s', fontFamily: 'Inter, sans-serif',
        ...styles[variant], ...sizes[size], ...style,
      }}
      {...props}
    >
      {loading ? 'Chargement...' : children}
    </button>
  )
}

export function ButtonLink({ href, variant = 'primary', size = 'md', children, style }: { href: string; variant?: Variant; size?: Size; children: ReactNode; style?: CSSProperties }) {
  return (
    <Link
      href={href}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
        fontWeight: 600, textDecoration: 'none', fontFamily: 'Inter, sans-serif', transition: 'all 0.15s',
        ...styles[variant], ...sizes[size], ...style,
      }}
    >
      {children}
    </Link>
  )
}
