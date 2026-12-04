'use client'
import { useEffect, useState } from 'react'
import type { StatusSnapshot } from '@/lib/status'

let pending: Promise<StatusSnapshot | null> | null = null

function loadStatus() {
  pending ??= fetch('/api/status')
    .then(res => (res.ok ? res.json() : null))
    .then((data: { status?: StatusSnapshot | null } | null) => data?.status ?? null)
    .catch(() => {
      pending = null
      return null
    })
  return pending
}

export function useServiceStatus(enabled = true) {
  const [status, setStatus] = useState<StatusSnapshot | null>(null)
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let alive = true
    loadStatus().then(result => {
      if (!alive) return
      setStatus(result)
      setSettled(true)
    })
    return () => { alive = false }
  }, [enabled])

  return { status, settled }
}
