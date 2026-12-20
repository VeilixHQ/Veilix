/*
 * From Uiverse.io by AKAspidey01 - https://uiverse.io/AKAspidey01/orange-donkey-78
 * MIT License, Copyright (c) AKAspidey01 (Sai Ganesh)
 */
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import './back-button.css'

type BackProps = { label?: string; size?: 'sm' | 'md'; block?: boolean; className?: string; disabled?: boolean }

export function BackButton({ label = 'Retour', size = 'md', block, className, href, onClick, disabled, ...rest }: BackProps & { href?: string; onClick?: () => void; 'aria-label'?: string }) {
  const cls = ['vx-back', size === 'sm' && 'vx-back--sm', block && 'vx-back--block', className].filter(Boolean).join(' ')
  const inner = (
    <>
      <span className="vx-back__fill" aria-hidden><ArrowLeft /></span>
      <span className="vx-back__label">{label}</span>
    </>
  )
  if (href) return <Link href={href} className={cls} {...rest}>{inner}</Link>
  return <button type="button" className={cls} onClick={onClick} disabled={disabled} {...rest}>{inner}</button>
}
