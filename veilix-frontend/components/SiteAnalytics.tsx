'use client'
import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next'

const PRIVATE_PATHS = ['/access', '/dashboard', '/settings', '/admin', '/confirm', '/action']

function isPrivate(pathname: string) {
  return PRIVATE_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`))
}

function sanitize(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url)
  if (isPrivate(url.pathname)) return null
  const kept = new URLSearchParams()
  url.searchParams.forEach((value, key) => {
    if (key.startsWith('utm_')) kept.set(key, value)
  })
  url.search = kept.toString()
  url.hash = ''
  return { ...event, url: url.toString() }
}

export function SiteAnalytics() {
  return <Analytics beforeSend={sanitize} />
}
