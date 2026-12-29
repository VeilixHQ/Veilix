const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'
const APPAREIL = 'veilix_extension'

export function retenirExtension(id: unknown): void {
  if (!Number.isSafeInteger(id)) return
  try {
    window.localStorage.setItem(APPAREIL, String(id))
  } catch {
  }
}

export function libererExtension(keyId: string): void {
  let id: string | null = null
  try {
    id = window.localStorage.getItem(APPAREIL)
  } catch {
  }
  if (!id || !/^\d+$/.test(id)) return
  fetch(`${API_URL}/extension/devices/${id}`, { method: 'DELETE', keepalive: true, redirect: 'error', headers: { 'X-Veilix-Key-Id': keyId } }).then(
    reponse => { if (reponse.ok && window.localStorage.getItem(APPAREIL) === id) window.localStorage.removeItem(APPAREIL) },
  ).catch(() => {})
}
