'use client'
import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { CircleAlert, CircleCheck, Info, Plus, TriangleAlert } from 'lucide-react'

export function Container({ children, size = 'wide', className, as: Tag = 'div', id }: { children: ReactNode; size?: 'wide' | 'narrow' | 'text'; className?: string; as?: 'div' | 'section' | 'main' | 'header' | 'footer'; id?: string }) {
  const cls = ['ui-container', size === 'text' && 'ui-container--text', size === 'narrow' && 'ui-container--narrow', className].filter(Boolean).join(' ')
  return <Tag id={id} className={cls}>{children}</Tag>
}

export function PageHeader({ title, description, actions, level = 1 }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; level?: 1 | 2 }) {
  const H = level === 1 ? 'h1' : 'h2'
  return (
    <div className="ui-page-header">
      <div className="ui-page-header__intro">
        <H className={level === 1 ? 'ui-h1' : 'ui-h2'}>{title}</H>
        {description && <p className="ui-muted">{description}</p>}
      </div>
      {actions && <div className="ui-page-header__actions">{actions}</div>}
    </div>
  )
}

export function Panel({ title, description, actions, children, tone, sunken, as: Tag = 'section' }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; tone?: 'danger'; sunken?: boolean; as?: 'section' | 'div' }) {
  const cls = ['ui-panel', tone === 'danger' && 'ui-panel--danger', sunken && 'ui-panel--sunken'].filter(Boolean).join(' ')
  return (
    <Tag className={cls}>
      {(title || actions) && (
        <div className="ui-panel__head">
          <div className="ui-panel__intro">
            {title && <h2 className="ui-h3">{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </Tag>
  )
}

const NOTICE_ICONS = { info: Info, ok: CircleCheck, warn: TriangleAlert, err: CircleAlert }

export function Notice({ tone = 'info', title, children, actions, role }: { tone?: 'info' | 'ok' | 'warn' | 'err'; title?: ReactNode; children?: ReactNode; actions?: ReactNode; role?: 'status' | 'alert' }) {
  const Icon = NOTICE_ICONS[tone]
  return (
    <div className={`ui-notice${tone === 'info' ? '' : ` ui-notice--${tone}`}`} role={role}>
      <Icon aria-hidden />
      <div className="ui-notice__body">
        {title && <div className="ui-notice__title">{title}</div>}
        {children}
        {actions && <div className="ui-notice__actions">{actions}</div>}
      </div>
    </div>
  )
}

export function Status({ tone, children }: { tone: 'ok' | 'warn' | 'off' | 'err'; children: ReactNode }) {
  return <span className={`ui-status ui-status--${tone}`}>{children}</span>
}

export function Tag({ children, count, pressed, onClick, outline }: { children: ReactNode; count?: number; pressed?: boolean; onClick?: () => void; outline?: boolean }) {
  const cls = `ui-tag${outline ? ' ui-tag--outline' : ''}`
  const inner = (
    <>
      {children}
      {count !== undefined && <span className="ui-tag__count">{count}</span>}
    </>
  )
  if (!onClick) return <span className={cls}>{inner}</span>
  return <button type="button" className={cls} aria-pressed={pressed} onClick={onClick}>{inner}</button>
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const ratio = max > 0 ? Math.min(value / max, 1) : 0
  const level = ratio >= 1 ? 'full' : ratio >= 0.9 ? 'warn' : undefined
  return (
    <div className="ui-meter" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label} data-level={level}>
      <span style={{ width: `${ratio * 100}%` }} />
    </div>
  )
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="ui-segmented" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span className="ui-segmented__count">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange, label, id: idProp, controls }: { tabs: { value: T; label: ReactNode; tone?: 'danger' }[]; value: T; onChange: (v: T) => void; label: string; id?: string; controls?: string }) {
  const auto = useId()
  const id = idProp ?? auto
  return (
    <div className="ui-tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.value}
          id={`${id}-${t.value}`}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          aria-controls={t.value === value ? controls : undefined}
          tabIndex={t.value === value ? 0 : -1}
          data-tone={t.tone}
          onClick={() => onChange(t.value)}
          onKeyDown={e => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
            e.preventDefault()
            const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
            onChange(next.value)
            document.getElementById(`${id}-${next.value}`)?.focus()
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function Accordion({ items, defaultOpen = null }: { items: readonly { readonly q: string; readonly a: ReactNode }[]; defaultOpen?: number | null }) {
  const [open, setOpen] = useState<number | null>(defaultOpen)
  const id = useId()
  return (
    <div className="ui-accordion">
      {items.map((item, i) => {
        const isOpen = open === i
        return (
          <div key={i} className="ui-accordion__item">
            <h3>
              <button
                type="button"
                className="ui-accordion__trigger"
                aria-expanded={isOpen}
                aria-controls={`${id}-${i}`}
                id={`${id}-t-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
              >
                <span>{item.q}</span>
                <span className="ui-accordion__chev" aria-hidden><Plus /></span>
              </button>
            </h3>
            <div className="ui-accordion__panel" data-open={isOpen} id={`${id}-${i}`} role="region" aria-labelledby={`${id}-t-${i}`} inert={!isOpen}>
              <div>{typeof item.a === 'string' ? <p>{item.a}</p> : item.a}</div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ui-empty">
      {icon && <div className="ui-empty__icon" aria-hidden>{icon}</div>}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function Spinner({ label = 'Chargement' }: { label?: string }) {
  return (
    <div role="status" className="ui-spinner-wrap">
      <span className="ui-spinner ui-spinner--lg" aria-hidden />
      <span className="sr-only">{label}</span>
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="ui-kbd">{children}</kbd>
}
