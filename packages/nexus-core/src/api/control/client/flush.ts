import type { NexusConnectionEvent } from '../../types'
import { abortableFetch } from '../utils'
import { buildWriteHeaders } from './common'
import { TelemetryScopeLimit, type TelemetryOutboxBatch, type TelemetryOutboxState } from './telemetry-outbox'
import { TelemetryScopeFactory, telemetryUuid } from './telemetry-scope'
import type { TelemetryContext, TelemetryScope } from './telemetry-scope'

interface DeliveryOptions {
  suspended?: () => boolean
  authorize?: (send: () => Promise<void>, recovery: boolean) => Promise<void>
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  appVersion: string
  maxQueueSize: number
  maxQueueBytes: number
  maxBatchSize: number
  requestTimeoutMs: number
  maxFlushRetries: number
  flushRetryBaseMs: number
  debug: boolean
}

interface Destination {
  context: TelemetryContext
  storage: () => Promise<TelemetryScope>
}
interface Admission {
  storage: Destination['storage']
  text: string
  bytes: number
}
interface Claim {
  id: string
  body: string
  owner: string
  validUntil: number
}
interface DeniedClaim {
  id: string
  owner: string
  status: 401 | 403
}

const encoder = new TextEncoder()
const byteLength = (value: string) => encoder.encode(value).length
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false
const maxBodyBytes = 512_000
const maxBackoffMs = 60_000
const replayWindowMs = 24 * 60 * 60 * 1000

function withinReplayWindow(batch: TelemetryOutboxBatch, now: number) {
  const { sentAt } = JSON.parse(batch.body)
  return Number.isSafeInteger(sentAt) && sentAt <= now && now - sentAt < replayWindowMs
}

function retirePreviousDenial(state: TelemetryOutboxState, currentId: string, now: number) {
  const previous = state.authPause?.batchId
  if (!previous || previous === currentId) return 0
  const index = state.batches.findIndex(b => b.id === previous && JSON.parse(b.body).sentAt + replayWindowMs <= now)
  return index < 0 ? 0 : state.batches.splice(index, 1)[0].count
}

function retryAfter(response: Response, now: number) {
  if (response.status !== 429 && response.status !== 503) return 0
  const header = response.headers.get('Retry-After')?.trim()
  if (!header) return 0
  const until = /^\d+$/.test(header) ? now + Number(header) * 1000 : Date.parse(header)
  if (Number.isNaN(until)) return 0
  // A server throttle also applies to new batches, beyond this batch's lifetime.
  return Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, until))
}

export class TelemetryDelivery {
  private readonly listeners = new Set<(notice?: string) => void>()

  observe(listener: (notice?: string) => void) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private notify(notice?: string) {
    for (const listener of this.listeners) listener(notice)
  }

  private readonly factory = new TelemetryScopeFactory()
  private destination: Destination
  private readonly options: DeliveryOptions
  private active = true
  private staged: Admission[] = []
  private activeCount = 0
  private activeBytes = 0
  private arrivals = 0
  private saving?: Promise<void>
  private inFlight?: Promise<void>
  private resuming?: { destination: Destination; operation: Promise<void> }
  private readonly pendingPauses = new Map<string, DeniedClaim>()
  private readonly scopeLimitReported = new WeakSet<Destination['storage']>()

  constructor(context: TelemetryContext, options: DeliveryOptions) {
    this.destination = { context, storage: this.bind(context) }
    this.options = options
  }

  change(context: TelemetryContext) {
    const previous = this.destination
    const { appId, baseUrl, token, ingestKey, deviceId } = previous.context
    const sameScope = context.appId === appId && context.baseUrl === baseUrl && context.token === token
      && context.ingestKey === ingestKey && context.deviceId === deviceId
    this.destination = { context, storage: sameScope ? previous.storage : this.bind(context) }
    if (!sameScope) {
      // One bounded buffer for outgoing contexts leaves a full budget for the
      // newly authenticated publisher, even when old storage writes failed.
      let count = 0
      let bytes = 0
      const oldCount = this.staged.length
      this.staged = this.staged.filter(entry => {
        if (count >= this.options.maxQueueSize || bytes + entry.bytes > this.options.maxQueueBytes) return false
        count++
        bytes += entry.bytes
        return true
      })
      if (oldCount !== this.staged.length) this.warn('Outgoing admission buffer full')
      this.activeCount = 0
      this.activeBytes = 0
      this.notify()
    }
  }

