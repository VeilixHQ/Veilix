type TokenName = 'retrait' | 'inscription'

const captured = new Map<string, string>()

export function readLinkToken(name: TokenName, page: string) {
  const key = `${page}:${name}`
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const query = new URLSearchParams(window.location.search)
  const fresh = fragment.get(name) ?? query.get(name)
  if (fresh) {
    captured.set(key, fresh)
    fragment.delete(name)
    query.delete(name)
    const rest = `${query.size ? `?${query}` : ''}${fragment.size ? `#${fragment}` : ''}`
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest}`)
  }
  return captured.get(key) ?? null
}
