'use client'
import { useCallback, useEffect, useState } from 'react'
import { SHARED_IDLE_LIMIT_MS } from '@/lib/crypto'

const GESTURES = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']

export function useIdleConcealed(active: boolean, limitMs = SHARED_IDLE_LIMIT_MS): [boolean, () => void] {
  const [concealed, setConcealed] = useState(false)

  useEffect(() => {
    if (!active) return
    let last = Date.now()
    let timer: ReturnType<typeof setTimeout>
    const check = () => {
      clearTimeout(timer)
      const remaining = limitMs - (Date.now() - last)
      if (remaining <= 0) setConcealed(true)
      else timer = setTimeout(check, remaining)
    }
    const touch = () => {
      if (Date.now() - last >= limitMs) setConcealed(true)
      last = Date.now()
      clearTimeout(timer)
      timer = setTimeout(check, limitMs)
    }
    timer = setTimeout(check, limitMs)
    GESTURES.forEach(name => window.addEventListener(name, touch, { passive: true }))
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      GESTURES.forEach(name => window.removeEventListener(name, touch))
      document.removeEventListener('visibilitychange', check)
      setConcealed(false)
    }
  }, [active, limitMs])

  const reveal = useCallback(() => setConcealed(false), [])
  return [concealed && active, reveal]
}