  setActive(active: boolean) {
    if (this.active === active) return
    this.active = active
    // Invalidate dispatches awaiting a claim, even if the same client restarts.
    this.change(this.destination.context)
  }

  private bind(context: TelemetryContext | undefined) {
    let store: Promise<TelemetryScope> | undefined
    // Staged entries need only the local storage handle after key derivation.
    return () => store ??= this.factory.open(context!).then(scope => {
      context = undefined
      return scope
    }, error => {
      store = undefined
      throw error
    })
  }

  private warn(message: string) {
    if (this.options.debug) console.warn('[NexusAPI telemetry]', message)
  }

  private async deliveryStore(destination: Destination) {
    const store = await destination.storage()
    await this.persistPause(store)
    return store
  }

  private async persistPause(store: TelemetryScope) {
    const denied = this.pendingPauses.get(store.id)
    if (!denied) return
    const expired = await store.update(state => {
      const batch = state.batches.find(b => b.id === denied.id && b.leaseOwner === denied.owner)
      if (!batch) return 0
      const retired = retirePreviousDenial(state, batch.id, Date.now())
      state.authPause = { status: denied.status, batchId: batch.id, expiredEvents: (state.authPause?.expiredEvents ?? 0) + retired }
      batch.leaseOwner = null
      batch.leaseUntil = 0
      batch.parked = true
      batch.nextAt = 0
      return retired
    })
    if (this.pendingPauses.get(store.id) === denied) this.pendingPauses.delete(store.id)
    if (expired) console.warn('[NexusAPI telemetry] Expired events retired during authorization recovery:', expired)
  }

  push(event: NexusConnectionEvent) {
    const destination = this.destination
    const { appId, baseUrl, token, ingestKey } = destination.context
    if (!this.active || !baseUrl || (!token && !ingestKey) || event.source !== appId) return
    try {
      const eventText = JSON.stringify(event)
      const snapshot = JSON.parse(eventText)
      if (snapshot?.source !== appId) return
      const text = JSON.stringify({ appVersion: this.options.appVersion, event: snapshot })
      const bytes = byteLength(text)
      const envelopeBytes = byteLength(this.prefix(appId, this.options.appVersion, Number.MAX_SAFE_INTEGER)) + 2
      if (bytes > this.options.maxQueueBytes / 2 || byteLength(eventText) + envelopeBytes > maxBodyBytes
        || this.activeCount >= this.options.maxQueueSize || bytes + this.activeBytes > this.options.maxQueueBytes) {
        this.notify('Das lokale Aufnahmelimit ist erreicht. Neue Ereignisse wurden abgelehnt.')
        return this.warn('Admission limit reached')
      }
      this.staged.push({ storage: destination.storage, text, bytes })
      this.activeCount++
      this.activeBytes += bytes
      this.arrivals++
      void this.save()
    } catch {
      this.warn('Invalid event')
    }
  }

