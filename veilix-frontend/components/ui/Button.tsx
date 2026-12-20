'use client'
import Link from 'next/link'
import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ComponentType, ReactNode, SVGProps } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, Check, CircleAlert, Copy, Download, Eye, KeyRound, Lock, LockOpen, LogIn, LogOut,
  Pencil, Plus, Reply, RotateCw, Save, Search, Send, SlidersHorizontal, Sparkles, Upload, UserPlus, X,
} from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid' | 'success' | 'glass' | 'nav'
export type ButtonSize = 'sm' | 'md' | 'lg'
export type ButtonMotion = 'forward' | 'send' | 'download' | 'create' | 'none'
export type ActionState = 'idle' | 'pending' | 'success' | 'error'
export type ButtonAction =
  | 'generate' | 'add' | 'copy' | 'save' | 'edit' | 'reply' | 'back' | 'login' | 'signup' | 'logout'
  | 'search' | 'filter' | 'block' | 'unblock' | 'refresh' | 'download' | 'upload' | 'send' | 'pay'
  | 'forward' | 'external' | 'confirm' | 'reveal' | 'key' | 'close'

type Icon = ComponentType<SVGProps<SVGSVGElement>>

const ACTIONS: Record<ButtonAction, { icon: Icon; end?: boolean; progress?: boolean; keepIcon?: boolean }> = {
  generate: { icon: Sparkles },
  add: { icon: Plus },
  copy: { icon: Copy },
  save: { icon: Save },
  edit: { icon: Pencil },
  reply: { icon: Reply },
  back: { icon: ArrowLeft },
  login: { icon: LogIn, progress: true },
  signup: { icon: UserPlus },
  logout: { icon: LogOut },
  search: { icon: Search },
  filter: { icon: SlidersHorizontal },
  block: { icon: Lock },
  unblock: { icon: LockOpen },
  refresh: { icon: RotateCw },
  download: { icon: Download, keepIcon: true },
  upload: { icon: Upload, keepIcon: true },
  send: { icon: Send, end: true, keepIcon: true },
  pay: { icon: Lock, progress: true },
  forward: { icon: ArrowRight, end: true },
  external: { icon: ArrowUpRight, end: true },
  confirm: { icon: Check },
  reveal: { icon: Eye },
  key: { icon: KeyRound },
  close: { icon: X },
}

const MOTION_TO_ACTION: Record<ButtonMotion, ButtonAction | undefined> = {
  forward: 'forward',
  send: 'send',
  download: 'download',
  create: 'add',
  none: undefined,
}

type Common = {
  variant?: ButtonVariant
  size?: ButtonSize
  block?: boolean
  field?: boolean
  iconOnly?: boolean
  expand?: boolean
  icon?: ReactNode
  iconEnd?: ReactNode
  action?: ButtonAction
  motion?: ButtonMotion
  progress?: boolean
}

export function buttonClass({ variant = 'primary', size = 'md', block, field, iconOnly, expand }: Common, extra?: string) {
  return [
    'ui-btn',
    `ui-btn--${variant}`,
    size !== 'md' && `ui-btn--${size}`,
    block && 'ui-btn--block',
    field && 'ui-btn--field',
    iconOnly && 'ui-btn--icon',
    expand && 'ui-btn--expand',
    extra,
  ].filter(Boolean).join(' ')
}

function resolveIcons(action: ButtonAction | undefined, icon: ReactNode, iconEnd: ReactNode) {
  if (!action) return { lead: icon, trail: iconEnd }
  const spec = ACTIONS[action]
  const Glyph = spec.icon
  const glyph = <Glyph aria-hidden />
  if (spec.end) return { lead: icon, trail: iconEnd ?? glyph }
  return { lead: icon ?? glyph, trail: iconEnd }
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
  { variant, size, block, field, iconOnly, expand, icon, iconEnd, action: actionProp, motion = 'none', progress, state, loading, pendingLabel, successLabel, errorLabel, children, className, disabled, type = 'button', ...rest },
  ref,
) {
  const action = actionProp ?? MOTION_TO_ACTION[motion]
  const spec = action ? ACTIONS[action] : undefined
  const current: ActionState = loading ? 'pending' : state ?? 'idle'
  const pending = current === 'pending'
  const icons = resolveIcons(action, icon, iconEnd)
  let label: ReactNode = children
  let lead: ReactNode = icons.lead
  let trail: ReactNode = icons.trail
  if (current === 'pending') {
    label = pendingLabel ?? children
    if (!spec?.keepIcon) {
      if (lead) lead = <span className="ui-spinner" aria-hidden />
      else trail = <span className="ui-spinner" aria-hidden />
    }
  } else if (current === 'success') {
    label = successLabel ?? children
    lead = <Check aria-hidden />
    trail = null
  } else if (current === 'error') {
    label = errorLabel ?? children
    lead = <CircleAlert aria-hidden />
    trail = null
  }
  const showBar = progress ?? spec?.progress
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass({ variant, size, block, field, iconOnly, expand }, className)}
      data-state={current}
      data-action={action}
      aria-busy={pending || undefined}
      disabled={disabled || pending}
      {...rest}
    >
      {lead && <span className="ui-btn__icon" aria-hidden>{lead}</span>}
      {label !== undefined && label !== null && label !== false && <span className="ui-btn__label" key={current}>{label}</span>}
      {trail && <span className="ui-btn__icon ui-btn__icon--end" aria-hidden>{trail}</span>}
      {showBar && <span className="ui-btn__bar" aria-hidden />}
    </button>
  )
})

export interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement>, Common {
  href: string
  children: ReactNode
  external?: boolean
}

export function ButtonLink({ variant, size, block, field, iconOnly, expand, icon, iconEnd, action: actionProp, motion = 'forward', progress, href, external, children, className, ...rest }: ButtonLinkProps) {
  const isExternal = external || href.startsWith('http') || href.startsWith('mailto:')
  const action = actionProp ?? (isExternal && motion === 'forward' && !iconEnd ? undefined : MOTION_TO_ACTION[motion])
  const icons = resolveIcons(action, icon, iconEnd)
  const cls = buttonClass({ variant, size, block, field, iconOnly, expand }, className)
  const content = (
    <>
      {icons.lead && <span className="ui-btn__icon" aria-hidden>{icons.lead}</span>}
      <span className="ui-btn__label">{children}</span>
      {icons.trail && <span className="ui-btn__icon ui-btn__icon--end" aria-hidden>{icons.trail}</span>}
      {progress && <span className="ui-btn__bar" aria-hidden />}
    </>
  )
  if (isExternal) {
    return <a href={href} className={cls} data-action={action} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...rest}>{content}</a>
  }
  return <Link href={href} className={cls} data-action={action} {...rest}>{content}</Link>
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
