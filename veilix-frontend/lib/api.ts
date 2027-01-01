import { getIdentity } from './crypto'
import { getChannel } from './channel'
import { retenirExtension } from './extension-partagee'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000'


export async function checkAuth(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const identity = await getIdentity()
  return identity !== null
}


async function authHeaders(): Promise<Record<string, string>> {
  const identity = await getIdentity()
  if (!identity) return {}
  return { 'X-Veilix-Key-Id': identity.keyId }
}

const REQUEST_TIMEOUT_MS = 20_000

const WITHDRAWAL_TIMEOUT_MS = 90_000
const ACCOUNT_DELETION_TIMEOUT_MS = 90_000
const PLAN_CHANGE_TIMEOUT_MS = 60000

export function requestSignal(signal?: AbortSignal | null, timeoutMs = REQUEST_TIMEOUT_MS): AbortSignal | undefined {
  if (typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') return signal ?? undefined
  const timeout = AbortSignal.timeout(timeoutMs)
  if (!signal) return timeout
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal
}

export class RevokedKeyError extends Error {
  constructor() {
    super('Clé invalide ou révoquée')
  }
}

async function fetchWithAuth(url: string, options: RequestInit = {}, timeoutMs?: number, keyId?: string) {
  const headers = keyId ? { 'X-Veilix-Key-Id': keyId } : await authHeaders()
  if (!headers['X-Veilix-Key-Id']) {
    throw new Error('Aucune identité locale')
  }
  const res = await fetch(`${API_URL}${url}`, {
    ...options,
    signal: requestSignal(options.signal, timeoutMs),
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
      ...options.headers,
    },
  })
  if (res.status === 401) {
    throw new RevokedKeyError()
  }
  return res
}


export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function errorDetail(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json()
    return typeof data?.detail === 'string' ? data.detail : fallback
  } catch {
    return fallback
  }
}

export type BetaPhase = 'private' | 'public'

