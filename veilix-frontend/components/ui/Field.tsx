'use client'
import { forwardRef, useId } from 'react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { CircleAlert } from 'lucide-react'

type FieldMeta = {
  label?: ReactNode
  optional?: string
  help?: ReactNode
  error?: ReactNode
  mono?: boolean
  leading?: ReactNode
}

function describedBy(id: string, help?: ReactNode, error?: ReactNode, extra?: string) {
  return [help ? `${id}-help` : null, error ? `${id}-error` : null, extra].filter(Boolean).join(' ') || undefined
}

function Meta({ id, label, optional, help, error, children }: FieldMeta & { id: string; children: ReactNode }) {
  return (
    <div className="ui-field">
      {label && (
        <label htmlFor={id} className="ui-label">
          {label}
          {optional && <span className="ui-label__opt">{optional}</span>}
        </label>
      )}
      {children}
      {help && !error && <span id={`${id}-help`} className="ui-help">{help}</span>}
      {error && (
        <span id={`${id}-error`} className="ui-error" role="alert">
          <CircleAlert aria-hidden />
          {error}
        </span>
      )}
    </div>
  )
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'children'>, FieldMeta {
  hint?: ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ label, optional, help: helpProp, hint, error, mono, leading, id, className, ...rest }, ref) {
  const help = helpProp ?? hint
  const auto = useId()
  const fieldId = id ?? auto
  const input = (
    <input
      ref={ref}
      id={fieldId}
      className={['ui-input', mono && 'ui-input--mono', className].filter(Boolean).join(' ')}
      aria-invalid={error ? true : rest['aria-invalid']}
      aria-describedby={describedBy(fieldId, help, error, rest['aria-describedby'])}
      {...rest}
    />
  )
  const control = leading ? <div className="ui-input-wrap">{leading}{input}</div> : input
  if (!label && !help && !error) return control
  return <Meta id={fieldId} label={label} optional={optional} help={help} error={error}>{control}</Meta>
})

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement>, Omit<FieldMeta, 'leading'> {}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ label, optional, help, error, mono, id, className, ...rest }, ref) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <Meta id={fieldId} label={label} optional={optional} help={help} error={error}>
      <textarea
        ref={ref}
        id={fieldId}
        className={['ui-input', mono && 'ui-input--mono', className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, help, error)}
        {...rest}
      />
    </Meta>
  )
})

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement>, Omit<FieldMeta, 'leading' | 'mono'> {}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ label, optional, help, error, id, className, children, ...rest }, ref) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <Meta id={fieldId} label={label} optional={optional} help={help} error={error}>
      <select
        ref={ref}
        id={fieldId}
        className={['ui-input', className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, help, error)}
        {...rest}
      >
        {children}
      </select>
    </Meta>
  )
})

export function Checkbox({ children, ...rest }: InputHTMLAttributes<HTMLInputElement> & { children: ReactNode }) {
  return (
    <label className="ui-check">
      <input type="checkbox" {...rest} />
      <span>{children}</span>
    </label>
  )
}

export function Switch({ checked, onChange, label, busy, disabled, id }: { checked: boolean; onChange: (next: boolean) => void; label: string; busy?: boolean; disabled?: boolean; id?: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      className="ui-switch"
      aria-checked={checked}
      aria-label={label}
      data-busy={busy || undefined}
      disabled={disabled || busy}
      onClick={() => onChange(!checked)}
    />
  )
}
