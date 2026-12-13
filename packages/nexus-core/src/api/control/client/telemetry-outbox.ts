/** Exact wire payload and durable delivery state for one logical batch. */
export interface TelemetryOutboxBatch {
  id: string
  body: string
  count: number
  parked: boolean
  maxAttempts: number
  attempts: number
  nextAt: number
  leaseOwner: string | null
  leaseUntil: number
}

/** A single trust scope. Queued events and batch bodies are immutable JSON snapshots. */
export interface TelemetryOutboxState {
  throttleUntil?: number
  authPause?: { status: 401 | 403; batchId: string; expiredEvents: number }
  queue: string[]
  batches: TelemetryOutboxBatch[]
}

const STORE = 'scopes'
const PROFILE = 'profile'
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const MAX_SCOPES = 32
export class TelemetryScopeLimit extends Error {
  constructor() { super('Telemetry scope limit reached') }
}
const MAX_ITEMS = 8192
const MAX_TEXT_LENGTH = 12 * 1024 * 1024
const empty = (): TelemetryOutboxState => ({ queue: [], batches: [] })
const integer = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0
const object = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)

function validate(state: TelemetryOutboxState) {
  if (!state || !Array.isArray(state.queue) || !Array.isArray(state.batches)
    || (state.throttleUntil !== undefined && !integer(state.throttleUntil))
    || (state.authPause !== undefined && (!state.authPause
      || (state.authPause.status !== 401 && state.authPause.status !== 403)
      || !integer(state.authPause.expiredEvents)
      || typeof state.authPause.batchId !== 'string' || state.authPause.batchId.length < 1
      || state.authPause.batchId.length > 256))
    || state.queue.length + state.batches.length > MAX_ITEMS) {
    throw new Error('Invalid telemetry outbox')
  }
  let length = 0
  function parse(json: string) {
    if (typeof json !== 'string' || (length += json.length) > MAX_TEXT_LENGTH) {
      throw new Error('Telemetry outbox exceeds storage limits')
    }
    const value = JSON.parse(json)
    if (!object(value)) throw new Error('Invalid telemetry JSON')
    return value
  }
  for (const event of state.queue) parse(event)
  const ids = new Set<string>()
  for (const batch of state.batches) {
    if (!batch || typeof batch.id !== 'string' || !batch.id || batch.id.length > 256
      || ids.has(batch.id) || !integer(batch.count) || batch.count < 1 || batch.count > MAX_ITEMS
      || typeof batch.parked !== 'boolean' || !integer(batch.maxAttempts)
      || batch.maxAttempts < 1 || batch.maxAttempts > 6 || batch.attempts > batch.maxAttempts
      || !integer(batch.attempts) || !integer(batch.nextAt) || !integer(batch.leaseUntil)
      || !(batch.leaseOwner === null || (typeof batch.leaseOwner === 'string' && batch.leaseOwner.length <= 256))) {
      throw new Error('Invalid telemetry batch')
    }
    ids.add(batch.id)
    const body = parse(batch.body)
    if (!Array.isArray(body.events) || body.events.length !== batch.count || !body.events.every(object)) {
      throw new Error('Invalid telemetry batch body')
    }
  }
}

function applyMutation<T>(state: TelemetryOutboxState, mutate: (state: TelemetryOutboxState) => T) {
  validate(state)
  const result = mutate(state)
  if (result && typeof (result as unknown as PromiseLike<unknown>).then === 'function') {
    throw new Error('Telemetry outbox updates must be synchronous')
  }
  validate(state)
  return result
}

function retentionDeadline(state: TelemetryOutboxState) {
  // An authentication pause is observable state, even after its batch expires.
  if (state.authPause) return Number.MAX_SAFE_INTEGER
  let latest = Date.now()
  for (const batch of state.batches) {
    latest = Math.max(latest, batch.leaseUntil, batch.nextAt)
  }
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(latest, state.throttleUntil ?? 0) + RETENTION_MS)
}

interface EncryptedRow {
  reclaimAfter: number
  revision: string
  iv: Uint8Array<ArrayBuffer>
  ciphertext: ArrayBuffer
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const MAX_ENCODED_BYTES = 32 * 1024 * 1024

function revisionOf(value: unknown): string {
  const revision = (value as EncryptedRow | null)?.revision
  if (typeof revision !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(revision)) {
    throw new Error('Invalid telemetry storage revision')
  }
  return revision
}

/** Generate a wire-safe UUID using the platform cryptographic random source. */
export function telemetryUuid(): string {
  const source = globalThis.crypto
  if (source?.randomUUID) return source.randomUUID()
  if (!source?.getRandomValues) throw new Error('Secure telemetry randomness unavailable')
  const bytes = source.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function encryptionParams(scope: string, revision: string, iv: Uint8Array<ArrayBuffer>, reclaimAfter: number) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode('nexus-control-outbox/v1/' + scope + '/' + revision + '/' + reclaimAfter) }
}

