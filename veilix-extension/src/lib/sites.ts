const LABEL = /^[a-z0-9_-]+$/

export function hostOf(url: string | undefined | null): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return normalizeHost(parsed.hostname)
  } catch {
    return null
  }
}

export function exposed(url: string | undefined): boolean {
  return url?.toLowerCase().startsWith('http:') ?? false
}

export function normalizeHost(value: string): string | null {
  const host = value.trim().toLowerCase().replace(/\.$/, '')
  if (host.length > 253) return null
  const parts = host.split('.')
  if (parts.length < 2 || !parts.every(part => LABEL.test(part))) return null
  if (/^\d+$/.test(parts[parts.length - 1] ?? '')) return null
  return host
}

export function hostFromInput(value: string): string | null {
  const text = value.trim()
  if (!text) return null
  return hostOf(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
}

export function belongsTo(host: string, site: string): boolean {
  return host === site || host.endsWith(`.${site}`)
}

export function displaySite(host: string, sites: string[] = []): string {
  return sites.find(site => belongsTo(host, site)) ?? host.replace(/^www\./, '')
}
