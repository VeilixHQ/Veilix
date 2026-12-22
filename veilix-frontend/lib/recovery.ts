import { ApiError, PasskeyAssertion, RecoveryPayload, getRecoveryChallenge, unlockRecovery } from './api'
import { publicKeyFromAttestation } from './cose'

const SEALED_PREFIX = 'vrk1:'
const WRAP_INFO = 'veilix-recovery-wrap-v1'
const SEAL_AAD = 'veilix-recovery-v1'
const PRF_LABEL = 'veilix-recovery-prf-v1'
const FILE_FORMAT = 'veilix-recovery'
const KEY_ID_PATTERN = /^[0-9a-f]{64}$/
const CONFIGURED_RP_ID = process.env.NEXT_PUBLIC_WEBAUTHN_RP_ID?.trim().toLowerCase() || ''
const PUBLIC_KEY_ALGORITHMS = [-7, -8, -257]

export type RecoveryErrorCode = 'unsupported' | 'prf-unsupported' | 'prf-restore' | 'key-unsupported' | 'authenticator' | 'origin' | 'cancelled' | 'not-found' | 'invalid-file' | 'corrupted' | 'verification' | 'expired'

export class RecoveryError extends Error {
  code: RecoveryErrorCode

  constructor(code: RecoveryErrorCode) {
    super(code)
    this.code = code
  }
}

export class PasskeyFinishRequired extends Error {
  finish: () => Promise<RecoveryPayload>

  constructor(finish: () => Promise<RecoveryPayload>) {
    super('finish-required')
    this.finish = finish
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

async function fetchSealed(lookupId: string, assertion?: PasskeyAssertion): Promise<string> {
  try {
    return (await unlockRecovery(lookupId, assertion)).sealed_secret
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.message === 'RECOVERY_UNKNOWN') throw new RecoveryError('not-found')
    if (error instanceof ApiError && error.status === 422) throw new RecoveryError(assertion ? 'verification' : 'invalid-file')
    if (error instanceof ApiError && error.status === 401) throw new RecoveryError('verification')
    if (error instanceof ApiError && error.status === 410) throw new RecoveryError('expired')
    throw error
  }
}

export function relyingPartyId(): string {
  return CONFIGURED_RP_ID || window.location.hostname
}

export function passkeyAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined' && !!navigator.credentials
}

let saltPromise: Promise<ArrayBuffer> | null = null

function prfSalt(): Promise<ArrayBuffer> {
  saltPromise ??= crypto.subtle.digest('SHA-256', encoder.encode(PRF_LABEL))
  return saltPromise
}

type CapabilityReader = { getClientCapabilities?: () => Promise<Record<string, boolean | undefined>> }
let prfPromise: Promise<boolean | null> | null = null

export function prfSupport(): Promise<boolean | null> {
  if (!passkeyAvailable()) return Promise.resolve(false)
  prfPromise ??= (async () => {
    try {
      const reader = window.PublicKeyCredential as unknown as CapabilityReader
      if (typeof reader.getClientCapabilities !== 'function') return null
      const value = (await reader.getClientCapabilities())['extension:prf']
      return typeof value === 'boolean' ? value : null
    } catch {
      return null
    }
  })()
  return prfPromise
}

type UnknownSignaler = { signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void> }

export function forgetPasskey(credentialId: string | null | undefined): void {
  if (!credentialId || !passkeyAvailable()) return
  try {
    const signaler = window.PublicKeyCredential as unknown as UnknownSignaler
    if (typeof signaler.signalUnknownCredential !== 'function') return
    void signaler.signalUnknownCredential({ rpId: relyingPartyId(), credentialId }).catch(() => {})
  } catch {
  }
}

export function discardRecovery(payload: RecoveryPayload | null | undefined): void {
  if (payload?.kind === 'passkey') forgetPasskey(payload.lookup_id)
}

export function passkeyLabel(locale: string, now = new Date()): string {
  const day = now.toLocaleDateString(locale)
  const time = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return `Veilix · ${day} ${time}`
}

function asCancellation(error: unknown): never {
  if (error instanceof RecoveryError) throw error
  if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) throw new RecoveryError('cancelled')
  if (error instanceof DOMException && error.name === 'NotSupportedError') throw new RecoveryError('unsupported')
  if (error instanceof DOMException && error.name === 'ConstraintError') throw new RecoveryError('authenticator')
  if (error instanceof DOMException && error.name === 'SecurityError') throw new RecoveryError('origin')
  throw error
}

type PrfAssertion = { rawId: ArrayBuffer; output: Uint8Array; assertion: PasskeyAssertion }