async function encrypt(scope: string, json: string, key: CryptoKey, reclaimAfter: number): Promise<EncryptedRow> {
  const bytes = encoder.encode(json)
  if (bytes.length > MAX_ENCODED_BYTES) throw new Error('Telemetry storage limit exceeded')
  const revision = telemetryUuid()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(encryptionParams(scope, revision, iv, reclaimAfter), key, bytes)
  return { revision, iv, ciphertext, reclaimAfter }
}

async function decrypt(scope: string, row: EncryptedRow, key: CryptoKey) {
  const revision = revisionOf(row)
  if (!integer(row.reclaimAfter) || !(row.iv instanceof Uint8Array) || row.iv.length !== 12 || !(row.ciphertext instanceof ArrayBuffer)
    || row.ciphertext.byteLength > MAX_ENCODED_BYTES + 16) throw new Error('Invalid encrypted telemetry state')
  const bytes = await crypto.subtle.decrypt(encryptionParams(scope, revision, row.iv, row.reclaimAfter), key, row.ciphertext)
  const state: TelemetryOutboxState = JSON.parse(decoder.decode(bytes))
  return state
}

// WebCrypto yields to the event loop. Keep the read and conditional write in
// separate transactions and compare revisions while holding the store write lock.
function access<T>(db: IDBDatabase, scope: string, mode: IDBTransactionMode,
  visit: (cursor: IDBCursorWithValue | null, store: IDBObjectStore, finish: (value: T) => void,
    fail: (error: unknown) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode, { durability: 'strict' })
    const store = tx.objectStore(STORE)
    const read = store.openCursor(scope)
    let result: T
    let failure: unknown
    const fail = (error: unknown) => { failure = error; tx.abort() }
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Telemetry transaction aborted'))
    read.onsuccess = () => {
      try { visit(read.result, store, value => { result = value }, fail) }
      catch (error) { fail(error) }
    }
  })
}

function commit(db: IDBDatabase, scope: string, previous: string | null, next: EncryptedRow | null) {
  return access<boolean>(db, scope, 'readwrite', (cursor, store, finish, fail) => {
    if ((cursor ? revisionOf(cursor.value) : null) !== previous) return finish(false)
    finish(true)
    if (!next) cursor?.delete()
    else if (cursor) cursor.update(next)
    else {
      const count = store.count()
      count.onsuccess = () => {
        try {
          if (count.result < MAX_SCOPES) {
            store.add(next, scope)
            return
          }
          // Inspect one indexed key, without loading other scopes' encrypted bodies.
          const oldest = store.index('reclaimAfter').openKeyCursor()
          oldest.onsuccess = () => {
            try {
              const entry = oldest.result
              if (!entry || !integer(entry.key) || Number(entry.key) > Date.now()) {
                throw new TelemetryScopeLimit()
              }
              store.delete(entry.primaryKey)
              store.add(next, scope)
            } catch (error) { fail(error) }
          }
        } catch (error) { fail(error) }
      }
    }
  })
}

// Reuse one native connection per IndexedDB factory. RAM data and mutation queues
// remain private to individual clients.
const connections = new WeakMap<IDBFactory, Promise<IDBDatabase>>()

function sharedConnection(factory: IDBFactory): Promise<IDBDatabase> {
  const cached = connections.get(factory)
  if (cached) return cached

  const forget = () => {
    if (connections.get(factory) === opening) connections.delete(factory)
  }
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    // v1 clients discard 401/403. Fence them out of a store containing pauses.
    const request = factory.open('nexus-control-telemetry-outbox', 2)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('Telemetry storage upgrade blocked'))
    }
    request.onupgradeneeded = event => {
      if (event.oldVersion !== 0) return // v1 stores, profile key and encrypted bytes are compatible.
      request.result.createObjectStore(STORE).createIndex('reclaimAfter', 'reclaimAfter')
      request.result.createObjectStore(PROFILE)
    }
    request.onerror = () => reject(request.error ?? new Error('Cannot open telemetry storage'))
    request.onsuccess = () => {
      const db = request.result
      if (blocked) return db.close()
      db.onversionchange = () => { forget(); db.close() }
      db.onclose = forget
      resolve(db)
    }
  })
  connections.set(factory, opening)
  void opening.catch(forget)
  return opening
}