  // Stage synchronously, then persist a burst together. If storage is temporarily
  // unavailable the original admissions remain in memory until another save.
  private save(): Promise<void> {
    if (this.saving) return this.saving
    if (!this.staged.length) return Promise.resolve()
    const pending = this.staged.slice()
    const arrivals = this.arrivals
    const groups = new Map<Destination['storage'], Admission[]>()
    for (const entry of pending) {
      const group = groups.get(entry.storage)
      if (group) group.push(entry)
      else groups.set(entry.storage, [entry])
    }
    this.saving = (async () => {
      const saved = new Set<Admission>()
      for (const [storage, entries] of groups) {
        try {
          const store = await storage()
          const { accepted, paused, expired } = await store.update(state => {
            const before = state.authPause?.expiredEvents ?? 0
            const accepted = this.admit(state, entries)
            return { accepted, paused: Boolean(state.authPause), expired: (state.authPause?.expiredEvents ?? 0) - before }
          })
          this.scopeLimitReported.delete(storage)
          if (expired) console.warn('[NexusAPI telemetry] Paused events expired at capacity:', expired)
          if (storage === this.destination.storage && accepted < entries.length) {
            this.notify('Der lokale Speicher ist voll. Neue Ereignisse wurden abgelehnt.')
          } else if (storage === this.destination.storage && expired) this.notify()
          if (accepted < entries.length) {
            if (paused) console.warn('[NexusAPI telemetry] Paused outbox full, new events declined:', entries.length - accepted)
            else this.warn('Outbox capacity reached, new events declined')
          }
          for (const entry of entries) saved.add(entry)
        } catch (error) {
          if (error instanceof TelemetryScopeLimit && !this.scopeLimitReported.has(storage)) {
            this.scopeLimitReported.add(storage)
            if (storage === this.destination.storage) this.notify('Die lokalen Speicherbereiche sind belegt. Neue Ereignisse bleiben vorerst im Arbeitsspeicher.')
            console.warn('[NexusAPI telemetry] Outbox scope limit reached. New events are buffered in memory.')
          } else this.warn('Unable to persist queued events')
        }
      }
      this.staged = this.staged.filter(entry => !saved.has(entry))
      const active = this.staged.filter(entry => entry.storage === this.destination.storage)
      this.activeCount = active.length
      this.activeBytes = active.reduce((n, e) => n + e.bytes, 0)
      this.saving = undefined
      if (arrivals !== this.arrivals) void this.save()
    })()
    return this.saving
  }

  private admit(state: TelemetryOutboxState, entries: Admission[]) {
    let count = state.queue.length + state.batches.reduce((n, b) => n + b.count, 0)
    let bytes = state.queue.reduce((n, s) => n + byteLength(s), 0)
      + state.batches.reduce((n, b) => n + byteLength(b.body), 0)
    const incoming = entries.reduce((n, e) => n + e.bytes, 0)
    if (count + entries.length > this.options.maxQueueSize || bytes + incoming > this.options.maxQueueBytes) {
      const now = Date.now()
      state.batches = state.batches.filter(batch => {
        const expiry = JSON.parse(batch.body).sentAt + replayWindowMs
        if (batch.leaseUntil > now || !(expiry <= now)) return true
        if (state.authPause?.batchId === batch.id) state.authPause.expiredEvents += batch.count
        count -= batch.count
        bytes -= byteLength(batch.body)
        return false
      })
    }
    let accepted = 0
    for (const entry of entries) {
      if (count >= this.options.maxQueueSize || bytes + entry.bytes > this.options.maxQueueBytes) break
      state.queue.push(entry.text)
      count++
      bytes += entry.bytes
      accepted++
    }
    return accepted
  }

  private prefix(appId: string, appVersion: string, sentAt: number) {
    const envelope = JSON.stringify({ appId, appVersion, sentAt })
    return envelope.slice(0, -1) + ',"events":['
  }

  private seal(state: TelemetryOutboxState, appId: string, now: number): TelemetryOutboxBatch | undefined {
    if (!state.queue.length) return
    const { appVersion } = JSON.parse(state.queue[0])
    const prefix = this.prefix(appId, appVersion, now)
    let bytes = byteLength(prefix) + 2
    const events: string[] = []
    for (const entry of state.queue) {
      const saved = JSON.parse(entry)
      if (saved.appVersion !== appVersion || events.length >= this.options.maxBatchSize) break
      const event = JSON.stringify(saved.event)
      bytes += byteLength(event) + (events.length ? 1 : 0)
      if (bytes > maxBodyBytes) break
      events.push(event)
    }
    const count = events.length
    if (!count) return
    const batch: TelemetryOutboxBatch = {
      id: telemetryUuid(), body: prefix + events.join(',') + ']}', count,
      attempts: 0, maxAttempts: 1 + this.options.maxFlushRetries, parked: false,
      nextAt: 0, leaseOwner: null, leaseUntil: 0,
    }
    state.queue.splice(0, count)
    state.batches.push(batch)
    return batch
  }

