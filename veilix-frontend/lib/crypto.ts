import * as bip39 from 'bip39'
import { libererExtension } from './extension-partagee'
import { viderStockage } from '@/lib/stockage-paiement'

const DB_NAME = 'veilix'
const DB_VERSION = 1
const STORE_NAME = 'identity'
const RECORD_KEY = 'current'

export interface VeilixIdentity {
  keyId: string
  seedPhrase: string
  createdAt: number
  recoveryEmail?: string
}

export type DeviceMode = 'personal' | 'shared'

const DEVICE_KEY = 'veilix_device'
const TAB_IDENTITY_KEY = 'veilix_identity'
const SIGNED_OUT_KEY = 'veilix_signed_out'
const ACTIVITY_KEY = 'veilix_activity'
const TAB_CLOSED_KEY = 'veilix_tab_closed'
const TAB_AWAY_KEY = 'veilix_tab_away'
const SESSION_EVENT = 'veilix-session'

export const SHARED_IDLE_LIMIT_MS = 15 * 60 * 1000
export const HELD_IDLE_LIMIT_MS = 45 * 60 * 1000
export const TAB_REOPEN_GRACE_MS = 10 * 1000

let sessionHolds = 0
let lastGestureAt = 0

export type SessionChange = 'activity' | 'signed-out' | 'tab-closed'

export function getDeviceMode(): DeviceMode {
  try {
    return window.localStorage.getItem(DEVICE_KEY) === 'shared' ? 'shared' : 'personal'
  } catch {
    return 'personal'
  }
}

export function onDeviceModeChange(listener: () => void): () => void {
  const handle = (event: StorageEvent) => {
    if (event.key === DEVICE_KEY) listener()
  }
  window.addEventListener('storage', handle)
  return () => window.removeEventListener('storage', handle)
}

function writeDeviceMode(mode: DeviceMode): void {
  if (mode === 'shared') writeTimestamp(ACTIVITY_KEY)
  try {
    window.localStorage.setItem(DEVICE_KEY, mode)
  } catch {
  }
}

