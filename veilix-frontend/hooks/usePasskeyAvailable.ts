import { useSyncExternalStore } from 'react'
import { passkeyAvailable } from '@/lib/recovery'

function subscribe() {
  return () => {}
}

export function usePasskeyAvailable(): boolean {
  return useSyncExternalStore(subscribe, passkeyAvailable, () => false)
}