async function evaluatePrf(challenge: Uint8Array, allow?: { id: ArrayBuffer; transports?: AuthenticatorTransport[] }, missing: RecoveryErrorCode = 'prf-unsupported'): Promise<PrfAssertion> {
  const salt = await prfSalt()
  let credential: Credential | null
  try {
    credential = await navigator.credentials.get({
      publicKey: {
        challenge: buffer(challenge),
        rpId: relyingPartyId(),
        userVerification: 'required',
        allowCredentials: allow ? [{ type: 'public-key', id: allow.id, ...(allow.transports?.length ? { transports: allow.transports } : {}) }] : [],
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })
  } catch (error) {
    asCancellation(error)
  }
  if (!(credential instanceof PublicKeyCredential)) throw new RecoveryError('cancelled')
  const first = (credential.getClientExtensionResults() as PrfExtensionResults).prf?.results?.first
  if (!first) throw new RecoveryError(missing)
  const response = credential.response as AuthenticatorAssertionResponse
  return {
    rawId: credential.rawId,
    output: toBytes(first),
    assertion: {
      client_data_json: toBase64Url(response.clientDataJSON),
      authenticator_data: toBase64Url(response.authenticatorData),
      signature: toBase64Url(response.signature),
    },
  }
}

function credentialPublicKey(attestation: AuthenticatorAttestationResponse): { publicKey: ArrayBuffer | Uint8Array; algorithm: number } {
  let publicKey: ArrayBuffer | null = null
  let algorithm: number | null = null
  try {
    publicKey = typeof attestation.getPublicKey === 'function' ? attestation.getPublicKey() : null
    algorithm = typeof attestation.getPublicKeyAlgorithm === 'function' ? attestation.getPublicKeyAlgorithm() : null
  } catch {
    publicKey = null
  }
  if (publicKey && algorithm !== null && PUBLIC_KEY_ALGORITHMS.includes(algorithm)) return { publicKey, algorithm }
  try {
    const parsed = publicKeyFromAttestation(attestation.attestationObject)
    if (PUBLIC_KEY_ALGORITHMS.includes(parsed.algorithm)) return parsed
  } catch {}
  throw new RecoveryError('key-unsupported')
}

function transportsOf(attestation: AuthenticatorAttestationResponse): AuthenticatorTransport[] {
  try {
    return typeof attestation.getTransports === 'function' ? (attestation.getTransports() as AuthenticatorTransport[]) : []
  } catch {
    return []
  }
}

export async function createPasskey(keyId: string, label: string): Promise<RecoveryPayload> {
  if (!passkeyAvailable()) throw new RecoveryError('unsupported')
  if ((await prfSupport()) === false) throw new RecoveryError('prf-unsupported')
  const salt = await prfSalt()
  let credential: Credential | null
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Veilix', id: relyingPartyId() },
        user: { id: buffer(random(16)), name: label, displayName: label },
        challenge: buffer(random(32)),
        pubKeyCredParams: PUBLIC_KEY_ALGORITHMS.map(alg => ({ type: 'public-key' as const, alg })),
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })
  } catch (error) {
    asCancellation(error)
  }
  if (!(credential instanceof PublicKeyCredential)) throw new RecoveryError('cancelled')
  const lookupId = toBase64Url(credential.rawId)
  const prf = (credential.getClientExtensionResults() as PrfExtensionResults).prf
  if (!prf?.enabled && !prf?.results?.first) {
    forgetPasskey(lookupId)
    throw new RecoveryError('prf-unsupported')
  }
  const attestation = credential.response as AuthenticatorAttestationResponse
  let key: { publicKey: ArrayBuffer | Uint8Array; algorithm: number }
  try {
    key = credentialPublicKey(attestation)
  } catch (error) {
    forgetPasskey(lookupId)
    throw error
  }
  const payload = async (output: Uint8Array): Promise<RecoveryPayload> => ({
    kind: 'passkey',
    lookup_id: lookupId,
    sealed_secret: await sealKeyId(output, keyId),
    label,
    public_key: toBase64Url(key.publicKey),
    public_key_alg: key.algorithm,
  })
  if (prf.results?.first) return payload(toBytes(prf.results.first))
  const allow = { id: credential.rawId, transports: transportsOf(attestation) }
  const finish = async () => {
    try {
      return await payload((await evaluatePrf(random(32), allow)).output)
    } catch (error) {
      if (error instanceof RecoveryError && error.code === 'prf-unsupported') forgetPasskey(lookupId)
      throw error
    }
  }
  try {
    return await finish()
  } catch (error) {
    if (error instanceof RecoveryError && error.code === 'cancelled') throw new PasskeyFinishRequired(finish)
    throw error
  }
}

const CHALLENGE_MARGIN_MS = 30_000
let preparedChallenge: { value: string; expiresAt: number } | null = null
let pendingChallenge: Promise<void> | null = null

export function prepareRecoveryChallenge(): Promise<void> {
  if (preparedChallenge && preparedChallenge.expiresAt - Date.now() > CHALLENGE_MARGIN_MS) return Promise.resolve()
  pendingChallenge ??= getRecoveryChallenge()
    .then(({ challenge, expires_in }) => { preparedChallenge = { value: challenge, expiresAt: Date.now() + expires_in * 1000 } })
    .catch(() => {})
    .finally(() => { pendingChallenge = null })
  return pendingChallenge
}

