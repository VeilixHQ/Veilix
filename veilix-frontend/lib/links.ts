export type MarkdownLink = { href: string; internal: boolean }

const LINK_BASE = 'https://veilix.invalid'
const UNSAFE_CHARACTERS = /[\\\u0000- \u007f-\u009f]/

function parse(href: string, base?: string): URL | null {
  try {
    return new URL(href, base)
  } catch {
    return null
  }
}

function internalLink(href: string): MarkdownLink | null {
  if (!href.startsWith('/') || UNSAFE_CHARACTERS.test(href)) return null
  if (href.split(/[?#]/, 1)[0].includes('//')) return null
  const url = parse(href, LINK_BASE)
  if (!url || url.origin !== LINK_BASE || url.pathname.startsWith('//')) return null
  return { href, internal: true }
}

function externalLink(href: string): MarkdownLink | null {
  if (!href.startsWith('https://') || UNSAFE_CHARACTERS.test(href)) return null
  const url = parse(href)
  if (!url || url.protocol !== 'https:' || !url.hostname) return null
  return { href, internal: false }
}

export function markdownLink(href: string): MarkdownLink | null {
  return internalLink(href) ?? externalLink(href)
}
