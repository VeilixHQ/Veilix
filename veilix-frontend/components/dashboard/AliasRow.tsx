'use client'
import { useEffect, useRef, useState } from 'react'
import { Ban, Check, Copy, Inbox, MoreHorizontal, ShieldAlert, Trash2 } from 'lucide-react'
import { updateAliasNote } from '@/lib/api'
import { FT } from '@/lib/translations-features'
import { Button, Popover, Status, Switch } from '@/components/ui'
import type { Alias } from './types'
import './alias-row.css'

export const NOTE_MAX_LENGTH = 64

type Notify = (message: string, type?: 'success' | 'error' | 'info') => void

type Lang = 'fr' | 'en'

const ROW_TEXT = {
  fr: {
    noteError: 'Note non enregistrée. Vérifiez votre connexion et réessayez.',
    noteLabel: (alias: string) => `Note de l’alias ${alias}`,
    notePlaceholder: 'ex. amazon.fr',
    editNote: (note: string) => `Modifier la note\u00a0: ${note}`,
    addNote: (alias: string) => `Ajouter une note à ${alias}`,
    addNoteText: '+ Ajouter une note (ex. le site)',
    actions: (alias: string) => `Actions pour ${alias}`,
    more: (alias: string) => `Plus d’actions pour ${alias}`,
    senders: 'Expéditeurs bloqués',
    move: 'Changer de boîte…',
    remove: 'Supprimer l’alias…',
    copy: (alias: string) => `Copier ${alias}`,
    copied: 'Copié',
    copyText: 'Copier',
    pending: 'En attente de confirmation',
    to: (email: string) => `vers ${email}`,
    resend: 'Renvoyer le lien',
    toggle: (active: boolean, alias: string) => `${active ? 'Désactiver' : 'Activer'} ${alias}`,
    sites: (sites: readonly string[]) => `Utilisé sur ${sites.join(', ')}`,
    colon: '\u00a0: ',
  },
  en: {
    noteError: 'Note not saved. Check your connection and try again.',
    noteLabel: (alias: string) => `Note for ${alias}`,
    notePlaceholder: 'e.g. amazon.com',
    editNote: (note: string) => `Edit note: ${note}`,
    addNote: (alias: string) => `Add a note to ${alias}`,
    addNoteText: '+ Add a note (e.g. the website)',
    actions: (alias: string) => `Actions for ${alias}`,
    more: (alias: string) => `More actions for ${alias}`,
    senders: 'Blocked senders',
    move: 'Change inbox…',
    remove: 'Delete alias…',
    copy: (alias: string) => `Copy ${alias}`,
    copied: 'Copied',
    copyText: 'Copy',
    pending: 'Awaiting confirmation',
    to: (email: string) => `to ${email}`,
    resend: 'Resend link',
    toggle: (active: boolean, alias: string) => `${active ? 'Disable' : 'Enable'} ${alias}`,
    sites: (sites: readonly string[]) => `Used on ${sites.join(', ')}`,
    colon: ': ',
  },
} as const

type SaveNote = (id: number, note: string) => Promise<unknown>

function NoteField({ alias, onSaved, onToast, lang, saveNote }: { alias: Alias; onSaved: (note: string | null) => void; onToast: Notify; lang: Lang; saveNote: SaveNote }) {
  const text = ROW_TEXT[lang]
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
      await saveNote(alias.id, note)
    } catch {
      onSaved(previous)
      setValue(previous || '')
      onToast(text.noteError, 'error')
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
        aria-label={text.noteLabel(alias.alias_email)}
        placeholder={text.notePlaceholder}
      />
    )
  }
  return (
    <button
      type="button"
      className="alias-note"
      data-empty={!alias.label || undefined}
      onClick={() => setEditing(true)}
      aria-label={alias.label ? text.editNote(alias.label) : text.addNote(alias.alias_email)}
    >
      {alias.label || text.addNoteText}
    </button>
  )
}