function takeChallenge(): string | null {
  const prepared = preparedChallenge
  preparedChallenge = null
  return prepared && prepared.expiresAt - Date.now() > CHALLENGE_MARGIN_MS ? prepared.value : null
}

export async function unlockWithPasskey(): Promise<string> {
  if (!passkeyAvailable()) throw new RecoveryError('unsupported')
  try {
    const challenge = takeChallenge() ?? (await getRecoveryChallenge()).challenge
    const { rawId, output, assertion } = await evaluatePrf(fromBase64Url(challenge), undefined, 'prf-restore')
    const lookupId = toBase64Url(rawId)
    try {
      return await openKeyId(output, await fetchSealed(lookupId, assertion))
    } catch (error) {
      if (error instanceof RecoveryError && error.code === 'not-found') forgetPasskey(lookupId)
      throw error
    }
  } catch (error) {
    void prepareRecoveryChallenge()
    throw error
  }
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
    help: 'Fichier de récupération Veilix. Importez-le sur https://veilix.fr/access?mode=restore. Gardez-le en lieu sûr\u00a0: il donne accès à votre compte. Inutilisable si vous le révoquez dans Paramètres, Sécurité et accès.',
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
    'prf-restore': 'Ce navigateur ne transmet pas le secret de chiffrement de la passkey (extension PRF). Réessayez depuis le navigateur où vous l’avez créée, ou utilisez votre fichier de récupération ou votre phrase de 12 mots.',
    'authenticator': 'Ce gestionnaire ou cette clé de sécurité ne peut pas créer de passkey Veilix (déverrouillage par code ou biométrie requis). Essayez un autre gestionnaire ou le fichier de récupération.',
    'origin': 'Le navigateur a refusé la passkey pour ce site. Vérifiez que l’adresse est bien veilix.fr, puis réessayez.',
    'cancelled': 'Opération annulée, ou aucune passkey Veilix n’est disponible sur cet appareil.',
    'not-found': 'Aucun compte Veilix associé à ce moyen de récupération, ou il a été révoqué.',
    'invalid-file': "Ce fichier n’est pas un fichier de récupération Veilix valide.",
    'corrupted': 'Impossible de déchiffrer\u00a0: le moyen de récupération ne correspond pas.',
    'key-unsupported': "Ce gestionnaire de passkeys ne fournit pas la clé publique dont Veilix a besoin. Essayez un autre gestionnaire ou le fichier de récupération.",
    'verification': 'Veilix n’a pas pu vérifier cette passkey. Réessayez, ou utilisez votre fichier de récupération ou votre phrase de 12 mots.',
    'expired': 'Cette passkey a expiré\u00a0: elle date d’avant la vérification par le serveur et n’ouvre plus votre compte. Utilisez votre fichier de récupération ou votre phrase de 12 mots, puis ajoutez une nouvelle passkey.',
  }
  const en: Record<RecoveryErrorCode, string> = {
    'unsupported': 'This browser does not support passkeys. Use the recovery file instead.',
    'prf-unsupported': 'This passkey cannot provide the required encryption (PRF extension). Try another manager (iCloud, Google, recent Windows Hello, 1Password) or the recovery file.',
    'prf-restore': 'This browser does not pass on the passkey encryption secret (PRF extension). Try again from the browser where you created it, or use your recovery file or your 12-word phrase.',
    'authenticator': 'This manager or security key cannot create a Veilix passkey (PIN or biometric unlock required). Try another manager or the recovery file.',
    'origin': 'The browser refused the passkey for this site. Check that the address is veilix.fr, then try again.',
    'cancelled': 'Cancelled, or no Veilix passkey is available on this device.',
    'not-found': 'No Veilix account is linked to this recovery method, or it was revoked.',
    'invalid-file': 'This file is not a valid Veilix recovery file.',
    'corrupted': 'Could not decrypt: the recovery method does not match.',
    'key-unsupported': 'This passkey manager does not provide the public key Veilix needs. Try another manager or the recovery file.',
    'verification': 'Veilix could not verify this passkey. Try again, or use your recovery file or your 12-word phrase.',
    'expired': 'This passkey has expired: it predates server-side verification and no longer opens your account. Use your recovery file or your 12-word phrase, then add a new passkey.',
  }
  if (code) return (lang === 'fr' ? fr : en)[code]
  if (error instanceof ApiError && error.status === 429) return lang === 'fr' ? 'Trop de tentatives depuis ce réseau. Patientez une minute puis réessayez.' : 'Too many attempts from this network. Wait a minute, then try again.'
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) return lang === 'fr' ? 'Le serveur met trop de temps à répondre. Vérifiez votre connexion puis réessayez.' : 'The server is taking too long to respond. Check your connection, then try again.'
  return lang === 'fr' ? 'Serveur inaccessible. Réessayez plus tard.' : 'Server unreachable. Try again later.'
}
