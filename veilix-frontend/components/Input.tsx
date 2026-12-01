import { InputHTMLAttributes, forwardRef, useId } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(({ label, error, hint, style, id, ...props }, ref) => {
  const generated = useId()
  const inputId = id || generated
  const describedBy = [error ? `${inputId}-error` : null, hint ? `${inputId}-hint` : null].filter(Boolean).join(' ') || undefined
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {label && <label htmlFor={inputId} style={{ fontSize: 13, color: 'var(--c-94a3b8)', fontWeight: 500 }}>{label}</label>}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        style={{
          width: '100%', padding: '10px 14px',
          background: 'var(--c-0d0d0d)', border: `1px solid ${error ? 'rgba(239,68,68,0.5)' : 'rgba(var(--ink),0.12)'}`,
          borderRadius: 8, fontSize: 14, color: 'var(--c-f1f5f9)',
          fontFamily: 'Inter, sans-serif', transition: 'border-color 0.2s',
          ...style,
        }}
        {...props}
      />
      {hint && !error && <span id={`${inputId}-hint`} style={{ fontSize: 12, color: 'var(--c-64748b)', lineHeight: 1.5 }}>{hint}</span>}
      {error && <span id={`${inputId}-error`} style={{ fontSize: 12, color: 'var(--c-f87171)' }}>{error}</span>}
    </div>
  )
})

Input.displayName = 'Input'
