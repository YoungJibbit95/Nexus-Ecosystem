import { createDurableQueue } from './durableQueue'
import { draftRegistry } from './draftRegistry'
import { encodeSnapshot, legacyKeys, readLegacy, readSnapshot, snapshotKey, type PersistedValue } from './persistedSnapshot'

export type PersistenceOptions = {
  debounceMs?: number
  /** Opt in only for immutable store snapshots. Mutable callers still encode immediately. */
  deferEncoding?: boolean
  /** Concurrent hydration callers may share an immutable IndexedDB result. */
  shareHydration?: boolean
  /** Retained in client configuration for compatibility; scheduling has one owner. */
  idleTimeoutMs?: number
  flushBudgetMs?: number
  segmentStateKeys?: string[]
}
type IndexedOptions = PersistenceOptions & { dbName: string; storeName?: string }
const queues = new Set<ReturnType<typeof createDurableQueue>>()
const checkpoints = new Set<() => boolean>()
const subscribers = new Set<() => void>()
let revision = 0
const changed = () => { revision++; subscribers.forEach(fn => fn()) }
export const persistenceRegistry = {
  subscribe: (fn: () => void) => { subscribers.add(fn); return () => { subscribers.delete(fn) } },
  getRevision: () => revision,
  getStatuses: () => [...queues].map(queue => queue.getStatus()),
  flush: async () => { draftRegistry.flush(); return (await Promise.all([...queues].map(queue => queue.flush()))).every(Boolean) },
  checkpoint: () => [...checkpoints].map(checkpoint => checkpoint()).every(Boolean),
}

function localStoragePort() {
  if (typeof window === 'undefined') throw new Error('Browser storage is unavailable')
  return window.localStorage
}
function readLocal(keys: string[]) {
  const storage = localStoragePort()
  const result = new Map<string, unknown>()
  for (const key of keys) { const raw = storage.getItem(key); if (raw !== null) result.set(key, raw) }
  return result
}
function writeLocal(name: string, bytes: string) { localStoragePort().setItem(snapshotKey(name), bytes) }

function indexedPort({ dbName, storeName = 'persist' }: IndexedOptions) {
  let connection: Promise<IDBDatabase> | undefined
  const open = () => connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(dbName, 1)
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName) }
    request.onerror = () => { connection = undefined; reject(request.error ?? new Error('IndexedDB open failed')) }
    request.onblocked = () => { connection = undefined; reject(new Error('IndexedDB upgrade is blocked by another window')) }
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); connection = undefined }; resolve(request.result) }
  })
  return {
    async read(name: string, segments: string[]) {
      const db = await open()
      return new Promise<Map<string, unknown>>((resolve, reject) => {
        const result = new Map<string, unknown>()
        const tx = db.transaction(storeName, 'readonly')
        tx.oncomplete = () => resolve(result)
        tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read failed'))
        const store = tx.objectStore(storeName)
        const primary = snapshotKey(name)
        const snapshot = store.get(primary)
        snapshot.onsuccess = () => {
          if (snapshot.result !== undefined) {
            result.set(primary, snapshot.result)
            return
          }
          // Queue legacy reads in this same transaction to keep a consistent snapshot.
          for (const key of legacyKeys(name, segments).slice(1)) {
            const request = store.get(key)
            request.onsuccess = () => { if (request.result !== undefined) result.set(key, request.result) }
          }
        }
      })
    },
    async write(name: string, bytes: string) {
      const db = await open()
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB commit failed'))
        tx.objectStore(storeName).put(bytes, snapshotKey(name))
      })
    },
  }
}

