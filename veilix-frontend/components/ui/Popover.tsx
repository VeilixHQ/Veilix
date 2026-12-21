'use client'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

type PopoverProps = {
  trigger: (props: { id: string; 'aria-expanded': boolean; 'aria-controls': string; 'aria-haspopup': 'menu' | 'dialog'; onClick: () => void }) => ReactNode
  children: (close: () => void) => ReactNode
  align?: 'start' | 'end'
  role?: 'menu' | 'dialog'
  label?: string
  width?: number
}

export function Popover({ trigger, children, align = 'end', role = 'menu', label, width }: PopoverProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const triggerId = `${id}-trigger`

  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) requestAnimationFrame(() => document.getElementById(triggerId)?.focus())
  }, [triggerId])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) close(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close() }
      if (role === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
        if (!items.length) return
        e.preventDefault()
        const index = items.indexOf(document.activeElement as HTMLElement)
        const next = e.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length
        items[next].focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[role="menuitem"], a, button, input')?.focus())
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close, role])

  const style: CSSProperties = { top: 'calc(100% + 8px)', [align === 'end' ? 'right' : 'left']: 0, width }

  return (
    <div ref={wrap} className="ui-popover-anchor">
      {trigger({
        id: triggerId,
        'aria-expanded': open,
        'aria-controls': id,
        'aria-haspopup': role,
        onClick: () => setOpen(o => !o),
      })}
      {open && (
        <div ref={panel} id={id} role={role} aria-label={label} className="ui-popover ui-glass" style={style}>
          {children(() => close())}
        </div>
      )}
    </div>
  )
}
