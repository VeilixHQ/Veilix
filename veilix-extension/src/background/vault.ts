import type { Area } from './store.ts'

const NAME = 'veilix'
const SHELF = 'coffre'

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function unlock(): Promise<IDBDatabase> {
  const request = indexedDB.open(NAME, 1)
  request.onupgradeneeded = () => { request.result.createObjectStore(SHELF) }
  return settled(request)
}

export class Vault implements Area {
  private readonly spare: Area
  private base: Promise<IDBDatabase | null> | null = null

  constructor(spare: Area) {
    this.spare = spare
  }

  private open(): Promise<IDBDatabase | null> {
    this.base ??= unlock().then(db => {
      db.onclose = () => { this.base = null }
      return db
    }, () => {
      this.base = null
      return null
    })
    return this.base
  }

  private write(db: IDBDatabase, act: (shelf: IDBObjectStore) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const work = db.transaction(SHELF, 'readwrite', { durability: 'strict' })
      work.oncomplete = () => resolve()
      work.onabort = () => reject(work.error)
      act(work.objectStore(SHELF))
    })
  }

  async get(key: string): Promise<Record<string, unknown>> {
    const db = await this.open()
    const value: unknown = db ? await settled(db.transaction(SHELF).objectStore(SHELF).get(key)) : undefined
    if (value !== undefined) return { [key]: value }
    const found = await this.spare.get(key)
    if (db && key in found) await this.set(found)
    return found
  }

  async set(items: Record<string, unknown>): Promise<void> {
    const db = await this.open()
    if (!db) return this.spare.set(items)
    await this.write(db, shelf => { for (const [key, value] of Object.entries(items)) shelf.put(value, key) })
    await this.spare.remove(Object.keys(items))
  }

  async remove(keys: string | string[]): Promise<void> {
    const db = await this.open()
    if (db) await this.write(db, shelf => { for (const key of [keys].flat()) shelf.delete(key) })
    await this.spare.remove(keys)
  }
}
