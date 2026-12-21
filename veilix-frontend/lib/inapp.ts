import { useSyncExternalStore } from 'react'

const IN_APP = /\b(FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Line\/|Snapchat|musical_ly|BytedanceWebview|TikTok|Twitter|Pinterest|GSA\/|MicroMessenger|WhatsApp)\b/i

export function inAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  return IN_APP.test(navigator.userAgent)
}

const noop = () => () => {}

export function useInAppBrowser(): boolean {
  return useSyncExternalStore(noop, inAppBrowser, () => false)
}