export async function checkAccessCode(accessCode: string): Promise<{ valid: boolean; phase: BetaPhase | null; needs_contact: boolean }> {
  const res = await fetch(`${API_URL}/key/check-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ access_code: accessCode }),
  })
  if (!res.ok) {
    throw new ApiError(res.status, await errorDetail(res, 'Vérification du code impossible'))
  }
  return res.json()
}

export type RecoveryKind = 'passkey' | 'file'
export type RecoveryPayload = { kind: RecoveryKind; lookup_id: string; sealed_secret: string; label?: string | null; public_key?: string; public_key_alg?: number }
export type RecoveryMethod = { id: number; kind: RecoveryKind; label: string | null; created_at: string; last_used_at: string | null; needs_renewal?: boolean; renewal_deadline?: string | null }
export type PasskeyAssertion = { client_data_json: string; authenticator_data: string; signature: string }

export async function registerKey(keyId: string, accessCode: string | null, contactEmail?: string, recovery?: RecoveryPayload | null, additionalRecovery?: RecoveryPayload | null): Promise<{ recovery_saved?: boolean | null }> {
  const res = await fetch(`${API_URL}/key/register`, {
    method: 'POST',
    redirect: 'error',
    signal: requestSignal(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key_id: keyId, access_code: accessCode || null, contact_email: contactEmail || null, accept_terms: true, channel: getChannel(), recovery: recovery || null, additional_recovery: additionalRecovery || null }),
  })
  if (!res.ok) {
    throw new ApiError(res.status, await errorDetail(res, 'Enregistrement de la clé impossible'))
  }
  return res.json()
}


export async function verifyKey(keyId: string) {
  const res = await fetch(`${API_URL}/key/verify`, {
    method: 'POST',
    redirect: 'error',
    signal: requestSignal(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key_id: keyId }),
  })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, `HTTP ${res.status}`))
  return res.json()
}

export type Account = {
  plan: string
  status: string
  credits: number
  aliases_used: number
  alias_quota: number | null
  destinations_used?: number
  destination_limit?: number | null
  created_at: string | null
  badges: { id: 'pionnier' | 'eclaireur' | 'fondateur'; number: number | null }[]
  custom_domains_available?: boolean
}

export async function getAccount(): Promise<Account> {
  const res = await fetchWithAuth('/key/me')
  if (!res.ok) {
    throw new ApiError(res.status, await errorDetail(res, 'Compte indisponible'))
  }
  return res.json()
}

export async function getAliases() {
  const res = await fetchWithAuth('/alias')
  return res.json()
}

export async function createAlias(label: string, options: { destination_id?: string | null; domain_id?: number | null; local_part?: string; short?: boolean } = {}) {
  const body: Record<string, unknown> = { label: label || null }
  if (options.destination_id) body.destination_id = options.destination_id
  if (options.domain_id) body.domain_id = options.domain_id
  if (options.domain_id && options.local_part) body.local_part = options.local_part
  else if (options.short) body.short = true
  const res = await fetchWithAuth('/alias', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return res.json()
}

export async function updateAliasNote(id: number, label: string) {
  return jsonOrThrow(await fetchWithAuth(`/alias/${id}`, { method: 'PATCH', body: JSON.stringify({ label }) }), 'Enregistrement impossible')
}

export async function disableAlias(id: number) {
  const res = await fetchWithAuth(`/alias/${id}/disable`, { method: 'PATCH' })
  return res.json()
}

export async function enableAlias(id: number) {
  const res = await fetchWithAuth(`/alias/${id}/enable`, { method: 'PATCH' })
  return res.json()
}

export async function resendConfirmation(id: number) {
  const res = await fetchWithAuth(`/alias/${id}/resend-confirmation`, { method: 'POST' })
  return res.json()
}

export type Mailbox = { id: string; email: string; verified: boolean; is_default: boolean; aliases: number; created_at: string | null }

export async function getMailboxes(): Promise<Mailbox[]> {
  return jsonOrThrow(await fetchWithAuth('/destinations'), 'Boîtes indisponibles')
}

export async function addMailbox(email: string): Promise<Mailbox[]> {
  return jsonOrThrow(await fetchWithAuth('/destinations', { method: 'POST', body: JSON.stringify({ email }) }), 'Ajout impossible')
}

export async function setDefaultMailbox(id: string): Promise<Mailbox[]> {
  return jsonOrThrow(await fetchWithAuth(`/destinations/${id}/default`, { method: 'POST' }), 'Action impossible')
}

export async function resendMailbox(id: string): Promise<void> {
  await jsonOrThrow(await fetchWithAuth(`/destinations/${id}/resend`, { method: 'POST' }), 'Envoi impossible')
}

export async function removeMailbox(id: string): Promise<Mailbox[]> {
  return jsonOrThrow(await fetchWithAuth(`/destinations/${id}`, { method: 'DELETE' }), 'Retrait impossible')
}

export async function moveMailboxAliases(id: string, to: string): Promise<Mailbox[]> {
  return jsonOrThrow(await fetchWithAuth(`/destinations/${id}/move`, { method: 'POST', body: JSON.stringify({ to }) }), 'Déplacement impossible')
}

export async function moveAlias(id: number, destination_id: string): Promise<{ destination_email: string; status: string }> {
  return jsonOrThrow(await fetchWithAuth(`/alias/${id}/destination`, { method: 'PATCH', body: JSON.stringify({ destination_id }) }), 'Déplacement impossible')
}

export async function exportAccount(): Promise<unknown> {
  return jsonOrThrow(await fetchWithAuth('/account/export'), "Export impossible")
}

export type EmailAction = { kind: 'off' | 'block' | 'undo'; alias_email: string; sender: string | null; done: boolean; count?: number; destination?: string }

async function emailAction(path: 'preview' | 'apply', token: string): Promise<EmailAction> {
  const res = await fetch(`${API_URL}/action/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
  return jsonOrThrow(res, 'Lien invalide')
}

export const previewEmailAction = (token: string) => emailAction('preview', token)
export const applyEmailAction = (token: string) => emailAction('apply', token)

export async function confirmDestination(token: string): Promise<boolean> {
  const res = await fetch(`${API_URL}/destination/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
  return res.ok
}

export async function deleteAlias(id: number) {
  const res = await fetchWithAuth(`/alias/${id}`, { method: 'DELETE' })
  return res.json()
}

type PhaseDates = { open: boolean; opens_at: string | null; signups_close_at: string | null; ends_at: string | null }

export type BetaPublicStatus = {
  private: PhaseDates
  public: PhaseDates
  launch_at: string | null
  public_beta_at: string | null
  stage: 'closed' | 'public_beta' | 'launched'
  signup_open: boolean
}

export async function getBetaStatus(): Promise<BetaPublicStatus> {
  const res = await fetch(`${API_URL}/beta/status`, { signal: requestSignal() })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Statut de la bêta indisponible'))
  return res.json()
}

export async function joinBeta(email: string, invitation: string | null, website: string) {
  const res = await fetch(`${API_URL}/beta/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, consent: true, invitation, website: website || null, channel: getChannel() }),
  })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Inscription impossible'))
  return res.json()
}

