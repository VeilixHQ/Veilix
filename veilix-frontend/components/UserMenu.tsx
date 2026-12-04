'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CircleHelp, Inbox, LogOut, Settings, UserRound } from 'lucide-react'
import { forgetIdentity } from '@/lib/crypto'
import { getRecoveryMethods } from '@/lib/api'
import { Modal } from '@/components/Modal'
import { Button, ButtonLink, Popover } from '@/components/ui'

interface Props {
  plan: string
}

export function UserMenu({ plan }: Props) {
  const router = useRouter()
  const [warnRecovery, setWarnRecovery] = useState(false)
  const [checking, setChecking] = useState(false)

  async function logout() {
    await forgetIdentity()
    router.push('/')
  }

  async function requestLogout() {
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
      <Popover
        label="Mon compte"
        width={240}
        trigger={props => (
          <button type="button" className="user-menu__trigger" aria-label="Mon compte" {...props}>
            <UserRound aria-hidden />
            <span>{plan}</span>
          </button>
        )}
      >
        {close => (
          <>
            <Link href="/dashboard" role="menuitem" className="ui-menu-item" onClick={close}><Inbox aria-hidden />Mes alias</Link>
            <Link href="/settings" role="menuitem" className="ui-menu-item" onClick={close}><Settings aria-hidden />Paramètres</Link>
            <Link href="/faq" role="menuitem" className="ui-menu-item" onClick={close}><CircleHelp aria-hidden />Aide</Link>
            <div className="ui-menu-sep" />
            <button type="button" role="menuitem" className="ui-menu-item ui-menu-item--danger" disabled={checking} onClick={() => { close(); requestLogout() }}>
              <LogOut aria-hidden />Se déconnecter
            </button>
          </>
        )}
      </Popover>
      {warnRecovery && (
        <Modal
          title="Aucun moyen de récupération enregistré"
          tone="danger"
          onClose={() => setWarnRecovery(false)}
          description="Aucune passkey ni aucun fichier de récupération n'est enregistré pour cette clé. Après la déconnexion, seule votre phrase de 12 mots vous permettra de revenir. Sans elle, l'accès sera définitivement perdu."
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <ButtonLink href="/settings?onglet=securite" action="add" block>Ajouter un moyen de récupération</ButtonLink>
            <Button variant="danger" action="logout" block onClick={logout}>J’ai ma phrase, me déconnecter</Button>
          </div>
        </Modal>
      )}
    </>
  )
}