function readTimestamp(key: string): number {
  try {
    const value = Number(window.localStorage.getItem(key))
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

function writeTimestamp(key: string): void {
  try {
    window.localStorage.setItem(key, String(Date.now()))
  } catch {
  }
}

export function sharedIdleRemainingMs(): number {
  return SHARED_IDLE_LIMIT_MS - (Date.now() - readTimestamp(ACTIVITY_KEY))
}

export function recordActivity(): void {
  if (getDeviceMode() === 'shared') writeTimestamp(ACTIVITY_KEY)
}

export function recordGesture(): void {
  lastGestureAt = Date.now()
}

export function sharedSessionHeld(): boolean {
  return sessionHolds > 0 && Date.now() - lastGestureAt < HELD_IDLE_LIMIT_MS
}

export function sessionHeld(): boolean {
  return sessionHolds > 0
}

export function holdSharedSession(): () => void {
  sessionHolds += 1
  recordGesture()
  let released = false
  return () => {
    if (released) return
    released = true
    sessionHolds -= 1
    recordActivity()
  }
}

export function onSessionChange(listener: (change: SessionChange) => void): () => void {
  const handle = (event: StorageEvent) => {
    if (event.key === ACTIVITY_KEY) listener('activity')
    else if (event.key === SIGNED_OUT_KEY) listener('signed-out')
  }
  const handleLocal = () => listener('tab-closed')
  window.addEventListener('storage', handle)
  window.addEventListener(SESSION_EVENT, handleLocal)
  return () => {
    window.removeEventListener('storage', handle)
    window.removeEventListener(SESSION_EVENT, handleLocal)
  }
}

function readTabTimestamp(key: string): number {
  try {
    const value = Number(window.sessionStorage.getItem(key))
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

function reopenedAfterClose(): boolean {
  const closedAt = readTabTimestamp(TAB_CLOSED_KEY)
  return closedAt > 0 && Date.now() - closedAt > TAB_REOPEN_GRACE_MS
}

function forgetTabMarks(): void {
  try {
    window.sessionStorage.removeItem(TAB_CLOSED_KEY)
    window.sessionStorage.removeItem(TAB_AWAY_KEY)
  } catch {
  }
}

export function markTabHidden(): void {
  if (getDeviceMode() !== 'shared') return
  try {
    if (window.sessionStorage.getItem(TAB_AWAY_KEY)) return
    window.sessionStorage.setItem(TAB_CLOSED_KEY, String(Date.now()))
  } catch {
  }
}

export function leaveForPayment(): void {
  if (getDeviceMode() !== 'shared') return
  try {
    window.sessionStorage.setItem(TAB_AWAY_KEY, String(Date.now()))
  } catch {
  }
}

export function resumeTab(): void {
  const stale = reopenedAfterClose()
  forgetTabMarks()
  if (!stale || !readTabIdentity()) return
  clearTabIdentity()
  window.dispatchEvent(new Event(SESSION_EVENT))
}

function readTabIdentity(): (StoredIdentity & { savedAt: number }) | null {
  try {
    const record = JSON.parse(window.sessionStorage.getItem(TAB_IDENTITY_KEY) ?? 'null')
    if (!record || typeof record.keyId !== 'string') return null
    return {
      keyId: record.keyId,
      createdAt: typeof record.createdAt === 'number' ? record.createdAt : Date.now(),
      savedAt: typeof record.savedAt === 'number' ? record.savedAt : 0,
    }
  } catch {
    return null
  }
}

function writeTabIdentity(identity: StoredIdentity): void {
  window.sessionStorage.setItem(TAB_IDENTITY_KEY, JSON.stringify({ keyId: identity.keyId, createdAt: identity.createdAt, savedAt: Date.now() }))
}

function removeTabIdentity(): void {
  viderStockage()
  try {
    window.sessionStorage.removeItem(TAB_IDENTITY_KEY)
  } catch {
  }
}

export function clearTabIdentity(): void {
  const keyId = getDeviceMode() === 'shared' ? readTabIdentity()?.keyId : undefined
  removeTabIdentity()
  if (keyId) libererExtension(keyId)
}

export interface StoredIdentity {
  keyId: string
  createdAt: number
}


let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => {
      const db = req.result
      const reset = () => { if (dbPromise === opening) dbPromise = null }
      db.onversionchange = () => { db.close(); reset() }
      db.onclose = reset
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('blocked'))
  })
  dbPromise = opening
  opening.catch(() => { if (dbPromise === opening) dbPromise = null })
  return opening
}

const IDENTITY_CHANNEL = 'veilix-identity'
const TAB_ID = Math.random().toString(36).slice(2)

function announceIdentity(keyId: string | null): void {
  try {
    const channel = new BroadcastChannel(IDENTITY_CHANNEL)
    channel.postMessage({ keyId, tab: TAB_ID })
    channel.close()
  } catch {
  }
}

export function onIdentityChange(listener: (keyId: string | null) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const channel = new BroadcastChannel(IDENTITY_CHANNEL)
  channel.onmessage = event => {
    const data = event.data as { keyId?: unknown, tab?: unknown } | null
    if (data?.tab === TAB_ID) return
    const keyId = data?.keyId
    listener(typeof keyId === 'string' ? keyId : null)
  }
  return () => channel.close()
}

async function withDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const opening = openDb()
  try {
    return await run(await opening)
  } catch {
    if (dbPromise === opening) dbPromise = null
    opening.then(db => db.close()).catch(() => {})
    return run(await openDb())
  }
}

function idbGet<T>(key: string): Promise<T | null> {
  return withDb(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(key)
    req.onsuccess = () => resolve(req.result ?? null)
    req.onerror = () => reject(req.error)
    tx.onabort = () => reject(tx.error)
  }))
}

function idbWrite(change: (store: IDBObjectStore) => void): Promise<void> {
  return withDb(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    change(tx.objectStore(STORE_NAME))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  }))
}

function idbSet<T>(key: string, value: T): Promise<void> {
  return idbWrite(store => { store.put(value, key) })
}

function idbDelete(key: string): Promise<void> {
  return idbWrite(store => { store.delete(key) })
}


function bufferToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}


async function deriveKeyId(seedBytes: Uint8Array): Promise<string> {
  const baseKey = await crypto.subtle.importKey('raw', seedBytes.buffer as ArrayBuffer, 'HKDF', false, ['deriveBits'])

  const keyIdBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('veilix-key-id-v1') },
    baseKey,
    256
  )

  return bufferToHex(keyIdBits)
}


