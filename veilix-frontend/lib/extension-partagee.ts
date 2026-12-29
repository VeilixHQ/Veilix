const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'
const APPAREIL = 'veilix_extension'
const REPRISES_MS = [2000, 8000]

export function retenirExtension(id: unknown): void {
  if (!Number.isSafeInteger(id)) return
  try {
    window.localStorage.setItem(APPAREIL, String(id))
  } catch {
  }
}

function oublier(id: string): void {
  try {
    if (window.localStorage.getItem(APPAREIL) === id) window.localStorage.removeItem(APPAREIL)
  } catch {
  }
}

function fermer(id: string, keyId: string, essai = 0): void {
  const reprendre = () => {
    const attente = REPRISES_MS[essai]
    if (attente !== undefined) window.setTimeout(() => fermer(id, keyId, essai + 1), attente)
  }
  fetch(`${API_URL}/extension/devices/${id}`, { method: 'DELETE', keepalive: true, redirect: 'error', headers: { 'X-Veilix-Key-Id': keyId } }).then(reponse => {
    if (reponse.ok || reponse.status === 404) oublier(id)
    else if (reponse.status === 429 || reponse.status >= 500) reprendre()
  }, reprendre)
}

export function libererExtension(keyId: string): void {
  let id: string | null = null
  try {
    id = window.localStorage.getItem(APPAREIL)
  } catch {
  }
  if (id && /^\d+$/.test(id)) fermer(id, keyId)
}
