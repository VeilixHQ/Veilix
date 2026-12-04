'use client'
import Link from 'next/link'
import { forwardRef, useEffect, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ArrowLeft, Check, Copy, Trash2 } from 'lucide-react'
import { Button, type ButtonSize, type ButtonVariant } from './Button'
import { announce } from './Toast'

type CopyProps = {
  value: string
  label?: string
  copiedLabel?: string
  ariaLabel?: string
  appearance?: 'inline' | 'button'
  variant?: ButtonVariant
  size?: ButtonSize
  onCopied?: () => void
  onError?: () => void
}

export function CopyButton({ value, label = 'Copier', copiedLabel = 'Copié', ariaLabel, appearance = 'inline', variant = 'secondary', size = 'sm', onCopied, onError }: CopyProps) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      announce(copiedLabel)
      onCopied?.()
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      onError?.()
    }
  }

  const swap = (
    <span className="ui-swap" aria-hidden>
      <Copy />
      <Check />
    </span>
  )

  if (appearance === 'button') {
    return (
      <Button variant={variant} size={size} onClick={copy} data-copied={copied} data-action="copy" aria-label={ariaLabel} icon={swap}>
        {copied ? copiedLabel : label}
      </Button>
    )
  }
  return (
    <button type="button" className="ui-copy" onClick={copy} data-copied={copied} aria-label={ariaLabel}>
      {swap}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  )
}

type ConfirmProps = {
  onConfirm: () => Promise<unknown> | void
  children: ReactNode
  confirmLabel?: ReactNode
  pendingLabel?: ReactNode
  cancelLabel?: string
  icon?: ReactNode
  size?: ButtonSize
  iconOnly?: boolean
  ariaLabel?: string
  timeoutMs?: number
}

export function ConfirmButton({ onConfirm, children, confirmLabel = 'Confirmer', pendingLabel, cancelLabel = 'Annuler', icon, size = 'sm', iconOnly, ariaLabel, timeoutMs = 4000 }: ConfirmProps) {
  const [armed, setArmed] = useState(false)
  const [pending, setPending] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  function arm() {
    setArmed(true)
    timer.current = setTimeout(() => setArmed(false), timeoutMs)
    requestAnimationFrame(() => confirmRef.current?.focus())
  }

  function disarm() {
    if (timer.current) clearTimeout(timer.current)
    setArmed(false)
  }

  async function confirm() {
    if (timer.current) clearTimeout(timer.current)
    setPending(true)
    try {
      await onConfirm()
    } finally {
      setPending(false)
      setArmed(false)
    }
  }

  if (!armed) {
    if (iconOnly || !icon) {
      const text = typeof children === 'string' ? children : 'Supprimer'
      return <DeleteButton size={size === 'sm' ? 'sm' : 'md'} label={text} openWidth={Math.max(136, text.length * 8 + 56)} aria-label={ariaLabel} onClick={arm} />
    }
    return (
      <Button variant="danger" size={size} icon={icon} aria-label={ariaLabel} onClick={arm}>
        {children}
      </Button>
    )
  }
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }} onKeyDown={e => { if (e.key === 'Escape') disarm() }}>
      <Button ref={confirmRef} variant="danger-solid" size={size} icon={icon} loading={pending} pendingLabel={pendingLabel} onClick={confirm}>
        {confirmLabel}
      </Button>
      {!pending && <Button variant="ghost" size={size} onClick={disarm}>{cancelLabel}</Button>}
    </span>
  )
}

export interface DeleteButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  label?: string
  size?: 'sm' | 'md'
  block?: boolean
  loading?: boolean
  open?: boolean
  openWidth?: number
}

export const DeleteButton = forwardRef<HTMLButtonElement, DeleteButtonProps>(function DeleteButton(
  { label = 'Supprimer', size = 'md', block, loading, open, openWidth, className, disabled, type = 'button', style, ...rest },
  ref,
) {
  const cls = ['ui-delete', size === 'sm' && 'ui-delete--sm', block && 'ui-delete--block', className].filter(Boolean).join(' ')
  return (
    <button
      ref={ref}
      type={type}
      className={cls}
      aria-label={rest['aria-label'] ?? label}
      aria-busy={loading || undefined}
      data-state={loading ? 'pending' : undefined}
      data-open={open || undefined}
      disabled={disabled || loading}
      style={{ ...(openWidth ? { ['--open-w' as string]: `${openWidth}px` } : {}), ...style }}
      {...rest}
    >
      <Trash2 className="ui-delete__icon" aria-hidden strokeWidth={2.4} />
      <span className="ui-delete__text" aria-hidden>{label}</span>
      {loading && <span className="ui-spinner ui-delete__spinner" aria-hidden style={{ right: 14 }} />}
    </button>
  )
})

type BackProps = { label?: string; size?: 'sm' | 'md'; block?: boolean; className?: string }

export function BackButton({ label = 'Retour', size = 'md', block, className, href, onClick, ...rest }: BackProps & { href?: string; onClick?: () => void; 'aria-label'?: string }) {
  const cls = ['ui-back', size === 'sm' && 'ui-back--sm', block && 'ui-back--block', className].filter(Boolean).join(' ')
  const inner = (
    <>
      <span className="ui-back__fill" aria-hidden><ArrowLeft strokeWidth={2.2} /></span>
      <span className="ui-back__label">{label}</span>
    </>
  )
  if (href) return <Link href={href} className={cls} {...rest}>{inner}</Link>
  return <button type="button" className={cls} onClick={onClick} {...rest}>{inner}</button>
}