async function postToList(path: string, body: object, fallback: string) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, fallback))
  return res.json()
}

export function joinLaunchList(email: string, website: string) {
  return postToList('/launch/signup', { email, consent: true, website: website || null, channel: getChannel() }, 'Inscription impossible')
}

export function confirmLaunchList(token: string) {
  return postToList('/launch/confirm', { token }, 'Confirmation impossible')
}

export function leaveLaunchList(token: string) {
  return postToList('/launch/leave', { token }, 'Désinscription impossible')
}

export function joinInterestList(email: string, website: string) {
  return postToList('/interest/signup', { email, consent: true, website: website || null }, 'Inscription impossible')
}

export function confirmInterestList(token: string) {
  return postToList('/interest/confirm', { token }, 'Confirmation impossible')
}

export function leaveInterestList(token: string) {
  return postToList('/interest/leave', { token }, 'Désinscription impossible')
}

export type BetaKeyStatus = {
  phase: BetaPhase | null
  ends_at: string | null
  feedback_due_at: string | null
  overdue: boolean
  reminded: boolean
  final_window: boolean
  final_sent: boolean
  suspended_for_feedback: boolean
  feedback_count: number
}

export type BetaFeedback = {
  features_tried: string[]
  alias_lifecycle: 'oui' | 'partiel' | 'non'
  forwarding_ok: 'oui' | 'partiel' | 'non' | 'pas_teste'
  problem: string
  unclear: string
  recommend: number
  recommend_why: string
}

export async function getMyBetaStatus(): Promise<BetaKeyStatus> {
  const res = await fetchWithAuth('/beta/me')
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Statut bêta indisponible'))
  return res.json()
}

export async function sendBetaFeedback(feedback: BetaFeedback): Promise<BetaKeyStatus> {
  const res = await fetchWithAuth('/beta/feedback', { method: 'POST', body: JSON.stringify(feedback) })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Envoi du retour impossible'))
  return res.json()
}

export async function deleteMyAccount(keyId: string): Promise<void> {
  const res = await fetchWithAuth('/key/me', { method: 'DELETE' }, ACCOUNT_DELETION_TIMEOUT_MS, keyId)
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Suppression impossible'))
}

async function adminRequest(path: string, method: 'GET' | 'POST' = 'GET') {
  const res = await fetchWithAuth(`/admin/beta${path}`, { method })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Action refusée'))
  return res.json()
}

export type BillingPlan = 'pro' | 'pack'
export type BillingInterval = 'monthly' | 'yearly'
export type BillingStatus = { open: boolean; subscription_status: string | null; period_end: string | null; can_manage: boolean; publishable_key?: string | null }

async function billingRequest<T>(path: string, method: 'GET' | 'POST', body?: unknown, options: RequestInit = {}, timeoutMs?: number, keyId?: string): Promise<T> {
  const res = await fetchWithAuth(`/billing${path}`, { ...options, method, body: body === undefined ? undefined : JSON.stringify(body) }, timeoutMs, keyId)
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Paiement indisponible pour le moment'))
  return res.json()
}

export type OffreStripe = { id: 'pro-mensuel' | 'pro-annuel' | 'pack'; plan: BillingPlan; interval: BillingInterval; amount: number; currency: string }
export type OffresStripe = { open: boolean; custom_domains: boolean; pack: PackAvailability; offers: OffreStripe[] }
export type EtatSession = { status: 'open' | 'complete' | 'expired'; access: boolean; subscription_status: string | null; closed?: 'sold_out' | 'trial_used' | 'ended' | null }

export type ChangementOffre = {
  current: OffreStripe['id'] | null
  target: 'pack' | 'pro-annuel' | null
  scheduled: boolean
  blocked: 'settle' | 'sold_out' | null
  price: number
  credit: number
  due: number
  currency: string
  effective_on: string | null
  next_charge_on: string | null
  ends_trial: boolean
  resumes: boolean
  seat: number | null
}
export type ResultatChangement = { status: 'done' | 'action' | 'pending' | 'refused' | 'sold_out'; client_secret: string | null; publishable_key: string | null }