function RowMenu({ alias, onSenders, onMove, onDelete, lang }: { alias: Alias; onSenders: () => void; onMove?: () => void; onDelete: () => void; lang: Lang }) {
  const text = ROW_TEXT[lang]
  return (
    <Popover
      label={text.actions(alias.alias_email)}
      width={220}
      trigger={props => (
        <button type="button" className="icon-btn" aria-label={text.more(alias.alias_email)} {...props}>
          <MoreHorizontal aria-hidden size={18} />
        </button>
      )}
    >
      {close => (
        <>
          <button role="menuitem" type="button" className="ui-menu-item" onClick={() => { close(); onSenders() }}><Ban aria-hidden />{text.senders}</button>
          {onMove && <button role="menuitem" type="button" className="ui-menu-item" onClick={() => { close(); onMove() }}><Inbox aria-hidden />{text.move}</button>}
          <button role="menuitem" type="button" className="ui-menu-item ui-menu-item--danger" onClick={() => { close(); onDelete() }}><Trash2 aria-hidden />{text.remove}</button>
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
  onMove?: () => void
  onDelete: () => void
  onNoteSaved: (note: string | null) => void
  onToast: Notify
  lang?: Lang
  saveNote?: SaveNote
  showMenu?: boolean
}

export function AliasRow({ alias, copied, highlighted, leaving, busy, showDestination, onCopy, onToggle, onResend, onDismissLeak, onSenders, onMove, onDelete, onNoteSaved, onToast, lang = 'fr', saveNote = updateAliasNote, showMenu = true }: AliasRowProps) {
  const ft = FT[lang]
  const text = ROW_TEXT[lang]
  const isActive = alias.status === 'active'
  const rowRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (!highlighted) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    rowRef.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
  }, [highlighted])

  return (
    <li ref={rowRef} className="alias-row" data-status={alias.status} data-new={highlighted || undefined} data-leaving={leaving || undefined}>
      <div className="alias-row__main">
        <div className="alias-row__top">
          <span className="alias-row__addr" title={alias.alias_email}>{alias.alias_email}</span>
          <span className="alias-row__tags">
            <button type="button" className="ui-copy" data-copied={copied} onClick={onCopy} aria-label={text.copy(alias.alias_email)}>
              <span className="ui-swap" aria-hidden><Copy /><Check /></span>
              <span>{copied ? text.copied : text.copyText}</span>
            </button>
            {alias.status === 'pending' && <Status tone="warn">{text.pending}</Status>}
          </span>
        </div>
        <NoteField alias={alias} onToast={onToast} onSaved={onNoteSaved} lang={lang} saveNote={saveNote} />
        <div className="alias-row__meta">
          {alias.sites && alias.sites.length > 0 && <span className="alias-row__sites">{text.sites(alias.sites)}</span>}
          <span className="ui-num">{ft.dashboard.stats(alias.forwarded_count ?? 0, alias.blocked_count ?? 0)}</span>
          {(alias.undelivered_count ?? 0) > 0 && <span className="alias-row__undelivered ui-num">{ft.dashboard.undelivered(alias.undelivered_count ?? 0)}</span>}
          {showDestination && <span>{text.to(alias.destination_email)}</span>}
        </div>
        {alias.leak_detected_at && (
          <div className="alias-row__leak alias-row__leak--warn">
            <ShieldAlert aria-hidden />
            <span><strong>{ft.dashboard.leak}</strong>{text.colon}{ft.dashboard.leakTitle}</span>
            <button type="button" onClick={onDismissLeak}>{ft.dashboard.dismiss}</button>
          </div>
        )}
      </div>
      {alias.status === 'pending' && (
        <div className="alias-row__resend">
          <Button variant="secondary" size="sm" action="send" onClick={onResend}>{text.resend}</Button>
        </div>
      )}
      {(alias.status !== 'pending' || showMenu) && (
        <div className="alias-row__actions">
          {alias.status !== 'pending' && (
            <Switch id={`alias-toggle-${alias.id}`} size="sm" checked={isActive} busy={busy} onChange={onToggle} label={text.toggle(isActive, alias.alias_email)} />
          )}
          {showMenu && <RowMenu alias={alias} onSenders={onSenders} onMove={onMove} onDelete={onDelete} lang={lang} />}
        </div>
      )}
    </li>
  )
}

export function AliasSkeleton({ rows = 3, label = 'Chargement de vos alias' }: { rows?: number; label?: string }) {
  return (
    <div className="alias-skeleton" role="status" aria-label={label}>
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
