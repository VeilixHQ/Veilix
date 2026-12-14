'use client'

import { useSyncExternalStore } from 'react'
import { getBetaStatus } from '@/lib/api'

let signupOpen = false
let requested = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!requested) {
    requested = true
    getBetaStatus()
      .then(status => {
        if (status.signup_open === signupOpen) return
        signupOpen = status.signup_open
        listeners.forEach(notify => notify())
      })
      .catch(() => {})
  }
  return () => {
    listeners.delete(listener)
  }
}

export function useSignupOpen() {
  return useSyncExternalStore(subscribe, () => signupOpen, () => false)
}