function createStorage<T>(options: PersistenceOptions, indexed?: ReturnType<typeof indexedPort>) {
  const segments = [...new Set(options.segmentStateKeys ?? [])]
  // A fallback snapshot is authoritative across restarts, avoiding stale IDB resurrection.
  // Automatic promotion/cleanup is intentionally absent; migration never deletes old data.
  const localNames = new Set<string>()
  let reading: { name: string; promise: Promise<PersistedValue<T> | null> } | undefined
  let latest: { name: string; value: PersistedValue<T> } | undefined
  const queue = createDurableQueue({ debounceMs: options.debounceMs, write: async (name, bytes) => {
    if (indexed && !localNames.has(name)) {
      try { await indexed.write(name, bytes); return } catch { localNames.add(name) }
    }
    writeLocal(name, bytes)
  } })
  queues.add(queue)
  const unsubscribe = queue.subscribe(changed)
  const checkpoint = () => {
    draftRegistry.flush()
    return queue.checkpoint((name, bytes) => { writeLocal(name, bytes); localNames.add(name) })
  }
  checkpoints.add(checkpoint)
  const onVisibility = () => { if (document.visibilityState === 'hidden') checkpoint() }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', checkpoint)
    window.addEventListener('beforeunload', checkpoint)
    document.addEventListener('visibilitychange', onVisibility)
  }
  const readLocalValue = (name: string) => {
    const raw = localStoragePort().getItem(snapshotKey(name))
    if (raw !== null) return readSnapshot<T>(raw)
    return readLegacy<T>(name, segments, readLocal(legacyKeys(name, segments).slice(1)))
  }
  const getLocalItem = (name: string): PersistedValue<T> | null => {
    latest = undefined
    try { const pending = queue.getPending(name); return pending === undefined ? readLocalValue(name) : readSnapshot<T>(pending) }
    catch (error) { queue.fail(error, name); throw error }
  }
  const readIndexed = async (name: string) => {
    let values: Map<string, unknown>
    try { values = await indexed!.read(name, segments) }
    catch { localNames.add(name); return readLocalValue(name) }
    return values.size ? readLegacy<T>(name, segments, values, 'structured') : readLocalValue(name)
  }
  const getIndexedItem = async (name: string): Promise<PersistedValue<T> | null> => {
    latest = undefined
    try {
      const pending = queue.getPending(name)
      if (pending !== undefined) return readSnapshot<T>(pending)
      // localStorage may be disabled while IndexedDB works. Only a present record selects fallback.
      let local: Map<string, unknown> | undefined
      try { local = readLocal([snapshotKey(name)]) } catch { /* try the primary backend */ }
      if (local?.has(snapshotKey(name))) { localNames.add(name); return readSnapshot<T>(local.get(snapshotKey(name))) }
      // Zustand's automatic hydration and the session barrier can overlap.
      // Pending edits and local checkpoints above always take precedence.
      if (!options.shareHydration) return await readIndexed(name)
      if (reading?.name === name) return reading.promise
      const request = { name, promise: readIndexed(name) }
      reading = request
      try { return await request.promise }
      finally { if (reading === request) reading = undefined }
    } catch (error) { queue.fail(error, name); throw error }
  }
  return {
    getItem: indexed ? getIndexedItem : getLocalItem,
    setItem(name: string, value: PersistedValue<T>) {
      reading = undefined
      try {
        if (!options.deferEncoding) { queue.enqueue(name, encodeSnapshot(value)); return }
        // Zustand calls setItem even when only transient state (e.g. pan/zoom)
        // changed. Do not restart the debounce for identical persisted slices.
        if (latest?.name === name && !queue.getStatus().error && latest.value.version === value.version) {
          const previous = latest.value.state as Record<string, unknown>
          const next = value.state as Record<string, unknown>
          const keys = Object.keys(next)
          if (keys.length === Object.keys(previous).length && keys.every(key =>
            Object.prototype.hasOwnProperty.call(previous, key) && Object.is(previous[key], next[key]))) return
        }
        if (queue.enqueue(name, () => encodeSnapshot(value))) latest = { name, value }
      }
      catch (error) { queue.reject(name, error) }
    },
    removeItem(name: string) {
      reading = undefined
      latest = undefined
      queue.enqueue(name, encodeSnapshot(null))
      void queue.flush()
    },
    flush: queue.flush,
    getStatus: queue.getStatus,
    subscribe: queue.subscribe,
    dispose() {
      reading = undefined
      latest = undefined
      checkpoint()
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', checkpoint)
        window.removeEventListener('beforeunload', checkpoint)
        document.removeEventListener('visibilitychange', onVisibility)
      }
      unsubscribe(); queues.delete(queue); checkpoints.delete(checkpoint); changed()
    },
  }
}

export const createStoreManagerStorage = <T>(options: PersistenceOptions = {}) => createStorage<T>(options)
export const createIndexedDbStorage = <T>(options: IndexedOptions) => createStorage<T>(options,
  typeof window !== 'undefined' && 'indexedDB' in window ? indexedPort(options) : undefined)
