export type Navigateur = 'chromium' | 'firefox' | 'mobile' | 'autre'

export const LIEN_CHROME = process.env.NEXT_PUBLIC_EXTENSION_CHROME_URL || ''
export const LIEN_FIREFOX = process.env.NEXT_PUBLIC_EXTENSION_FIREFOX_URL || ''
export const ARCHIVE_CHROME = '/extension/veilix-chrome.zip'
export const PAGE_CONNEXION = '/extension/connexion'

const EXTENSION = 'veilix-extension'
const SITE = 'veilix-site'

export type MessageExtension =
  | { type: 'offer'; tokenHash: string; name: string }
  | { type: 'present'; connected: boolean }
  | { type: 'confirmed' }
  | { type: 'failed' }

export function lireNavigateur(): Navigateur {
  const agent = navigator.userAgent
  if (/Android|iPhone|iPad|iPod|Mobile/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return 'mobile'
  if (/Firefox\//.test(agent)) return 'firefox'
  return /Chrome\//.test(agent) ? 'chromium' : 'autre'
}

function lireMessage(valeur: unknown): MessageExtension | null {
  if (typeof valeur !== 'object' || valeur === null) return null
  const message = valeur as Record<string, unknown>
  if (message.from !== EXTENSION) return null
  if (message.type === 'offer') {
    const { tokenHash, name } = message
    if (typeof tokenHash !== 'string' || !/^[0-9a-f]{64}$/.test(tokenHash) || typeof name !== 'string') return null
    return { type: 'offer', tokenHash, name: name.trim().slice(0, 64) }
  }
  if (message.type === 'present') return { type: 'present', connected: message.connected === true }
  if (message.type === 'confirmed' || message.type === 'failed') return { type: message.type }
  return null
}

export function ecouterExtension(recevoir: (message: MessageExtension) => void): () => void {
  const lire = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const message = lireMessage(event.data)
    if (message) recevoir(message)
  }
  window.addEventListener('message', lire)
  prevenirExtension('ready')
  return () => window.removeEventListener('message', lire)
}

export function prevenirExtension(type: 'ready' | 'connected') {
  window.postMessage({ from: SITE, type }, window.location.origin)
}
