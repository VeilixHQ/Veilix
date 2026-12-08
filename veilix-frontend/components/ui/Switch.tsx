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
    <label className={`ui-switch ui-switch--${size}`} data-busy={busy || undefined} data-disabled={disabled || undefined}>
      <input
        id={id}
        className="ui-switch__cb"
        type="checkbox"
        role="switch"
        checked={checked}
        aria-checked={checked}
        aria-label={label}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
        disabled={disabled}
        onChange={e => { if (!busy) onChange(e.target.checked) }}
      />
      <span className="ui-switch__track" aria-hidden>
        <span className="ui-switch__thumb" />
      </span>
    </label>
  )
}
