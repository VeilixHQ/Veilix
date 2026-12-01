'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { forgetIdentity } from '@/lib/crypto'
import { getRecoveryMethods } from '@/lib/api'
import { Modal } from '@/components/Modal'
import { Button, ButtonLink } from '@/components/Button'

interface Props {
  plan: string
}

const ITEM: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, width: '100%',
  padding: '10px 12px', borderRadius: 8, border: 'none', background: 'transparent',
  fontSize: 13, fontWeight: 500, color: 'var(--c-cbd5e1)', textDecoration: 'none',
  cursor: 'pointer', fontFamily: 'Inter, sans-serif', textAlign: 'left',
}

export function UserMenu({ plan }: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [warnRecovery, setWarnRecovery] = useState(false)
  const [checking, setChecking] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function logout() {
    await forgetIdentity()
    router.push('/')
  }

  async function requestLogout() {
    setOpen(false)
    setChecking(true)
    try {
      const methods = await getRecoveryMethods()
      if (methods.length === 0) {
        setWarnRecovery(true)
        return
      }
      await logout()
    } catch {
      setWarnRecovery(true)
    } finally {
      setChecking(false)
    }
  }

  return (
    <>
      <div ref={ref} style={{ position: 'relative' }}>
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Mon compte"
          style={{ display: 'flex', alignItems: 'center', gap: 8, height: 38, padding: '0 12px 0 6px', borderRadius: 999, background: 'rgba(var(--ink),0.04)', border: '1px solid rgba(var(--ink),0.1)', cursor: 'pointer', color: 'var(--c-e2e8f0)', fontFamily: 'Inter, sans-serif', fontSize: 13, fontWeight: 600 }}
        >
          <span aria-hidden style={{ width: 26, height: 26, borderRadius: '50%', background: '#7c3aed', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
          </span>
          {plan}
        </button>
        {open && (
          <div role="menu" style={{ position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 220, padding: 6, background: 'var(--c-111118)', border: '1px solid rgba(var(--ink),0.08)', borderRadius: 12, boxShadow: '0 20px 60px rgba(0,0,0,0.5)', zIndex: 300 }}>
            <Link role="menuitem" href="/dashboard" style={ITEM} onClick={() => setOpen(false)}>Mes alias</Link>
            <Link role="menuitem" href="/settings" style={ITEM} onClick={() => setOpen(false)}>Paramètres</Link>
            <Link role="menuitem" href="/faq" style={ITEM} onClick={() => setOpen(false)}>Aide</Link>
            <div style={{ height: 1, background: 'rgba(var(--ink),0.06)', margin: '4px 0' }} />
            <button role="menuitem" type="button" style={{ ...ITEM, color: 'var(--c-f87171)' }} disabled={checking} onClick={requestLogout}>Se déconnecter</button>
          </div>
        )}
      </div>
      {warnRecovery && (
        <Modal
          title="Aucun moyen de récupération enregistré"
          tone="danger"
          onClose={() => setWarnRecovery(false)}
          description="Aucune passkey ni aucun fichier de récupération n'est enregistré pour cette clé. Après la déconnexion, seule votre phrase de 12 mots vous permettra de revenir. Sans elle, l'accès sera définitivement perdu."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <ButtonLink href="/settings?onglet=securite" size="md" style={{ width: '100%' }}>Ajouter un moyen de récupération</ButtonLink>
            <Button variant="danger" size="md" onClick={logout} style={{ width: '100%' }}>J&apos;ai ma phrase, me déconnecter</Button>
          </div>
        </Modal>
      )}
    </>
  )
}