export type EtatRetractation = { eligible: boolean; reason: 'none' | 'ended' | 'expired' | 'received' | null; offer: OffreStripe['id'] | null; subscribed_on: string | null; last_day: string | null; refundable: number; currency: string | null }
export type DeclarationRetractation = { name: string; email: string }
export type DemandeRetractation = DeclarationRetractation & { payment_email: string; offer: OffreStripe['id']; subscribed_on: string }
export type ResultatRetractation = { status: 'done' | 'received'; submitted_at: string; refunded: number; currency: string; receipt_sent: boolean }

export async function getOffres(): Promise<OffresStripe> {
  const res = await fetch(`${API_URL}/billing/offres`, { cache: 'no-store' })
  if (!res.ok) throw new ApiError(res.status, 'Offres indisponibles')
  return res.json()
}

async function demanderRetractation(demande: DemandeRetractation): Promise<ResultatRetractation> {
  const res = await fetch(`${API_URL}/billing/retractation/demande`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(demande),
    signal: requestSignal(null, WITHDRAWAL_TIMEOUT_MS),
  })
  if (!res.ok) throw new ApiError(res.status, 'Demande non envoyée')
  return res.json()
}

export type ContratAResilier = { state: 'active' | 'ending' | 'ended'; reference: string; offer: OffreStripe['id'] | null; ends_on: string | null; payment_pending: boolean }
export type DemandeResiliation = { name: string; payment_email: string; reference: string }

