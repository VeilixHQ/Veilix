'use client'

import { useEffect } from 'react'
import { SHARED_IDLE_LIMIT_MS, clearTabIdentity, getDeviceMode, getIdentity, markTabHidden, onSessionChange, recordActivity, resumeTab, sharedIdleRemainingMs } from '@/lib/crypto'
import { inactivityWatched } from '@/hooks/useInactivityTimeout'

const ACTIVITY_SHARE_INTERVAL_MS = 10 * 1000
const ACTIVITY_EVENTS = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const

export function SharedDeviceGuard() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let lastShared = 0

    const schedule = () => {
      if (timer) clearTimeout(timer)
      const remaining = sharedIdleRemainingMs()
      timer = setTimeout(check, remaining > 0 ? remaining + 250 : SHARED_IDLE_LIMIT_MS)
    }

    const guarded = () => getDeviceMode() === 'shared' && !inactivityWatched()

    const expireIfIdle = () => {
      if (sharedIdleRemainingMs() < 0) clearTabIdentity()
    }

    const check = () => {
      timer = null
      if (guarded()) {
        expireIfIdle()
        void getIdentity()
      }
      schedule()
    }

    const handleActivity = () => {
      if (!guarded()) return
      expireIfIdle()
      const now = Date.now()
      if (now - lastShared < ACTIVITY_SHARE_INTERVAL_MS) return
      lastShared = now
      recordActivity()
      schedule()
    }

    const hide = () => markTabHidden()
    const show = () => {
      resumeTab()
      check()
    }
    const recheck = () => {
      if (document.visibilityState !== 'hidden') check()
    }

    const stopListening = onSessionChange(change => {
      if (change !== 'activity' && getDeviceMode() === 'shared') clearTabIdentity()
      schedule()
    })
    ACTIVITY_EVENTS.forEach(name => window.addEventListener(name, handleActivity, { passive: true }))
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    document.addEventListener('visibilitychange', recheck)
    resumeTab()
    check()
    return () => {
      ACTIVITY_EVENTS.forEach(name => window.removeEventListener(name, handleActivity))
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      document.removeEventListener('visibilitychange', recheck)
      stopListening()
      if (timer) clearTimeout(timer)
    }
  }, [])
  return null
}
