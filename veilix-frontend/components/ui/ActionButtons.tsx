'use client'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button, type ButtonSize, type ButtonVariant } from './Button'
import { announce } from './Toast'
import { DeleteButton } from './DeleteButton'
import { copySecret } from '@/lib/clipboard'

type CopyProps = {
  value: string
  label?: string
  copiedLabel?: string
  ariaLabel?: string
  appearance?: 'inline' | 'button'
  variant?: ButtonVariant
  size?: ButtonSize
  sensitive?: boolean
  onCopied?: () => void
  onError?: () => void
}

export function CopyButton({ value, label = 'Copier', copiedLabel = 'Copié', ariaLabel, appearance = 'inline', variant = 'secondary', size = 'sm', sensitive = false, onCopied, onError }: CopyProps) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  async function copy() {
    try {
      if (sensitive) await copySecret(value)
      else await navigator.clipboard.writeText(value)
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
    <span className="ui-confirm-group" onKeyDown={e => { if (e.key === 'Escape') disarm() }}>
      <Button ref={confirmRef} variant="danger-solid" size={size} icon={icon} loading={pending} pendingLabel={pendingLabel} onClick={confirm}>
        {confirmLabel}
      </Button>
      {!pending && <Button variant="ghost" size={size} onClick={disarm}>{cancelLabel}</Button>}
    </span>
  )
}