  private claim(state: TelemetryOutboxState, destination: Destination, afterAuthentication: boolean): Claim | undefined {
    if (!this.active || destination !== this.destination || offline()) return
    // A regular flush cannot clear an authorization failure, including after restart.
    if (Boolean(state.authPause) !== afterAuthentication) return
    const now = Date.now()
    if (state.batches.some(b => b.leaseOwner && b.leaseUntil > now)) return
    for (const batch of state.batches) {
      batch.leaseOwner = null
      batch.leaseUntil = 0
      if (batch.attempts >= batch.maxAttempts || !withinReplayWindow(batch, now)) batch.parked = true
    }
    if ((state.throttleUntil ?? 0) > now) return
    delete state.throttleUntil
    const denied = state.batches.find(b => b.id === state.authPause?.batchId)
    if (denied && JSON.parse(denied.body).sentAt > now) return
    const retryDenied = denied && withinReplayWindow(denied, now)
    const batch = (retryDenied ? denied : state.batches.find(b => !b.parked))
      ?? this.seal(state, destination.context.appId, now)
    if (!batch || batch.nextAt > now) return
    if (retryDenied) {
      batch.parked = false
      if (batch.attempts >= batch.maxAttempts) batch.attempts = 0
    }
    batch.attempts++
    batch.leaseOwner = telemetryUuid()
    batch.leaseUntil = now + this.options.requestTimeoutMs + 30_000
    const expires = JSON.parse(batch.body).sentAt + replayWindowMs
    return { id: batch.id, body: batch.body, owner: batch.leaseOwner, validUntil: Math.min(batch.leaseUntil, expires) }
  }

  flush(afterAuthentication = false): Promise<void> {
    if (this.inFlight) return this.inFlight
    const destination = this.destination
    const { token, ingestKey, baseUrl } = destination.context
    if (!this.active || !baseUrl || (!token && !ingestKey)) return Promise.resolve()
    const send = () => this.deliver(destination, afterAuthentication)
    this.inFlight = (this.options.authorize ? this.options.authorize(send, afterAuthentication) : send())
      .catch(() => this.warn('Delivery state unavailable'))
      .finally(() => { this.inFlight = undefined })
    return this.inFlight
  }

