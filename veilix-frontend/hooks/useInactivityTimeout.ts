'use client'
import { useEffect, useRef, useState, useCallback } from 'react'
import { SHARED_IDLE_LIMIT_MS, clearTabIdentity, forgetIdentity, getDeviceMode, onSessionChange, recordActivity } from '@/lib/crypto'

const COUNTDOWN_S = 30
const ACTIVITY_SHARE_INTERVAL_MS = 10 * 1000

let activeWatchers = 0

export function inactivityWatched(): boolean {
  return activeWatchers > 0
}

type Options = {
  shared?: boolean
  onExpire?: () => void
}

export function useInactivityTimeout({ shared, onExpire }: Options = {}) {
  const warningTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastSharedActivity = useRef(0)
  const onExpireRef = useRef(onExpire)

  const [showWarning, setShowWarning] = useState(false)
  const [countdown, setCountdown] = useState(COUNTDOWN_S)
  const [sessionExpired, setSessionExpired] = useState(false)

  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  const stopTimers = useCallback(() => {
    if (warningTimer.current) clearTimeout(warningTimer.current)
    if (countdownRef.current) clearInterval(countdownRef.current)
  }, [])

  const endSession = useCallback(() => {
    stopTimers()
    setShowWarning(false)
    onExpireRef.current?.()
    setSessionExpired(true)
  }, [stopTimers])

  const expireSession = useCallback(async () => {
    await forgetIdentity()
    endSession()
  }, [endSession])

  const startCountdown = useCallback(() => {
    setCountdown(COUNTDOWN_S)
    setShowWarning(true)
    let remaining = COUNTDOWN_S
    countdownRef.current = setInterval(() => {
      remaining -= 1
      setCountdown(remaining)
      if (remaining <= 0) {
        if (countdownRef.current) clearInterval(countdownRef.current)
        expireSession()
      }
    }, 1000)
  }, [expireSession])

  const reset = useCallback(() => {
    if (sessionExpired) return
    stopTimers()
    setShowWarning(false)
    setCountdown(COUNTDOWN_S)
    warningTimer.current = setTimeout(startCountdown, SHARED_IDLE_LIMIT_MS)
  }, [startCountdown, stopTimers, sessionExpired])

  const handleActivity = useCallback(() => {
    reset()
    const now = Date.now()
    if (now - lastSharedActivity.current < ACTIVITY_SHARE_INTERVAL_MS) return
    lastSharedActivity.current = now
    recordActivity()
  }, [reset])

  const stayConnected = useCallback(() => { handleActivity() }, [handleActivity])

  useEffect(() => {
    const active = shared ?? getDeviceMode() === 'shared'
    if (sessionExpired || !active) return
    activeWatchers += 1
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']
    events.forEach(e => window.addEventListener(e, handleActivity, { passive: true }))
    const stopListening = onSessionChange(change => {
      if (change === 'activity') {
        reset()
        return
      }
      clearTabIdentity()
      endSession()
    })
    warningTimer.current = setTimeout(startCountdown, SHARED_IDLE_LIMIT_MS)
    return () => {
      activeWatchers -= 1
      events.forEach(e => window.removeEventListener(e, handleActivity))
      stopListening()
      stopTimers()
    }
  }, [shared, handleActivity, reset, endSession, startCountdown, stopTimers, sessionExpired])

  return { showWarning, countdown, stayConnected, sessionExpired, setSessionExpired }
}
