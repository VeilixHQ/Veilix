import type { Lang } from '../lib/lang.ts'

const SYSTEMS: Record<string, string> = { mac: 'macOS', win: 'Windows', linux: 'Linux', cros: 'ChromeOS', android: 'Android', openbsd: 'OpenBSD' }

type Brands = { userAgentData?: { brands: { brand: string }[] } }

export function browserName(agent: string, brands: string[]): string {
  const known = brands.find(brand => /edge|brave|opera|vivaldi/i.test(brand))
  if (known) return known.replace('Microsoft ', '')
  if (/firefox\//i.test(agent)) return 'Firefox'
  if (/edg\//i.test(agent)) return 'Edge'
  if (brands.includes('Google Chrome')) return 'Chrome'
  return /chrome\//i.test(agent) && brands.length === 0 ? 'Chrome' : 'Chromium'
}

export async function deviceName(lang: Lang): Promise<string> {
  const browser = browserName(navigator.userAgent, ((navigator as Brands).userAgentData?.brands ?? []).map(item => item.brand))
  const system = SYSTEMS[(await chrome.runtime.getPlatformInfo()).os]
  return system ? `${browser} ${lang === 'fr' ? 'sur' : 'on'} ${system}` : browser
}
