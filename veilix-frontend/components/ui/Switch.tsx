/*
 * From Uiverse.io by r7chardgh - https://uiverse.io/r7chardgh/dry-rabbit-69
 * MIT License, Copyright (c) r7chardgh (Richard Tsang)
 */
'use client'
import './switch.css'

type SwitchProps = {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  busy?: boolean
  disabled?: boolean
  id?: string
  size?: 'sm' | 'md'
  describedBy?: string
}

export function Switch({ checked, onChange, label, busy, disabled, id, size = 'md', describedBy }: SwitchProps) {
  return (
    <label className={`vx-switch vx-switch--${size}`} data-busy={busy || undefined} data-disabled={disabled || busy || undefined}>
      <input
        id={id}
        className="vx-switch__cb"
        type="checkbox"
        role="switch"
        checked={checked}
        aria-checked={checked}
        aria-label={label}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
        disabled={disabled || busy}
        onChange={e => onChange(e.target.checked)}
      />
      <span className="vx-switch__toggle" aria-hidden>
        <span className="vx-switch__left">off</span>
        <span className="vx-switch__right">on</span>
      </span>
    </label>
  )
}
