'use client'
import { useEffect, useRef, useState } from 'react'
import { Ban, Check, Copy, MoreHorizontal, ShieldAlert, Trash2 } from 'lucide-react'
import { updateAliasNote } from '@/lib/api'
import { FT } from '@/lib/translations-features'
import { Button, Popover, Status, Switch } from '@/components/ui'
import type { Alias } from './types'

export const NOTE_MAX_LENGTH = 64

type Notify = (message: string, type?: 'success' | 'error' | 'info') => void

function NoteField({ alias, onSaved, onToast }: { alias: Alias; onSaved: (note: string | null) => void; onToast: Notify }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(alias.label || '')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  async function save() {
    const note = value.trim()
    setEditing(false)
    if (note === (alias.label || '')) return
    const previous = alias.label
    onSaved(note || null)
    try {
      await updateAliasNote(alias.id, note)
    } catch {
      onSaved(previous)
      setValue(previous || '')
      onToast('Note non enregistrée. Vérifiez votre connexion et réessayez.', 'error')
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        className="ui-input alias-note__input"
        value={value}
        maxLength={NOTE_MAX_LENGTH}
        onChange={e => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={e => {
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') { setValue(alias.label || ''); setEditing(false) }
        }}
        aria-label={`Note de l’alias ${alias.alias_email}`}
        placeholder="ex. amazon.fr"
      />
    )
  }
  return (
    <button
      type="button"
      className="alias-note"
      data-empty={!alias.label || undefined}
      onClick={() => setEditing(true)}
      aria-label={alias.label ? `Modifier la note : ${alias.label}` : `Ajouter une note à ${alias.alias_email}`}
    >
      {alias.label || '+ Ajouter une note (ex. le site)'}
    </button>
  )
}

function RowMenu({ alias, onSenders, onDelete }: { alias: Alias; onSenders: () => void; onDelete: () => void }) {
  return (
    <Popover
      label={`Actions pour ${alias.alias_email}`}
      width={220}
      trigger={props => (
        <button type="button" className="icon-btn" aria-label={`Plus d’actions pour ${alias.alias_email}`} {...props}>
          <MoreHorizontal aria-hidden size={18} />
        </button>
      )}
    >
      {close => (
        <>
          <button role="menuitem" type="button" className="ui-menu-item" onClick={() => { close(); onSenders() }}><Ban aria-hidden />Expéditeurs bloqués</button>
          <button role="menuitem" type="button" className="ui-menu-item ui-menu-item--danger" onClick={() => { close(); onDelete() }}><Trash2 aria-hidden />Supprimer l’alias…</button>
        </>
      )}
    </Popover>
  )
}

type AliasRowProps = {
  alias: Alias
  copied: boolean
  highlighted: boolean
  leaving: boolean
  busy: boolean
  showDestination: boolean
  onCopy: () => void
  onToggle: () => void
  onResend: () => void
  onDismissLeak: () => void
  onSenders: () => void
  onDelete: () => void
  onNoteSaved: (note: string | null) => void
  onToast: Notify
}

export function AliasRow({ alias, copied, highlighted, leaving, busy, showDestination, onCopy, onToggle, onResend, onDismissLeak, onSenders, onDelete, onNoteSaved, onToast }: AliasRowProps) {
  const ft = FT.fr
  const isActive = alias.status === 'active'
  const rowRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (!highlighted) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    rowRef.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
  }, [highlighted])

  return (
    <li ref={rowRef} className="alias-row alias-row--compact" data-status={alias.status} data-new={highlighted || undefined} data-leaving={leaving || undefined}>
      <div className="alias-row__main">
        <div className="alias-row__top">
          <span className="alias-row__addr">{alias.alias_email}</span>
          <button type="button" className="ui-copy" data-copied={copied} onClick={onCopy} aria-label={`Copier ${alias.alias_email}`}>
            <span className="ui-swap" aria-hidden><Copy /><Check /></span>
            <span>{copied ? 'Copié' : 'Copier'}</span>
          </button>
          {alias.status === 'pending' && <Status tone="warn">En attente de confirmation</Status>}
        </div>
        <NoteField alias={alias} onToast={onToast} onSaved={onNoteSaved} />
        <div className="alias-row__meta">
          <span className="ui-num">{ft.dashboard.stats(alias.forwarded_count ?? 0, alias.blocked_count ?? 0)}</span>
          {showDestination && <span>vers {alias.destination_email}</span>}
        </div>
        {alias.leak_detected_at && (
          <div className="alias-row__leak alias-row__leak--warn">
            <ShieldAlert aria-hidden />
            <span><strong>{ft.dashboard.leak}</strong> : {ft.dashboard.leakTitle}</span>
            <button type="button" onClick={onDismissLeak}>{ft.dashboard.dismiss}</button>
          </div>
        )}
      </div>
      <div className="alias-row__actions">
        {alias.status === 'pending' ? (
          <Button variant="secondary" size="sm" action="send" onClick={onResend}>Renvoyer le lien</Button>
        ) : (
          <Switch id={`alias-toggle-${alias.id}`} size="sm" checked={isActive} busy={busy} onChange={onToggle} label={`${isActive ? 'Désactiver' : 'Activer'} ${alias.alias_email}`} />
        )}
        <RowMenu alias={alias} onSenders={onSenders} onDelete={onDelete} />
      </div>
    </li>
  )
}

export function AliasSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="alias-skeleton" role="status" aria-label="Chargement de vos alias">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="alias-skeleton__row" aria-hidden>
          <div className="alias-skeleton__main">
            <span className="ui-skeleton alias-skeleton__addr" />
            <span className="ui-skeleton alias-skeleton__note" />
            <span className="ui-skeleton alias-skeleton__meta" />
          </div>
          <span className="ui-skeleton alias-skeleton__switch" />
        </div>
      ))}
    </div>
  )
}
