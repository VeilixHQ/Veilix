'use client'
import { useEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react'
import { clearTabIdentity, forgetIdentity, getDeviceMode, onDeviceModeChange, onSessionChange, recordActivity, recordGesture, sharedIdleRemainingMs, sharedSessionHeld } from '@/lib/crypto'
import { clearCopiedSecret } from '@/lib/clipboard'

const COUNTDOWN_S = 30
const COUNTDOWN_MS = COUNTDOWN_S * 1000
const ACTIVITY_SHARE_INTERVAL_MS = 10 * 1000
const HELD_RECHECK_MS = 60 * 1000

let activeWatchers = 0

const readSharedMode = () => getDeviceMode() === 'shared'
const serverSharedMode = () => false

export function inactivityWatched(): boolean {
  return activeWatchers > 0
}

export type SessionEnd = 'idle' | 'signed-out' | 'tab-closed'

type Options = {
  shared?: boolean
  onExpire?: () => void
}

export function useInactivityTimeout({ shared, onExpire }: Options = {}) {
  const deviceShared = useSyncExternalStore(onDeviceModeChange, readSharedMode, serverSharedMode)
  const active = shared ?? deviceShared
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSharedActivity = useRef(0)
  const warningRef = useRef(false)
  const onExpireRef = useRef(onExpire)
  const evaluateRef = useRef<() => void>(() => {})

  const [showWarning, setShowWarning] = useState(false)
  const [countdown, setCountdown] = useState(COUNTDOWN_S)
  const [endReason, setEndReason] = useState<SessionEnd | null>(null)
  const sessionExpired = endReason !== null

  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  const stopTimers = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])

  const showWarningState = useCallback((visible: boolean) => {
    warningRef.current = visible
    setShowWarning(visible)
  }, [])

  const endSession = useCallback((reason: SessionEnd) => {
    stopTimers()
    showWarningState(false)
    void clearCopiedSecret()
    onExpireRef.current?.()
    setEndReason(current => current ?? reason)
  }, [stopTimers, showWarningState])

  const expireSession = useCallback(() => {
    stopTimers()
    void forgetIdentity().catch(() => {})
    endSession('idle')
  }, [endSession, stopTimers])

  const evaluate = useCallback(() => {
    stopTimers()
    if (sharedSessionHeld()) {
      recordActivity()
      showWarningState(false)
      timer.current = setTimeout(() => evaluateRef.current(), HELD_RECHECK_MS)
      return
    }
    const remaining = sharedIdleRemainingMs()
    if (remaining <= -COUNTDOWN_MS) {
      expireSession()
      return
    }
    if (remaining <= 0) {
      showWarningState(true)
      setCountdown(Math.max(1, Math.ceil((remaining + COUNTDOWN_MS) / 1000)))
      timer.current = setTimeout(() => evaluateRef.current(), Math.min(1000, remaining + COUNTDOWN_MS))
      return
    }
    showWarningState(false)
    setCountdown(COUNTDOWN_S)
    timer.current = setTimeout(() => evaluateRef.current(), remaining)
  }, [expireSession, showWarningState, stopTimers])

  useEffect(() => {
    evaluateRef.current = evaluate
  }, [evaluate])

  const share = useCallback((force: boolean) => {
    const now = Date.now()
    recordGesture()
    if (!force && now - lastSharedActivity.current < ACTIVITY_SHARE_INTERVAL_MS) return
    lastSharedActivity.current = now
    recordActivity()
  }, [])

  const handleActivity = useCallback(() => {
    if (warningRef.current || sharedIdleRemainingMs() <= 0) {
      evaluate()
      return
    }
    share(false)
    evaluate()
  }, [evaluate, share])

  const stayConnected = useCallback(() => {
    if (sharedIdleRemainingMs() <= -COUNTDOWN_MS && !sharedSessionHeld()) {
      expireSession()
      return
    }
    share(true)
    evaluate()
  }, [evaluate, expireSession, share])

  useEffect(() => {
    if (sessionExpired) return
    return onSessionChange(change => {
      if (change === 'activity') return
      clearTabIdentity()
      endSession(change)
    })
  }, [sessionExpired, endSession])

  useEffect(() => {
    if (sessionExpired || !active) return
    activeWatchers += 1
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']
    events.forEach(e => window.addEventListener(e, handleActivity, { passive: true }))
    const recheck = () => {
      if (document.visibilityState !== 'hidden') evaluate()
    }
    document.addEventListener('visibilitychange', recheck)
    window.addEventListener('pageshow', recheck)
    window.addEventListener('focus', recheck)
    const stopListening = onSessionChange(change => {
      if (change === 'activity') evaluate()
    })
    timer.current = setTimeout(() => evaluateRef.current(), 0)
    return () => {
      activeWatchers -= 1
      events.forEach(e => window.removeEventListener(e, handleActivity))
      document.removeEventListener('visibilitychange', recheck)
      window.removeEventListener('pageshow', recheck)
      window.removeEventListener('focus', recheck)
      stopListening()
      stopTimers()
    }
  }, [active, handleActivity, evaluate, stopTimers, sessionExpired])

  return { showWarning, countdown, stayConnected, sessionExpired, endReason }
}
