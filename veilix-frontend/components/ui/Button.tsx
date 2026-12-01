'use client'
import Link from 'next/link'
import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react'
import { Check, CircleAlert } from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid'
export type ButtonSize = 'sm' | 'md' | 'lg'
export type ButtonMotion = 'forward' | 'send' | 'download' | 'create' | 'none'
export type ActionState = 'idle' | 'pending' | 'success' | 'error'

type Common = {
  variant?: ButtonVariant
  size?: ButtonSize
  block?: boolean
  iconOnly?: boolean
  icon?: ReactNode
  iconEnd?: ReactNode
  motion?: ButtonMotion
  progress?: boolean
}

export function buttonClass({ variant = 'primary', size = 'md', block, iconOnly }: Common, extra?: string) {
  return ['ui-btn', `ui-btn--${variant}`, size !== 'md' && `ui-btn--${size}`, block && 'ui-btn--block', iconOnly && 'ui-btn--icon', extra].filter(Boolean).join(' ')
}

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>, Common {
  children?: ReactNode
  state?: ActionState
  loading?: boolean
  pendingLabel?: ReactNode
  successLabel?: ReactNode
  errorLabel?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, block, iconOnly, icon, iconEnd, motion = 'none', progress, state, loading, pendingLabel, successLabel, errorLabel, children, className, disabled, type = 'button', ...rest },
  ref,
) {
  const current: ActionState = loading ? 'pending' : state ?? 'idle'
  const pending = current === 'pending'
  let label: ReactNode = children
  let lead: ReactNode = icon
  if (current === 'pending') {
    label = pendingLabel ?? children
    lead = motion === 'send' || motion === 'download' ? icon : <span className="ui-spinner" aria-hidden />
  } else if (current === 'success') {
    label = successLabel ?? children
    lead = <Check aria-hidden />
  } else if (current === 'error') {
    label = errorLabel ?? children
    lead = <CircleAlert aria-hidden />
  }
  const showEnd = current === 'idle' || (current === 'pending' && motion === 'send')
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass({ variant, size, block, iconOnly }, className)}
      data-state={current}
      data-motion={motion}
      aria-busy={pending || undefined}
      disabled={disabled || pending}
      {...rest}
    >
      {lead && <span className="ui-btn__icon" aria-hidden>{lead}</span>}
      {label !== undefined && label !== null && <span className="ui-btn__label">{label}</span>}
      {iconEnd && showEnd && <span className="ui-btn__icon ui-btn__icon--end" aria-hidden>{iconEnd}</span>}
      {progress && <span className="ui-btn__bar" aria-hidden />}
    </button>
  )
})

export interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement>, Common {
  href: string
  children: ReactNode
  external?: boolean
}

export function ButtonLink({ variant, size, block, iconOnly, icon, iconEnd, motion = 'forward', href, external, children, className, ...rest }: ButtonLinkProps) {
  const cls = buttonClass({ variant, size, block, iconOnly }, className)
  const content = (
    <>
      {icon && <span className="ui-btn__icon" aria-hidden>{icon}</span>}
      <span className="ui-btn__label">{children}</span>
      {iconEnd && <span className="ui-btn__icon ui-btn__icon--end" aria-hidden>{iconEnd}</span>}
    </>
  )
  if (external || href.startsWith('http') || href.startsWith('mailto:')) {
    return <a href={href} className={cls} data-motion={motion} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...rest}>{content}</a>
  }
  return <Link href={href} className={cls} data-motion={motion} {...rest}>{content}</Link>
}

export function useActionState(resetMs = 2200) {
  const [state, setState] = useState<ActionState>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const run = useCallback(async <T,>(task: () => Promise<T>): Promise<T | undefined> => {
    if (timer.current) clearTimeout(timer.current)
    setState('pending')
    try {
      const result = await task()
      setState('success')
      timer.current = setTimeout(() => setState('idle'), resetMs)
      return result
    } catch (error) {
      setState('error')
      timer.current = setTimeout(() => setState('idle'), resetMs + 800)
      throw error
    }
  }, [resetMs])
  const reset = useCallback(() => { if (timer.current) clearTimeout(timer.current); setState('idle') }, [])
  return { state, run, reset, setState }
}
