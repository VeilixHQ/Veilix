'use client'

import { useEffect, useRef } from 'react'

export function usePageRestored(onRestored: () => void) {
  const callback = useRef(onRestored)

  useEffect(() => {
    callback.current = onRestored
  })

  useEffect(() => {
    const handle = (event: PageTransitionEvent) => { if (event.persisted) callback.current() }
    window.addEventListener('pageshow', handle)
    return () => window.removeEventListener('pageshow', handle)
  }, [])
}
