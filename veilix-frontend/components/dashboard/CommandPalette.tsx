'use client'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AtSign, CreditCard, HelpCircle, Inbox, Keyboard, Plus, Search, Settings, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { Kbd } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'
import { aliasMatches, normalize, sortAliases, type Alias } from './types'

type Command = { id: string; group: string; label: string; detail?: string; icon: ReactNode; keywords?: string; run: () => void }

type CommandPaletteProps = {
  open: boolean
  onClose: () => void
  aliases: Alias[]
  canCreate: boolean
  onCreate: () => void
  onCreateWithOptions: () => void
  onCopyAlias: (alias: Alias) => void
  onShowShortcuts: () => void
  onNavigate: (href: string) => void
  lang?: Lang
}

export function CommandPalette({ open, onClose, aliases, canCreate, onCreate, onCreateWithOptions, onCopyAlias, onShowShortcuts, onNavigate, lang = 'fr' }: CommandPaletteProps) {
  const text = APP[lang].palette
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listId = useId()
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !open || dialog.open) return
    const previous = document.activeElement as HTMLElement | null
    dialog.showModal()
    inputRef.current?.focus()
    const onCancel = (event: Event) => { event.preventDefault(); onCloseRef.current() }
    dialog.addEventListener('cancel', onCancel)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      if (dialog.open) dialog.close()
      previous?.focus?.()
    }
  }, [open])

  const commands = useMemo(() => {
    const done = (run: () => void) => () => { onClose(); run() }
    const actions: Command[] = [
      ...(canCreate ? [
        { id: 'create', group: text.actions, label: text.create, detail: text.createDetail, icon: <Plus />, keywords: 'nouveau generer ajouter new generate add', run: done(onCreate) },
        { id: 'create-options', group: text.actions, label: text.createOptions, detail: text.createOptionsDetail, icon: <SlidersHorizontal />, keywords: 'nouveau note domaine boite new domain inbox', run: done(onCreateWithOptions) },
      ] : []),
      { id: 'shortcuts', group: text.actions, label: text.shortcuts, icon: <Keyboard />, keywords: 'aide clavier touches help keyboard keys', run: done(onShowShortcuts) },
    ]
    const pages: Command[] = [
      { id: 'mailboxes', group: text.goTo, label: text.mailboxes, icon: <Inbox />, keywords: 'parametres destination adresse settings address mailbox', run: done(() => onNavigate('/settings?onglet=boites')) },
      { id: 'security', group: text.goTo, label: text.security, icon: <ShieldCheck />, keywords: 'parametres cle recuperation passkey pgp settings key recovery', run: done(() => onNavigate('/settings?onglet=securite')) },
      { id: 'billing', group: text.goTo, label: text.billing, icon: <CreditCard />, keywords: 'facture offre paiement stripe invoice plan payment billing', run: done(() => onNavigate('/settings?onglet=abonnement')) },
      { id: 'data', group: text.goTo, label: text.data, icon: <Settings />, keywords: 'export suppression parametres delete account settings', run: done(() => onNavigate('/settings?onglet=donnees')) },
      { id: 'help', group: text.goTo, label: text.help, icon: <HelpCircle />, keywords: 'aide faq support help', run: done(() => onNavigate('/faq')) },
    ]
    const q = normalize(query)
    const matching = (list: Command[]) => (q ? list.filter(command => normalize(`${command.label} ${command.keywords ?? ''}`).includes(q)) : list)
    const aliasCommands: Command[] = sortAliases(aliases.filter(alias => aliasMatches(alias, query)), 'recent')
      .slice(0, q ? 8 : 4)
      .map(alias => ({
        id: `alias-${alias.id}`,
        group: q ? text.aliases : text.recent,
        label: alias.alias_email,
        detail: `${alias.label || text.noNote}${text.status[alias.status] ? ` (${text.status[alias.status]})` : ''}`,
        icon: <AtSign />,
        run: done(() => onCopyAlias(alias)),
      }))
    return q ? [...aliasCommands, ...matching(actions), ...matching(pages)] : [...matching(actions), ...aliasCommands, ...matching(pages)]
  }, [aliases, canCreate, query, onClose, onCreate, onCreateWithOptions, onCopyAlias, onShowShortcuts, onNavigate, text])

  const current = Math.min(active, Math.max(commands.length - 1, 0))

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current, commands])

  if (!open) return null

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!commands.length) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + commands.length) % commands.length)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActive(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActive(Math.max(commands.length - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      commands[current]?.run()
    }
  }

  const groups = commands.reduce<{ name: string; items: { command: Command; index: number }[] }[]>((acc, command, index) => {
    const last = acc[acc.length - 1]
    if (last && last.name === command.group) last.items.push({ command, index })
    else acc.push({ name: command.group, items: [{ command, index }] })
    return acc
  }, [])
  const activeCommand = commands[current]

  return (
    <dialog
      ref={dialogRef}
      className="cmdk"
      aria-label={text.label}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="cmdk__field">
        <Search aria-hidden />
        <input
          ref={inputRef}
          className="cmdk__input"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeCommand ? `${listId}-${activeCommand.id}` : undefined}
          aria-label={text.label}
          placeholder={text.placeholder}
          value={query}
          onChange={event => { setQuery(event.target.value); setActive(0) }}
          onKeyDown={onKeyDown}
          autoComplete="off"
          spellCheck={false}
        />
        <Kbd>{text.escape}</Kbd>
      </div>
      <div ref={listRef} id={listId} role="listbox" className="cmdk__list" aria-label={text.results}>
        {groups.length === 0 && <p className="cmdk__empty">{text.empty(query)}</p>}
        {groups.map(group => (
          <div key={group.name} role="group" aria-label={group.name} className="cmdk__group">
            <p className="cmdk__group-label" aria-hidden>{group.name}</p>
            {group.items.map(({ command, index }) => (
              <div
                key={command.id}
                id={`${listId}-${command.id}`}
                role="option"
                aria-selected={index === current}
                data-active={index === current}
                className="cmdk__item"
                onMouseMove={() => { if (index !== current) setActive(index) }}
                onClick={() => command.run()}
              >
                <span className="cmdk__icon" aria-hidden>{command.icon}</span>
                <span className="cmdk__text">
                  <span className={command.id.startsWith('alias-') ? 'cmdk__label cmdk__label--mono' : 'cmdk__label'}>{command.label}</span>
                  {command.detail && <span className="cmdk__detail">{command.detail}</span>}
                </span>
                {command.id.startsWith('alias-') && <span className="cmdk__hint" aria-hidden>{text.copy}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="cmdk__foot" aria-hidden>
        <span><Kbd>↑</Kbd><Kbd>↓</Kbd> {text.navigate}</span>
        <span><Kbd>{text.enter}</Kbd> {text.select}</span>
      </div>
    </dialog>
  )
}
