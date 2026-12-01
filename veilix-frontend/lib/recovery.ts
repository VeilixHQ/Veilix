import { ApiError, RecoveryPayload, unlockRecovery } from './api'

const SEALED_PREFIX = 'vrk1:'
const WRAP_INFO = 'veilix-recovery-wrap-v1'
const SEAL_AAD = 'veilix-recovery-v1'
const PRF_LABEL = 'veilix-recovery-prf-v1'
const FILE_FORMAT = 'veilix-recovery'
const KEY_ID_PATTERN = /^[0-9a-f]{64}$/

export type RecoveryErrorCode = 'unsupported' | 'prf-unsupported' | 'cancelled' | 'not-found' | 'invalid-file' | 'corrupted'

export class RecoveryError extends Error {
  code: RecoveryErrorCode

  constructor(code: RecoveryErrorCode) {
    super(code)
    this.code = code
  }
}

type PrfOutputs = { enabled?: boolean; results?: { first?: ArrayBuffer | ArrayBufferView } }
type PrfExtensionResults = AuthenticationExtensionsClientOutputs & { prf?: PrfOutputs }

const encoder = new TextEncoder()

function toBytes(value: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
}

function buffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export function toBase64Url(value: ArrayBuffer | Uint8Array): string {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value)
  let binary = ''
  bytes.forEach(b => { binary += String.fromCharCode(b) })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  return Uint8Array.from(binary, c => c.charCodeAt(0))
}

function random(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length))
}

async function wrappingKey(secret: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', buffer(secret), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(WRAP_INFO) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function sealKeyId(secret: Uint8Array, keyId: string): Promise<string> {
  const nonce = random(12)
  const key = await wrappingKey(secret)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buffer(nonce), additionalData: encoder.encode(SEAL_AAD) }, key, encoder.encode(keyId))
  const out = new Uint8Array(nonce.length + ciphertext.byteLength)
  out.set(nonce)
  out.set(new Uint8Array(ciphertext), nonce.length)
  return SEALED_PREFIX + toBase64Url(out)
}

async function openKeyId(secret: Uint8Array, sealed: string): Promise<string> {
  if (!sealed.startsWith(SEALED_PREFIX)) throw new RecoveryError('corrupted')
  const raw = fromBase64Url(sealed.slice(SEALED_PREFIX.length))
  try {
    const key = await wrappingKey(secret)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buffer(raw.slice(0, 12)), additionalData: encoder.encode(SEAL_AAD) }, key, buffer(raw.slice(12)))
    const keyId = new TextDecoder().decode(plain)
    if (!KEY_ID_PATTERN.test(keyId)) throw new RecoveryError('corrupted')
    return keyId
  } catch (error) {
    if (error instanceof RecoveryError) throw error
    throw new RecoveryError('corrupted')
  }
}

async function fetchSealed(lookupId: string): Promise<string> {
  try {
    return (await unlockRecovery(lookupId)).sealed_secret
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) throw new RecoveryError('not-found')
    throw error
  }
}

export function passkeyAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined' && !!navigator.credentials
}

async function prfSalt(): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', encoder.encode(PRF_LABEL))
}

function asCancellation(error: unknown): never {
  if (error instanceof RecoveryError) throw error
  if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) throw new RecoveryError('cancelled')
  if (error instanceof DOMException && error.name === 'NotSupportedError') throw new RecoveryError('unsupported')
  throw error
}

async function evaluatePrf(allow?: ArrayBuffer): Promise<{ rawId: ArrayBuffer; output: Uint8Array }> {
  const salt = await prfSalt()
  let credential: Credential | null
  try {
    credential = await navigator.credentials.get({
      publicKey: {
        challenge: buffer(random(32)),
        rpId: window.location.hostname,
        userVerification: 'required',
        allowCredentials: allow ? [{ type: 'public-key', id: allow }] : [],
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })
  } catch (error) {
    asCancellation(error)
  }
  if (!(credential instanceof PublicKeyCredential)) throw new RecoveryError('cancelled')
  const first = (credential.getClientExtensionResults() as PrfExtensionResults).prf?.results?.first
  if (!first) throw new RecoveryError('prf-unsupported')
  return { rawId: credential.rawId, output: toBytes(first) }
}

export async function createPasskey(keyId: string, label: string): Promise<RecoveryPayload> {
  if (!passkeyAvailable()) throw new RecoveryError('unsupported')
  const salt = await prfSalt()
  let credential: Credential | null
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Veilix', id: window.location.hostname },
        user: { id: buffer(random(16)), name: label, displayName: label },
        challenge: buffer(random(32)),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })
  } catch (error) {
    asCancellation(error)
  }
  if (!(credential instanceof PublicKeyCredential)) throw new RecoveryError('cancelled')
  const prf = (credential.getClientExtensionResults() as PrfExtensionResults).prf
  if (!prf?.enabled && !prf?.results?.first) throw new RecoveryError('prf-unsupported')
  const output = prf.results?.first ? toBytes(prf.results.first) : (await evaluatePrf(credential.rawId)).output
  return { kind: 'passkey', lookup_id: toBase64Url(credential.rawId), sealed_secret: await sealKeyId(output, keyId), label }
}