async function resiliationRequest<T>(chemin: string, corps: unknown): Promise<T> {
  const res = await fetch(`${API_URL}/billing/resiliation${chemin}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
    signal: requestSignal(null, WITHDRAWAL_TIMEOUT_MS),
  })
  return jsonOrThrow<T>(res, 'Demande non envoyée')
}

export const resiliation = {
  demander: (demande: DemandeResiliation) => resiliationRequest<{ status: 'received' }>('/demande', demande),
  apercu: (token: string) => resiliationRequest<ContratAResilier>('/apercu', { token }),
  confirmer: (token: string) => resiliationRequest<ContratAResilier>('', { token }),
}

export const billing = {
  status: () => billingRequest<BillingStatus>('/status', 'GET'),
  checkout: (plan: BillingPlan, interval: BillingInterval, lang: 'fr' | 'en' = 'fr', renew = false) => billingRequest<{ client_secret: string; publishable_key: string }>('/checkout', 'POST', { plan, interval, lang, ...(renew ? { renew } : {}) }),
  prepare: (plan: BillingPlan, interval: BillingInterval, lang: 'fr' | 'en') => billingRequest<unknown>('/checkout', 'POST', { plan, interval, lang }, { keepalive: true }).then(() => undefined, () => undefined),
  session: (id: string) => billingRequest<EtatSession>(`/session/${encodeURIComponent(id)}`, 'GET'),
  portal: (cancel = false) => billingRequest<{ url: string }>('/portal', 'POST', cancel ? { cancel } : undefined),
  changement: () => billingRequest<ChangementOffre>('/changement', 'GET'),
  changer: (target: 'pack' | 'pro-annuel', amount: number) => billingRequest<ResultatChangement>('/changement', 'POST', { target, amount }, {}, PLAN_CHANGE_TIMEOUT_MS),
  retractation: (keyId?: string) => billingRequest<EtatRetractation>('/retractation', 'GET', undefined, {}, WITHDRAWAL_TIMEOUT_MS, keyId),
  seRetracter: (declaration: DeclarationRetractation, keyId?: string) => billingRequest<ResultatRetractation>('/retractation', 'POST', declaration, {}, WITHDRAWAL_TIMEOUT_MS, keyId),
  demanderRetractation,
}

export const adminBeta = {
  overview: () => adminRequest(''),
  feedback: () => adminRequest('/feedback'),
  revoke: (codeId: number) => adminRequest(`/codes/${codeId}/revoke`, 'POST'),
  reactivate: (keyId: number) => adminRequest(`/keys/${keyId}/reactivate`, 'POST'),
  tick: () => adminRequest('/tick', 'POST'),
}


async function jsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, fallback))
  return res.json()
}

export type BlockedSender = { id: number; sender: string; blocked_count: number; created_at: string }

export async function getBlockedSenders(aliasId: number): Promise<BlockedSender[]> {
  return jsonOrThrow(await fetchWithAuth(`/alias/${aliasId}/blocked-senders`), 'Liste indisponible')
}

export async function blockSender(aliasId: number, sender: string): Promise<BlockedSender> {
  return jsonOrThrow(await fetchWithAuth(`/alias/${aliasId}/blocked-senders`, { method: 'POST', body: JSON.stringify({ sender }) }), 'Blocage impossible')
}

export async function unblockSender(aliasId: number, blockId: number): Promise<void> {
  await jsonOrThrow(await fetchWithAuth(`/alias/${aliasId}/blocked-senders/${blockId}`, { method: 'DELETE' }), 'Déblocage impossible')
}

export async function dismissLeak(aliasId: number) {
  return jsonOrThrow(await fetchWithAuth(`/alias/${aliasId}/leak/dismiss`, { method: 'POST' }), 'Action impossible')
}

export type DnsRecord = { type: string; name: string; value: string; priority?: number | null; purpose: 'ownership' | 'receiving' | 'sending' }

export type CustomDomain = {
  id: number
  domain: string
  verified: boolean
  verified_at: string | null
  last_checked_at: string | null
  dns_failing: boolean
  catch_all: boolean
  catch_all_destination: string | null
  aliases: number
  records: DnsRecord[]
  ownership?: boolean
  receiving?: boolean
  sending?: boolean
  lookup_failed?: boolean
}

export async function getDomains(): Promise<CustomDomain[]> {
  return jsonOrThrow(await fetchWithAuth('/domains'), 'Domaines indisponibles')
}

export async function addDomain(domain: string): Promise<CustomDomain> {
  return jsonOrThrow(await fetchWithAuth('/domains', { method: 'POST', body: JSON.stringify({ domain }) }), 'Ajout impossible')
}

export async function verifyDomain(id: number): Promise<CustomDomain> {
  return jsonOrThrow(await fetchWithAuth(`/domains/${id}/verify`, { method: 'POST' }), 'Vérification impossible')
}

export async function setCatchAll(id: number, enabled: boolean, destination_email?: string): Promise<CustomDomain> {
  return jsonOrThrow(await fetchWithAuth(`/domains/${id}/catch-all`, { method: 'PATCH', body: JSON.stringify({ enabled, destination_email: destination_email || null }) }), 'Catch-all impossible')
}

export async function deleteDomain(id: number): Promise<void> {
  await jsonOrThrow(await fetchWithAuth(`/domains/${id}`, { method: 'DELETE' }), 'Suppression impossible')
}

export type PgpStatus = { configured: boolean; enabled: boolean; protect_headers: boolean; fingerprint: string | null; user_ids: string[]; expires_at: string | null }

export async function getPgp(): Promise<PgpStatus> {
  return jsonOrThrow(await fetchWithAuth('/pgp'), 'PGP indisponible')
}

export async function savePgpKey(public_key: string): Promise<PgpStatus> {
  return jsonOrThrow(await fetchWithAuth('/pgp', { method: 'PUT', body: JSON.stringify({ public_key }) }), 'Clé refusée')
}

export async function togglePgp(enabled: boolean): Promise<PgpStatus> {
  return jsonOrThrow(await fetchWithAuth('/pgp', { method: 'PATCH', body: JSON.stringify({ enabled }) }), 'Action impossible')
}

export async function setPgpProtectHeaders(protect_headers: boolean): Promise<PgpStatus> {
  return jsonOrThrow(await fetchWithAuth('/pgp', { method: 'PATCH', body: JSON.stringify({ protect_headers }) }), 'Action impossible')
}

export async function deletePgp(): Promise<PgpStatus> {
  return jsonOrThrow(await fetchWithAuth('/pgp', { method: 'DELETE' }), 'Suppression impossible')
}

export type Preferences = { leak_alerts: boolean; weekly_digest: boolean; receive_suspected_spam: boolean; digest_sent_at: string | null }

export async function getPreferences(): Promise<Preferences> {
  return jsonOrThrow(await fetchWithAuth('/preferences'), 'Préférences indisponibles')
}

export async function savePreferences(preferences: Partial<Pick<Preferences, 'leak_alerts' | 'weekly_digest' | 'receive_suspected_spam'>>): Promise<Preferences> {
  return jsonOrThrow(await fetchWithAuth('/preferences', { method: 'PATCH', body: JSON.stringify(preferences) }), 'Enregistrement impossible')
}

export type ApiToken = { id: number; name: string; prefix: string; created_at: string; expires_at: string; last_used_on: string | null }

export const API_TOKEN_LIFETIMES = [30, 90, 365] as const
export type ApiTokenLifetime = typeof API_TOKEN_LIFETIMES[number]

export async function getApiTokens(): Promise<ApiToken[]> {
  return jsonOrThrow(await fetchWithAuth('/api-tokens'), 'Clés indisponibles')
}

export async function createApiToken(name: string, expiresInDays: ApiTokenLifetime = 90): Promise<ApiToken & { token: string }> {
  return jsonOrThrow(await fetchWithAuth('/api-tokens', { method: 'POST', body: JSON.stringify({ name, expires_in_days: expiresInDays }) }), 'Création impossible')
}

export async function revokeApiToken(id: number): Promise<void> {
  await jsonOrThrow(await fetchWithAuth(`/api-tokens/${id}`, { method: 'DELETE' }), 'Révocation impossible')
}

export type ExtensionDevice = { id: number; name: string; created_at: string; last_used_on: string | null }
export type ExtensionDevices = { limit: number | null; devices: ExtensionDevice[] }

export async function getExtensionDevices(): Promise<ExtensionDevices> {
  return jsonOrThrow(await fetchWithAuth('/extension/devices'), 'Appareils indisponibles')
}

export async function connectExtension(tokenHash: string, name: string): Promise<void> {
  const appareil = await jsonOrThrow<ExtensionDevice>(await fetchWithAuth('/extension/devices', { method: 'POST', body: JSON.stringify({ token_hash: tokenHash, name }) }), 'Connexion impossible')
  retenirExtension(appareil.id)
}

export async function disconnectExtension(id: number): Promise<void> {
  await jsonOrThrow(await fetchWithAuth(`/extension/devices/${id}`, { method: 'DELETE' }), 'Déconnexion impossible')
}

export type PackAvailability = { total: number; taken: number; remaining: number }

export async function getPackAvailability(): Promise<PackAvailability> {
  const res = await fetch(`${API_URL}/pack/availability`, { cache: 'no-store' })
  if (!res.ok) throw new ApiError(res.status, 'Compteur indisponible')
  const data = await res.json() as Partial<PackAvailability> | null
  const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
  if (!data || !count(data.total) || !count(data.remaining) || !count(data.taken)) throw new ApiError(502, 'Compteur indisponible')
  return { total: data.total as number, taken: data.taken as number, remaining: data.remaining as number }
}

export async function pwnedPasswordRange(prefix: string): Promise<string> {
  const res = await fetch(`${API_URL}/tools/pwned-passwords/${prefix}`, { cache: 'no-store' })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Vérification impossible'))
  return res.text()
}


export async function getRecoveryChallenge(): Promise<{ challenge: string; expires_in: number }> {
  const res = await fetch(`${API_URL}/recovery/challenge`, { method: 'POST', signal: requestSignal(), headers: { 'Content-Type': 'application/json' } })
  return jsonOrThrow(res, 'Challenge indisponible')
}

export async function unlockRecovery(lookupId: string, assertion?: PasskeyAssertion): Promise<{ kind: RecoveryKind; sealed_secret: string }> {
  const res = await fetch(`${API_URL}/recovery/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lookup_id: lookupId, ...assertion }),
  })
  return jsonOrThrow(res, 'Moyen de récupération inconnu')
}

export async function getRecoveryMethods(): Promise<RecoveryMethod[]> {
  return jsonOrThrow(await fetchWithAuth('/recovery'), 'Liste indisponible')
}

export async function addRecoveryMethod(payload: RecoveryPayload): Promise<RecoveryMethod> {
  return jsonOrThrow(await fetchWithAuth('/recovery', { method: 'POST', body: JSON.stringify(payload) }), 'Ajout impossible')
}

export async function rotateKey(newKeyId: string): Promise<{ recovery_methods_removed: number; api_tokens_revoked: number; catch_alls_disabled: number }> {
  return jsonOrThrow(await fetchWithAuth('/key/rotate', { method: 'POST', body: JSON.stringify({ key_id: newKeyId }) }), 'Renouvellement impossible')
}

export async function deleteRecoveryMethod(id: number): Promise<void> {
  const res = await fetchWithAuth(`/recovery/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res, 'Révocation impossible'))
}
