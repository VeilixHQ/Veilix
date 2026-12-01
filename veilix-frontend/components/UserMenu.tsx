'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { KeyRound, LogOut, Settings } from 'lucide-react'
import { forgetIdentity } from '@/lib/crypto'
import { AccountBadge, BadgeDefs, BadgeRow } from '@/components/Badges'
import { CopyButton, Dialog, Popover } from '@/components/ui'

interface Props {
  plan: string
  keyIdShort: string
  fullKeyId: string
  badges?: AccountBadge[]
}

export function UserMenu({ plan, keyIdShort, fullKeyId, badges = [] }: Props) {
  const router = useRouter()
  const [showKey, setShowKey] = useState(false)

  async function handleLogout() {
    await forgetIdentity()
    router.push('/access')
  }

  return (
    <>
      <BadgeDefs />
      <Popover
        label="Menu du compte"
        width={288}
        trigger={props => (
          <button type="button" className="user-menu__trigger" aria-label="Menu du compte" {...props}>
            <KeyRound aria-hidden />
            <span className="mono">{keyIdShort}</span>
          </button>
        )}
      >
        {close => (
          <>
            <div className="user-menu__head">
              <div className="mono" style={{ fontSize: 13 }}>{keyIdShort}</div>
              <div className="ui-faint" style={{ fontSize: 13, marginTop: 2 }}>Plan {plan}</div>
              <BadgeRow badges={badges} />
            </div>
            <Link href="/settings" role="menuitem" className="ui-menu-item" onClick={close}>
              <Settings aria-hidden />Paramètres
            </Link>
            <button type="button" role="menuitem" className="ui-menu-item" onClick={() => { close(); setShowKey(true) }}>
              <KeyRound aria-hidden />Voir ma clé
            </button>
            <div className="ui-menu-sep" />
            <button type="button" role="menuitem" className="ui-menu-item ui-menu-item--danger" onClick={() => { close(); handleLogout() }}>
              <LogOut aria-hidden />Se déconnecter
            </button>
          </>
        )}
      </Popover>

      <Dialog
        open={showKey}
        onClose={() => setShowKey(false)}
        title="Votre clé"
        description="Elle identifie votre compte. Ne la partagez avec personne."
        footer={<CopyButton value={fullKeyId} appearance="button" variant="primary" size="md" label="Copier la clé" copiedLabel="Clé copiée" />}
      >
        <div className="mono" style={{ padding: '12px 14px', background: 'var(--surface-sunken)', border: '1px solid var(--line)', borderRadius: 'var(--r-md)', fontSize: 13, wordBreak: 'break-all', lineHeight: 1.6 }}>
          {fullKeyId}
        </div>
      </Dialog>
    </>
  )
}
