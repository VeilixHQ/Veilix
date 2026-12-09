'use client'
import { useState } from 'react'
import { ApiError, joinLaunchList } from '@/lib/api'
import { EMAIL_PATTERN } from '@/lib/beta'

export function useLaunchSignup() {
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
      await joinLaunchList(email.trim(), website)
      setSent(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('Trop de tentatives depuis votre connexion. Réessayez dans une heure.')
      } else if (err instanceof ApiError && (err.status === 400 || err.status === 409 || err.status === 422)) {
        setError(err.status === 422 ? 'Adresse e-mail invalide.' : err.message)
      } else {
        setError('Serveur inaccessible. Réessayez plus tard.')
      }
    } finally {
      setSending(false)
    }
  }

  return { email, setEmail, website, setWebsite, accepted, setAccepted, sending, sent, error, canSubmit, emailInvalid, touchEmail, submit }
}
