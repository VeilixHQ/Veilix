export type Navigateur = 'chromium' | 'firefox' | 'mobile' | 'autre'

export const LIEN_CHROME = process.env.NEXT_PUBLIC_EXTENSION_CHROME_URL || ''
export const LIEN_FIREFOX = process.env.NEXT_PUBLIC_EXTENSION_FIREFOX_URL || ''
export const PAGE_CONNEXION = '/extension/connexion'

const EXTENSION = 'veilix-extension'
const SITE = 'veilix-site'
const RAPPEL_EPINGLE = 1500
const DELAI_OFFRE = 5000

export type MessageExtension =
  | { type: 'offer'; tokenHash: string; name: string }
  | { type: 'present'; connected: boolean; account: string | null }
  | { type: 'toolbar'; pinned: boolean | null }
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
  if (message.type === 'present') return { type: 'present', connected: message.connected === true, account: typeof message.account === 'string' ? message.account : null }
  if (message.type === 'toolbar') return { type: 'toolbar', pinned: typeof message.pinned === 'boolean' ? message.pinned : null }
  if (message.type === 'confirmed' || message.type === 'failed') return { type: message.type }
  return null
}

export function estEdge(): boolean {
  return /Edg\//.test(navigator.userAgent)
}

function recevoirMessages(recevoir: (message: MessageExtension) => void): () => void {
  const lire = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const message = lireMessage(event.data)
    if (message) recevoir(message)
  }
  window.addEventListener('message', lire)
  return () => window.removeEventListener('message', lire)
}

export function ecouterExtension(recevoir: (message: MessageExtension) => void): () => void {
  const oublier = recevoirMessages(recevoir)
  prevenirExtension('ready')
  return oublier
}

export function demanderOffre(): Promise<MessageExtension | null> {
  return new Promise(resolve => {
    const rendre = (message: MessageExtension | null) => {
      clearTimeout(delai)
      oublier()
      resolve(message)
    }
    const delai = setTimeout(() => rendre(null), DELAI_OFFRE)
    const oublier = recevoirMessages(message => { if (message.type === 'offer' || message.type === 'present') rendre(message) })
    prevenirExtension('ready')
  })
}

export function suivreEpingle(recevoir: (epinglee: boolean | null) => void): () => void {
  const demander = () => { if (document.visibilityState === 'visible') prevenirExtension('toolbar') }
  const oublier = recevoirMessages(message => { if (message.type === 'toolbar') recevoir(message.pinned) })
  const rappel = setInterval(demander, RAPPEL_EPINGLE)
  demander()
  return () => {
    clearInterval(rappel)
    oublier()
  }
}

export function prevenirExtension(type: 'ready' | 'connected' | 'toolbar') {
  window.postMessage({ from: SITE, type }, window.location.origin)
}
