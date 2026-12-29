'use client'

import { useContext, useSyncExternalStore } from 'react'
import { SignupOpenContext } from '@/components/SignupOpenProvider'
import { getBetaStatus } from '@/lib/api'
import { parseServerDate } from '@/lib/dates'

const RETRY_MS = 60_000
const LONGEST_WAIT_MS = 6 * 3600_000
const SPREAD_MS = 5_000

let signupOpen: boolean | null = null
let pending = false
let dueAt = 0
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function untilOpening(opensAt: string | null | undefined) {
  if (!opensAt) return LONGEST_WAIT_MS
  const wait = parseServerDate(opensAt).getTime() - Date.now()
  if (!(wait > 0)) return RETRY_MS
  return Math.min(wait + 1_000 + Math.round(Math.random() * SPREAD_MS), LONGEST_WAIT_MS)
}

function schedule() {
  clearTimeout(timer)
  if (signupOpen || pending || listeners.size === 0) return
  timer = setTimeout(checkIfDue, Math.max(0, dueAt - Date.now()))
}

function checkIfDue() {
  if (signupOpen || pending || document.visibilityState !== 'visible') return
  if (Date.now() < dueAt) return schedule()
  pending = true
  getBetaStatus()
    .then(status => {
      signupOpen = status.signup_open
      dueAt = Date.now() + untilOpening(status.public_beta_at)
      listeners.forEach(notify => notify())
    }, () => {
      dueAt = Date.now() + RETRY_MS
    })
    .finally(() => {
      pending = false
      schedule()
    })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    document.addEventListener('visibilitychange', checkIfDue)
    window.addEventListener('focus', checkIfDue)
    window.addEventListener('online', checkIfDue)
    checkIfDue()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', checkIfDue)
    window.removeEventListener('focus', checkIfDue)
    window.removeEventListener('online', checkIfDue)
  }
}

export function useSignupOpen() {
  const served = useContext(SignupOpenContext)
  return useSyncExternalStore(subscribe, () => signupOpen ?? served, () => served)
}