  private async deliver(destination: Destination, afterAuthentication: boolean) {
    await this.save()
    if (this.saving) await this.saving
    if (destination !== this.destination || !this.active || offline()) return
    const store = await this.deliveryStore(destination)
    const claim = await store.update(state => this.claim(state, destination, afterAuthentication))
    if (!claim) return
    const owned = (b: TelemetryOutboxBatch) => b.id === claim.id && b.leaseOwner === claim.owner
    if (destination !== this.destination || !this.active || offline() || (!afterAuthentication && this.options.suspended?.())
      || Date.now() >= claim.validUntil) {
      await store.update(state => {
        const batch = state.batches.find(owned)
        if (batch) {
          batch.leaseOwner = null
          batch.leaseUntil = 0
          batch.attempts--
        }
      })
      return
    }
    let response: Response | undefined
    const context = destination.context
    try {
      response = await abortableFetch(context.baseUrl + '/api/v1/events/batch', {
        method: 'POST', credentials: 'omit', headers: { ...buildWriteHeaders(context, context.appId), 'Idempotency-Key': claim.id },
        body: claim.body,
      }, this.options.requestTimeoutMs, this.options.fetchImpl)
    } catch {
      // The server may have committed before the connection failed.
    }
    const status = response?.status
    if (status === 401 || status === 403) {
      console.warn('[NexusAPI telemetry] Authorization required. Batch retained. HTTP', status)
      this.pendingPauses.set(store.id, { id: claim.id, owner: claim.owner, status })
      try {
        await this.persistPause(store)
      } catch {
        // One local retry before returning. A continuing failure fences this scope
        // in memory, including moves away from and back to the same credentials.
        await this.persistPause(store)
      }
      if (destination === this.destination) this.notify()
      return
    }
    const terminal = status !== undefined && status >= 400 && status < 500
      && status !== 408 && status !== 425 && status !== 429
    const now = Date.now()
    const until = response ? retryAfter(response, now) : 0
    const retired = await store.update(state => {
      const index = state.batches.findIndex(owned)
      if (index < 0) return 0
      const batch = state.batches[index]
      batch.leaseOwner = null
      batch.leaseUntil = 0
      if (status === 202 || terminal) {
        state.batches.splice(index, 1)
        const expired = status === 202 ? retirePreviousDenial(state, batch.id, now) : 0
        if (status === 202) delete state.authPause
        return expired
      }
      const delay = Math.min(maxBackoffMs, this.options.flushRetryBaseMs * 2 ** (batch.attempts - 1))
      batch.nextAt = Math.max(now + delay, until)
      if (status === 429 || status === 503) state.throttleUntil = batch.nextAt
      batch.parked = batch.attempts >= batch.maxAttempts
      return 0
    })
    if (afterAuthentication && destination === this.destination) {
      this.notify(retired ? 'Abgelaufene Ereignisse wurden verworfen: ' + retired : undefined)
    }
    if (retired) console.warn('[NexusAPI telemetry] Expired events retired during authorization recovery:', retired)
    if (terminal && afterAuthentication) console.warn('[NexusAPI telemetry] Recovery batch rejected. HTTP', status)
    else if (terminal) this.warn('Batch rejected with HTTP ' + status)
  }

  async retryPending() {
    const destination = this.destination
    const { token, ingestKey, baseUrl } = destination.context
    if (!this.active || !baseUrl || (!token && !ingestKey)) return
    try {
      const store = await this.deliveryStore(destination)
      await store.update(state => {
        if (!this.active || destination !== this.destination || state.authPause) return
        const now = Date.now()
        for (const batch of state.batches) {
          if (!withinReplayWindow(batch, now) || (batch.leaseOwner && batch.leaseUntil > now)) continue
          if (!batch.parked && batch.attempts < batch.maxAttempts) continue
          batch.leaseOwner = null
          batch.leaseUntil = 0
          batch.parked = false
          batch.attempts = 0
          batch.nextAt = 0
        }
      })
    } catch {
      this.warn('Unable to resume pending telemetry')
    }
  }

  async authenticationPause() {
    const destination = this.destination
    const { token, ingestKey } = destination.context
    if (!token && !ingestKey) return null
    const store = await this.deliveryStore(destination)
    const result = await store.update(state => {
      const pause = state.authPause
      if (!pause) return null
      const batch = state.batches.find(b => b.id === pause.batchId)
      return {
        status: pause.status,
        expiredEvents: pause.expiredEvents,
        pendingEvents: state.queue.length + state.batches.reduce((n, b) => n + b.count, 0),
        replayUntil: batch ? Number(JSON.parse(batch.body).sentAt) + replayWindowMs : null,
      }
    })
    return this.destination === destination ? result : null
  }

  async resumeAfterAuthentication() {
    const destination = this.destination
    let recovery = this.resuming
    if (recovery?.destination !== destination) {
      const operation = Promise.resolve(this.inFlight).then(() => {
        if (destination === this.destination && this.active) return this.flush(true)
      })
      this.resuming = recovery = { destination, operation }
    }
    try {
      await recovery.operation
      return this.destination === destination ? await this.authenticationPause() : null
    } finally {
      if (this.resuming === recovery) this.resuming = undefined
    }
  }
}
