import { createSignupReader } from '@/lib/signup-reader'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'
const TIMEOUT_MS = 1_500

export const readSignupOpen = createSignupReader(async () => {
  const response = await fetch(`${API_URL}/beta/status`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error('STATUS_UNAVAILABLE')
  return (await response.json()).signup_open === true
}, Date.now)
