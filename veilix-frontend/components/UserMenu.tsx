'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CircleHelp, Inbox, LogOut, Settings, UserRound } from 'lucide-react'
import { forgetIdentity } from '@/lib/crypto'
import { clearCopiedSecret } from '@/lib/clipboard'
import { getRecoveryMethods } from '@/lib/api'
import { Modal } from '@/components/Modal'
import { Button, ButtonLink, Popover } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

interface Props {
  plan: string
  lang?: Lang
}

export function UserMenu({ plan, lang = 'fr' }: Props) {
  const text = APP[lang].userMenu
  const router = useRouter()
  const [warnRecovery, setWarnRecovery] = useState(false)
  const [checking, setChecking] = useState(false)

  async function logout() {
    await clearCopiedSecret()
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
        label={text.account}
        width={240}
        trigger={props => (
          <button type="button" className="user-menu__trigger" aria-label={text.account} {...props}>
            <UserRound aria-hidden />
            <span>{plan}</span>
          </button>
        )}
      >
        {close => (
          <>
            <Link href="/dashboard" role="menuitem" className="ui-menu-item" onClick={close}><Inbox aria-hidden />{text.aliases}</Link>
            <Link href="/settings" role="menuitem" className="ui-menu-item" onClick={close}><Settings aria-hidden />{text.settings}</Link>
            <Link href="/faq" role="menuitem" className="ui-menu-item" onClick={close}><CircleHelp aria-hidden />{text.help}</Link>
            <div className="ui-menu-sep" />
            <button type="button" role="menuitem" className="ui-menu-item ui-menu-item--danger" disabled={checking} onClick={() => { close(); requestLogout() }}>
              <LogOut aria-hidden />{text.logout}
            </button>
          </>
        )}
      </Popover>
      {warnRecovery && (
        <Modal
          title={text.warnTitle}
          tone="danger"
          onClose={() => setWarnRecovery(false)}
          closeLabel={APP[lang].common.close}
          description={text.warnText}
        >
          <div className="modal-actions">
            <ButtonLink href="/settings?onglet=securite" action="add" block>{text.addRecovery}</ButtonLink>
            <Button variant="danger" action="logout" block onClick={logout}>{text.logoutAnyway}</Button>
          </div>
        </Modal>
      )}
    </>
  )
}
