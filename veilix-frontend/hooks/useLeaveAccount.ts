'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { erreurDe, type Accuse, type ErreurRetractation } from '@/components/retractation/AccuseRecu'
import { ApiError, RevokedKeyError, billing, deleteMyAccount, type DeclarationRetractation, type EtatRetractation } from '@/lib/api'
import { clearCopiedSecret } from '@/lib/clipboard'
import { forgetIdentity, getIdentity } from '@/lib/crypto'
import { APP } from '@/lib/translations-app'
import type { Lang } from '@/lib/translations'

const RELOAD_DELAY_MS = 3000
const STATE_TIMEOUT_MS = 10_000

export type LeaveStep = 'closed' | 'checking' | 'open' | 'deleted'
export type LeaveChoice = 'refund' | 'delete'

const NO_CONTRACT: EtatRetractation = { eligible: false, reason: 'none', offer: null, subscribed_on: null, last_day: null, refundable: 0, currency: 'eur' }

async function readContract(account?: string): Promise<EtatRetractation | null> {
  try {
    return await billing.retractation(account)
  } catch (cause) {
    if (cause instanceof RevokedKeyError) throw cause
    if (!(cause instanceof ApiError) || cause.status !== 503) return null
    const status = await billing.status().catch(() => null)
    return status?.open === false ? NO_CONTRACT : null
  }
}

function withdrawalState(account?: string): Promise<EtatRetractation | null> {
  const late = new Promise<null>(resolve => setTimeout(() => resolve(null), STATE_TIMEOUT_MS))
  return Promise.race([readContract(account), late])
}

export function useLeaveAccount(lang: Lang, keyId: string | null) {
  const text = APP[lang].beta
  const router = useRouter()
  const [step, setStep] = useState<LeaveStep>('closed')
  const [contract, setContract] = useState<EtatRetractation | null>(null)
  const [choice, setChoice] = useState<LeaveChoice | null>(null)
  const [receipt, setReceipt] = useState<Accuse | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [withdrawalError, setWithdrawalError] = useState<ErreurRetractation | null>(null)
  const [refused, setRefused] = useState(false)
  const [keyGone, setKeyGone] = useState(false)
  const busy = useRef(false)
  const interrupted = useRef(false)
  const reload = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(reload.current), [])

  function choose(next: LeaveChoice | null) {
    setChoice(next)
    setWithdrawalError(null)
  }

  function reset() {
    choose(null)
    setError('')
    setRefused(false)
    setKeyGone(false)
  }

  function close() {
    reset()
    setStep('closed')
  }

  async function open() {
    setStep('checking')
    reset()
    try {
      setContract(await withdrawalState(keyId ?? undefined))
      setStep('open')
    } catch {
      setKeyGone(true)
      setStep('closed')
    }
  }

  async function erase(account: string, stay: boolean) {
    try {
      await deleteMyAccount(account)
    } catch (cause) {
      const gone = cause instanceof RevokedKeyError && interrupted.current
      if (!gone) {
        const refusal = cause instanceof RevokedKeyError || (cause instanceof ApiError && cause.status < 500)
        if (!refusal) interrupted.current = true
        throw cause
      }
    }
    if ((await getIdentity())?.keyId === account) await forgetIdentity()
    if (stay) setStep('deleted')
    else router.push('/')
  }

  async function run(action: (account: string) => Promise<void>) {
    if (busy.current || !keyId) return
    busy.current = true
    setWorking(true)
    setError('')
    setWithdrawalError(null)
    setKeyGone(false)
    try {
      if ((await getIdentity())?.keyId !== keyId) {
        setError(text.accountChanged)
        reload.current = setTimeout(() => { void clearCopiedSecret().finally(() => window.location.reload()) }, RELOAD_DELAY_MS)
        return
      }
      await action(keyId)
    } catch (cause) {
      if (cause instanceof RevokedKeyError) setKeyGone(true)
      else if (cause instanceof ApiError) setError(cause.status === 502 ? text.deleteLater : cause.message)
      else setError(text.deleteUnknown)
    } finally {
      busy.current = false
      setWorking(false)
    }
  }

  function withdraw(declaration: DeclarationRetractation) {
    return run(async account => {
      let resultat
      try {
        resultat = await billing.seRetracter(declaration, account)
      } catch (cause) {
        if (cause instanceof RevokedKeyError) throw cause
        const reason = erreurDe(cause)
        if (reason !== 'expired') return setWithdrawalError(reason)
        setContract(await withdrawalState(account))
        choose(null)
        setRefused(true)
        return
      }
      setReceipt({ resultat, nom: declaration.name, email: declaration.email, offre: contract?.offer ?? null, souscrit: contract?.subscribed_on ?? null })
      if (resultat.status === 'done') await erase(account, true)
    })
  }

  const failed = error !== '' || withdrawalError !== null || refused || keyGone

  return {
    failed, step, contract, choice, receipt, working, error, withdrawalError, refused, keyGone,
    open, close, choose, withdraw,
    remove: () => run(account => erase(account, receipt !== null)),
  }
}

export type LeaveAccount = ReturnType<typeof useLeaveAccount>
