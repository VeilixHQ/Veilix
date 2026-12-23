'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CircleHelp, Inbox, LogOut, Settings, UserRound } from 'lucide-react'
import { forgetIdentity, getDeviceMode } from '@/lib/crypto'
import { clearCopiedSecret } from '@/lib/clipboard'
import { getRecoveryMethods } from '@/lib/api'
import { Button, ButtonLink, Dialog, Popover } from '@/components/ui'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

const RECOVERY_CHECK_MS = 3000
const ERASE_LIMIT_MS = 3000
const DOUBLE_CLICK_MS = 500

type LogoutState = 'checking' | 'none' | 'unknown' | 'leaving' | 'failed'

interface Props {
  plan: string
  lang?: Lang
}

function within<T>(work: Promise<T>, limitMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), limitMs)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

function hasRecoveryMethod(): Promise<boolean | null> {
  return within(getRecoveryMethods(), RECOVERY_CHECK_MS).then(methods => methods.length > 0, () => null)
}

export function UserMenu({ plan, lang = 'fr' }: Props) {
  const text = APP[lang].userMenu
  const router = useRouter()
  const [state, setState] = useState<LogoutState | null>(null)
  const request = useRef(0)
  const settlingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [settling, setSettling] = useState(false)
  const status = useRef<HTMLSpanElement>(null)
  const opened = state !== null
  const locked = state === 'checking' || state === 'leaving'

  useEffect(() => {
    if (opened) status.current?.focus()
  }, [opened])

  async function logout() {
    request.current += 1
    setState('leaving')
    const clearing = clearCopiedSecret()
    try {
      await within(forgetIdentity(), ERASE_LIMIT_MS)
    } catch {
      if (getDeviceMode() !== 'shared') {
        setState('failed')
        return
      }
    }
    await within(clearing, ERASE_LIMIT_MS).catch(() => {})
    router.push('/')
  }

  async function requestLogout() {
    const current = ++request.current
    clearTimeout(settlingTimer.current)
    setSettling(true)
    settlingTimer.current = setTimeout(() => setSettling(false), DOUBLE_CLICK_MS)
    setState('checking')
    const protectedAccount = await hasRecoveryMethod()
    if (current !== request.current) return
    if (protectedAccount) await logout()
    else setState(protectedAccount === null ? 'unknown' : 'none')
  }

  function cancel() {
    request.current += 1
    setState(null)
  }

  const messages: Record<LogoutState, { title: string; description: string; button: string }> = {
    checking: { title: text.logout, description: text.checking, button: text.logoutNow },
    leaving: { title: text.logout, description: text.leaving, button: text.logoutNow },
    none: { title: text.warnTitle, description: text.warnText, button: text.logoutAnyway },
    unknown: { title: text.unknownTitle, description: text.unknownText, button: text.logoutNow },
    failed: { title: text.failedTitle, description: text.failedText, button: APP[lang].common.retry },
  }
  const message = state && messages[state]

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
            <button type="button" role="menuitem" className="ui-menu-item ui-menu-item--danger" onClick={() => { close(); void requestLogout() }}>
              <LogOut aria-hidden />{text.logout}
            </button>
          </>
        )}
      </Popover>
      {message && (
        <Dialog
          open
          title={message.title}
          tone={locked ? 'default' : 'danger'}
          dismissible={!locked && !settling}
          onClose={cancel}
          closeLabel={APP[lang].common.close}
          description={<span ref={status} role="status" tabIndex={-1}>{message.description}</span>}
          footer={(
            <>
              {state === 'checking' && <Button variant="secondary" onClick={cancel}>{APP[lang].common.cancel}</Button>}
              <Button variant="danger" action="logout" loading={state === 'leaving'} onClick={logout}>{message.button}</Button>
              {state === 'none' && <ButtonLink href="/settings?onglet=securite" action="add">{text.addRecovery}</ButtonLink>}
            </>
          )}
        >
          {state === 'checking' && <p className="modal-text">{text.checkingWarning}</p>}
        </Dialog>
      )}
    </>
  )
}