// Read the existing profile key first. On first use, race a candidate against
// other tabs under the same write lock as the empty-scope check.
function profileKey(db: IDBDatabase, candidate?: CryptoKey): Promise<CryptoKey | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(candidate ? [PROFILE, STORE] : PROFILE, candidate ? 'readwrite' : 'readonly', { durability: 'strict' })
    const profile = tx.objectStore(PROFILE)
    const read = profile.openCursor('hmac-v1')
    let selected: CryptoKey | undefined
    let failure: unknown
    const fail = (error: unknown) => { failure = error; tx.abort() }
    tx.oncomplete = () => resolve(selected)
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Telemetry profile key transaction aborted'))
    read.onsuccess = () => {
      try {
        if (read.result) {
          const key: CryptoKey = read.result.value
          const algorithm = key?.algorithm as HmacKeyAlgorithm | undefined
          if (key?.type !== 'secret' || key.extractable !== false || algorithm?.name !== 'HMAC'
            || algorithm.length !== 256 || algorithm.hash.name !== 'SHA-256' || !key.usages.includes('sign')) {
            throw new Error('Invalid telemetry profile key')
          }
          selected = key
        } else if (candidate) {
          const count = tx.objectStore(STORE).count()
          count.onsuccess = () => {
            try {
              if (count.result) throw new Error('Missing key for existing telemetry')
              profile.add(candidate, 'hmac-v1')
              selected = candidate
            } catch (error) { fail(error) }
          }
        }
      } catch (error) { fail(error) }
    }
  })
}

async function sealingKey(db: IDBDatabase, scope: string, material: CryptoKey) {
  let profile = await profileKey(db)
  if (!profile) {
    const candidate = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'])
    profile = await profileKey(db, candidate)
    if (!profile) throw new Error('Cannot store telemetry profile key')
  }
  const salt = await crypto.subtle.sign('HMAC', profile, encoder.encode('nexus-control/outbox/profile-salt/v1/' + scope))
  return crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('nexus-control/outbox/sealing-key/v1'),
  }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/** Apply synchronous, side-effect-free mutations. Conflicts may rerun the mutator.
 * Resolution confirms commit. Persistent scopes require credential-derived HKDF material. */
export function createTelemetryOutbox({ memoryOnly = false }: { memoryOnly?: boolean } = {}) {
  const memory = new Map<string, { json: string; reclaimAfter: number }>()
  let opened = false

  async function connect(): Promise<IDBDatabase | null> {
    if (memoryOnly) return null
    try {
      const factory = globalThis.indexedDB
      if (!factory) {
        if (opened) throw new Error('Telemetry storage unavailable')
        memoryOnly = true
        return null
      }
      const db = await sharedConnection(factory)
      opened = true
      return db
    } catch (error) {
      const name = (error as DOMException | null)?.name
      if (opened || (name !== 'SecurityError' && name !== 'NotSupportedError')) throw error
      memoryOnly = true
      return null
    }
  }

  async function transact<T>(scope: string, mutate: (state: TelemetryOutboxState) => T, key?: CryptoKey): Promise<T> {
    if (typeof scope !== 'string' || !scope || scope.length > 4096) throw new Error('Invalid telemetry scope')
    const db = await connect()
    if (!db) {
      const raw = memory.get(scope)
      const state = raw === undefined ? empty() : JSON.parse(raw.json)
      const result = applyMutation(state, mutate)
      if (state.queue.length || state.batches.length || state.authPause) {
        const json = JSON.stringify(state)
        if (raw?.json === json) return result
        if (raw === undefined && memory.size >= MAX_SCOPES) {
          const stale = Array.from(memory).find(([, entry]) => entry.reclaimAfter <= Date.now())
          if (!stale) throw new TelemetryScopeLimit()
          memory.delete(stale[0])
        }
        memory.set(scope, { json, reclaimAfter: retentionDeadline(state) })
      } else memory.delete(scope)
      return result
    }

    if (!/^[0-9a-f]{64}$/.test(scope)) throw new Error('Invalid durable telemetry scope')
    if (!key || key.algorithm.name !== 'HKDF') throw new Error('Telemetry credential material required')
    let sealed: Promise<CryptoKey> | undefined
    const getKey = () => sealed ??= sealingKey(db, scope, key)
    for (let attempt = 0; attempt < 32; attempt++) {
      const row = await access<EncryptedRow | null>(db, scope, 'readonly', (cursor, _store, finish) => {
        if (cursor) revisionOf(cursor.value)
        finish(cursor ? cursor.value : null)
      })
      const state = row ? await decrypt(scope, row, await getKey()) : empty()
      const before = JSON.stringify(state)
      const result = applyMutation(state, mutate)
      const after = JSON.stringify(state)
      if (before === after) return result
      const next = state.queue.length || state.batches.length || state.authPause
        ? await encrypt(scope, after, await getKey(), retentionDeadline(state)) : null
      if (await commit(db, scope, row?.revision ?? null, next)) return result
    }
    throw new Error('Telemetry storage contention')
  }

  // Queue work within a client so a burst of events cannot exhaust its own CAS retries.
  // IndexedDB revisions still coordinate this client with other handles and tabs.
  let tail = Promise.resolve()
  function update<T>(scope: string, mutate: (state: TelemetryOutboxState) => T, key?: CryptoKey): Promise<T> {
    const result = tail.then(() => transact(scope, mutate, key))
    tail = result.then(() => undefined, () => undefined)
    return result
  }

  return { update }
}
