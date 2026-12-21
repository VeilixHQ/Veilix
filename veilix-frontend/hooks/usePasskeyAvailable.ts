import { useEffect, useState, useSyncExternalStore } from 'react'
import { passkeyAvailable, prfSupport } from '@/lib/recovery'

function subscribe() {
  return () => {}
}

export function usePasskeyAvailable(): boolean {
  const available = useSyncExternalStore(subscribe, passkeyAvailable, () => false)
  const [prf, setPrf] = useState<boolean | null>(null)
  useEffect(() => {
    if (!available) return
    let alive = true
    prfSupport().then(value => { if (alive) setPrf(value) })
    return () => { alive = false }
  }, [available])
  return available && prf !== false
}