export async function unlockWithPasskey(): Promise<string> {
  if (!passkeyAvailable()) throw new RecoveryError('unsupported')
  const { rawId, output } = await evaluatePrf()
  return openKeyId(output, await fetchSealed(toBase64Url(rawId)))
}

export async function createRecoveryFile(keyId: string, label: string): Promise<{ payload: RecoveryPayload; file: Blob; filename: string }> {
  const lookupId = toBase64Url(random(18))
  const secret = random(32)
  const payload: RecoveryPayload = { kind: 'file', lookup_id: lookupId, sealed_secret: await sealKeyId(secret, keyId), label }
  const created = new Date().toISOString()
  const content = {
    format: FILE_FORMAT,
    version: 1,
    created,
    id: lookupId,
    secret: toBase64Url(secret),
    help: 'Fichier de récupération Veilix. Importez-le sur https://veilix.fr/access?mode=restore. Gardez-le en lieu sûr : il donne accès à votre compte. Inutilisable si vous le révoquez dans Paramètres, Récupération.',
  }
  const file = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' })
  return { payload, file, filename: `veilix-recuperation-${created.slice(0, 10)}.json` }
}

export function saveFile(file: Blob, filename: string): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function unlockWithFile(file: File): Promise<string> {
  if (file.size > 16384) throw new RecoveryError('invalid-file')
  let data: { format?: unknown; id?: unknown; secret?: unknown }
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new RecoveryError('invalid-file')
  }
  if (data.format !== FILE_FORMAT || typeof data.id !== 'string' || typeof data.secret !== 'string') throw new RecoveryError('invalid-file')
  const secret = fromBase64Url(data.secret)
  if (secret.length !== 32) throw new RecoveryError('invalid-file')
  return openKeyId(secret, await fetchSealed(data.id))
}

export function recoveryErrorMessage(error: unknown, lang: 'fr' | 'en'): string {
  const code = error instanceof RecoveryError ? error.code : null
  const fr: Record<RecoveryErrorCode, string> = {
    'unsupported': 'Ce navigateur ne gère pas les passkeys. Utilisez plutôt le fichier de récupération.',
    'prf-unsupported': "Cette passkey ne permet pas le chiffrement nécessaire (extension PRF). Essayez un autre gestionnaire (iCloud, Google, Windows Hello récent, 1Password) ou le fichier de récupération.",
    'cancelled': 'Opération annulée.',
    'not-found': 'Aucun compte Veilix associé à ce moyen de récupération, ou il a été révoqué.',
    'invalid-file': "Ce fichier n'est pas un fichier de récupération Veilix valide.",
    'corrupted': 'Impossible de déchiffrer : le moyen de récupération ne correspond pas.',
  }
  const en: Record<RecoveryErrorCode, string> = {
    'unsupported': 'This browser does not support passkeys. Use the recovery file instead.',
    'prf-unsupported': 'This passkey cannot provide the required encryption (PRF extension). Try another manager (iCloud, Google, recent Windows Hello, 1Password) or the recovery file.',
    'cancelled': 'Cancelled.',
    'not-found': 'No Veilix account is linked to this recovery method, or it was revoked.',
    'invalid-file': 'This file is not a valid Veilix recovery file.',
    'corrupted': 'Could not decrypt: the recovery method does not match.',
  }
  if (code) return (lang === 'fr' ? fr : en)[code]
  return lang === 'fr' ? 'Serveur inaccessible. Réessayez plus tard.' : 'Server unreachable. Try again later.'
}
