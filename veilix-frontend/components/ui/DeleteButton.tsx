/*
 * From Uiverse.io by vinodjangid07 - https://uiverse.io/vinodjangid07/smart-emu-83
 * MIT License, Copyright (c) vinodjangid07 (Vinod Jangid)
 */
'use client'
import { forwardRef } from 'react'
import type { ButtonHTMLAttributes } from 'react'
import { Trash2 } from 'lucide-react'
import './delete-button.css'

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
  const cls = ['vx-delete', size === 'sm' && 'vx-delete--sm', block && 'vx-delete--block', className].filter(Boolean).join(' ')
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
      <Trash2 className="vx-delete__icon" aria-hidden strokeWidth={2.4} />
      <span className="vx-delete__text" aria-hidden>{label}</span>
      {loading && <span className="ui-spinner vx-delete__spinner" aria-hidden />}
    </button>
  )
})
