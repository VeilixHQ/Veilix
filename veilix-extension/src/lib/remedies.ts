import { SITE_URL } from './config.ts'
import type { Texts } from './texts.ts'
import type { ErrorCode } from './types.ts'

type Remedy = { label: string; href: string }

export function remedyFor(code: ErrorCode, t: Texts): Remedy | null {
  switch (code) {
    case 'device-limit': return { label: t.options.devices, href: `${SITE_URL}/settings?onglet=securite` }
    case 'payment':
    case 'credits':
    case 'quota-pro': return { label: t.popup.plans, href: `${SITE_URL}${t.pages.plans}` }
    case 'destination':
    case 'destination-limit': return { label: t.options.inboxes, href: `${SITE_URL}/settings?onglet=boites` }
    case 'suspended': return { label: t.popup.dashboard, href: `${SITE_URL}/dashboard` }
    case 'refused': return { label: t.options.contact, href: `${SITE_URL}${t.pages.contact}` }
    default: return null
  }
}

export const LASTING: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['device-limit', 'payment', 'credits', 'quota-pro', 'quota', 'destination', 'destination-limit', 'suspended', 'rate', 'permission', 'site', 'gone', 'refused', 'late', 'domain'])
