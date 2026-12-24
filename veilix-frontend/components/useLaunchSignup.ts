'use client'
import { useState } from 'react'
import { ApiError } from '@/lib/api'
import { EMAIL_PATTERN } from '@/lib/beta'

export function useLaunchSignup(messages: { tooMany: string; invalidEmail: string; unreachable: string }, join: (email: string, website: string) => Promise<unknown>) {
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [touched, setTouched] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const emailValid = EMAIL_PATTERN.test(email.trim())
  const canSubmit = accepted && emailValid
  const emailInvalid = touched && email.trim() !== '' && !emailValid
  const touchEmail = () => setTouched(true)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSending(true)
    setError('')
    try {
      await join(email.trim(), website)
      setSent(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(messages.tooMany)
      } else if (err instanceof ApiError && (err.status === 400 || err.status === 409 || err.status === 422)) {
        setError(err.status === 422 ? messages.invalidEmail : err.message)
      } else {
        setError(messages.unreachable)
      }
    } finally {
      setSending(false)
    }
  }

  return { email, setEmail, website, setWebsite, accepted, setAccepted, sending, sent, error, canSubmit, emailInvalid, touchEmail, submit }
}