export async function generateIdentity(): Promise<VeilixIdentity> {
  const entropy = crypto.getRandomValues(new Uint8Array(16))
  const seedPhrase = bip39.entropyToMnemonic(Buffer.from(entropy))
  const seedBytes = await bip39.mnemonicToSeed(seedPhrase)
  const keyId = await deriveKeyId(new Uint8Array(seedBytes).slice(0, 32))

  return {
    keyId,
    seedPhrase,
    createdAt: Date.now(),
  }
}


export async function restoreIdentityFromSeed(seedPhrase: string): Promise<VeilixIdentity | null> {
  const normalized = seedPhrase.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!bip39.validateMnemonic(normalized)) return null

  const seedBytes = await bip39.mnemonicToSeed(normalized)
  const keyId = await deriveKeyId(new Uint8Array(seedBytes).slice(0, 32))

  return {
    keyId,
    seedPhrase: normalized,
    createdAt: Date.now(),
  }
}


async function storeIdentity(identity: StoredIdentity, mode: DeviceMode): Promise<void> {
  const stored: StoredIdentity = { keyId: identity.keyId, createdAt: identity.createdAt }
  if (mode === 'shared') {
    forgetTabMarks()
    writeTabIdentity(stored)
    writeTimestamp(ACTIVITY_KEY)
    await idbDelete(RECORD_KEY)
  } else {
    await idbSet(RECORD_KEY, stored)
    removeTabIdentity()
  }
}


export const REVOKED_KEY = 'veilix_key_revoked'

function clearRevokedMark() {
  try {
    sessionStorage.removeItem(REVOKED_KEY)
  } catch {
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
    if (await navigator.storage.persisted?.()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

export async function saveIdentity(identity: StoredIdentity, mode?: DeviceMode): Promise<void> {
  const resolved = mode ?? getDeviceMode()
  writeDeviceMode(resolved)
  await storeIdentity(identity, resolved)
  clearRevokedMark()
  if (resolved === 'personal') announceIdentity(identity.keyId)
  if (resolved === 'personal') void requestPersistentStorage()
}


export async function setDeviceMode(mode: DeviceMode): Promise<void> {
  const current = await getIdentity()
  writeDeviceMode(mode)
  if (!current) return
  await storeIdentity(current, mode)
  if (mode === 'personal') announceIdentity(current.keyId)
}


const MODE_SETTLE_STEP_MS = 50
const MODE_SETTLE_MS = 400

async function sharedModeConfirmed(): Promise<boolean> {
  const deadline = Date.now() + MODE_SETTLE_MS
  while (Date.now() < deadline) {
    if (getDeviceMode() !== 'shared') return false
    await new Promise(resolve => setTimeout(resolve, MODE_SETTLE_STEP_MS))
  }
  return getDeviceMode() === 'shared'
}

async function getSharedIdentity(): Promise<StoredIdentity | null> {
  if (await idbGet(RECORD_KEY)) {
    if (!(await sharedModeConfirmed())) return readIdentity()
    await idbDelete(RECORD_KEY)
  }
  const record = readTabIdentity()
  if (!record) return null
  const signedOutSince = record.savedAt < readTimestamp(SIGNED_OUT_KEY)
  const idle = !sharedSessionHeld() && Date.now() - readTimestamp(ACTIVITY_KEY) > SHARED_IDLE_LIMIT_MS
  if (signedOutSince || idle || reopenedAfterClose()) {
    clearTabIdentity()
    return null
  }
  return { keyId: record.keyId, createdAt: record.createdAt }
}


async function readIdentity(): Promise<StoredIdentity | null> {
  if (getDeviceMode() === 'shared') return getSharedIdentity()
  const record = await idbGet<Record<string, unknown>>(RECORD_KEY)
  if (!record || typeof record.keyId !== 'string') return null
  const stored: StoredIdentity = {
    keyId: record.keyId,
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : Date.now(),
  }
  if (Object.keys(record).some(field => field !== 'keyId' && field !== 'createdAt')) {
    await idbSet(RECORD_KEY, stored)
  }
  return stored
}

const IDENTITY_RETRY_MS = 250

export async function getIdentity(): Promise<StoredIdentity | null> {
  try {
    return await readIdentity()
  } catch {
    await new Promise(resolve => setTimeout(resolve, IDENTITY_RETRY_MS))
    try {
      return await readIdentity()
    } catch {
      return null
    }
  }
}


export async function forgetIdentity(): Promise<void> {
  clearTabIdentity()
  writeTimestamp(SIGNED_OUT_KEY)
  try {
    await idbDelete(RECORD_KEY)
  } finally {
    announceIdentity(null)
  }
}
