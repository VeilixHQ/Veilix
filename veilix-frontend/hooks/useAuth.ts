'use client'

import { useEffect, useState } from 'react'
import { checkAuth, verifyKey } from '@/lib/api'
import { REVOKED_KEY, getIdentity, onIdentityChange } from '@/lib/crypto'

function markSessionRevoked() {
  try {
    sessionStorage.setItem(REVOKED_KEY, '1')
  } catch {
  }
}

export function sessionRevoked(): boolean {
  try {
    return sessionStorage.getItem(REVOKED_KEY) === '1'
  } catch {
    return false
  }
}

export function useAuth() {
  const [user, setUser] = useState<boolean | null>(null)
  const [plan, setPlan] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    let loadedKeyId: string | null = null

    const run = async () => {
      try {
        const result = await checkAuth()
        if (!alive) return

        const authenticated = !!result
        setUser(authenticated)

        if (authenticated) {
          try {
            const identity = await getIdentity()
            if (identity) {
              loadedKeyId = identity.keyId
              const check = await verifyKey(identity.keyId)
              if (!alive) return
              if (check?.exists === false) {
                markSessionRevoked()
                setUser(false)
                return
              }
              setPlan(check?.plan ?? null)
            }
          } catch {
          }
        }
      } catch {
        if (!alive) return
        setUser(false)
      } finally {
        if (!alive) return
        setLoading(false)
      }
    }

    run()

    const stopListening = onIdentityChange(async keyId => {
      const current = await getIdentity()
      if (!alive || !loadedKeyId || !keyId) return
      if (current && current.keyId !== loadedKeyId) window.location.reload()
    })

    return () => {
      alive = false
      stopListening()
    }
  }, [])

  return { user, plan, loading }
}