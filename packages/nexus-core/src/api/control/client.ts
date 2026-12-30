import type {
  NexusCapabilityReport,
  NexusCompatibilityResult,
  NexusConnectionEvent,
  NexusFeatureCatalog,
  NexusPerformanceMetric,
  NexusReleaseSnapshot,
  NexusUiSchemaDocument,
  NexusUserTier,
  NexusViewAccessResult,
} from '../types'
import type {
  NexusBundleFetchOptions,
  NexusCatalogFetchOptions,
  NexusControlClientOptions,
  NexusFetchResult,
  NexusLayoutFetchOptions,
  NexusReleaseFetchOptions,
  NexusReleaseSubscriptionOptions,
  NexusViewAccessCheckOptions,
  NexusViewWarmupOptions,
  NexusViewWarmupResult,
} from './options'
import {
  NexusControlError,
  clamp,
  isBrowser,
  normalizeBaseUrl,
  normalizeReleaseChannel,
  normalizeUserId,
  normalizeUserTier,
  requestJsonWithPolicy,
  shouldSample,
} from './utils'
import { buildReadHeaders, clearRemoteCaches } from './client/common'
import { reportCapabilities } from './client/capabilities'
import { resolveFeatureCompatibility } from './client/compatibility'
import { fetchCatalog, fetchCurrentRelease, fetchLayoutSchema, fetchLiveBundle } from './client/fetch-v2'
import { showTelemetryStatus } from './client/telemetry-status'
import { TelemetryDelivery } from './client/flush'
import { subscribeReleaseUpdates } from './client/subscription'
import { deniedViewAccess, validateViewAccess } from './client/view-access'
import { warmupViewAccess } from './client/warmup'

const telemetryLimit = (value: number | undefined, fallback: number, min: number, max: number) =>
  clamp(value !== undefined && Number.isFinite(value) ? Math.floor(value) : fallback, min, max)

export class NexusControlClient {
  private appId: NexusControlClientOptions['appId']
  private appVersion: string
  private enabled: boolean
  private baseUrl: string
  private token: string
  private ingestKey: string
  private deviceId: string
  private deviceLabel: string
  private fetchImpl: NexusControlClientOptions['fetchImpl']
  private writeSession = { denied: false, parallel: false, probe: null as Promise<void> | null }
  private flushIntervalMs: number
  private requestTimeoutMs: number
  private requestDedupeEnabled: boolean
  private readRetryMax: number
  private readRetryBaseMs: number
  private readRetryMaxMs: number
  private sampleRate: number
  private debug: boolean
  private viewValidationEnabled: boolean
  private viewValidationFailOpen: boolean
  private viewValidationCacheMs: number
  private defaultUserId: string
  private defaultUsername: string
  private defaultUserTier: NexusUserTier
  private releasePollIntervalMs: number
  private defaultReleaseChannel: any
  private readonly telemetry: TelemetryDelivery
  private started = false
  private timer: ReturnType<typeof setInterval> | null = null
  private viewAccessCache = new Map<string, { expiresAt: number; result: NexusViewAccessResult }>()
  private catalogCache = new Map<string, { fetchedAt: number; etag: string | null; item: NexusFeatureCatalog }>()
  private layoutCache = new Map<string, { fetchedAt: number; etag: string | null; item: NexusUiSchemaDocument }>()
  private releaseCache = new Map<string, { fetchedAt: number; etag: string | null; item: NexusReleaseSnapshot }>()
  private inflightGetRequests = new Map<string, Promise<any>>()
  constructor(options: NexusControlClientOptions) {
    this.appId = options.appId
    this.appVersion = options.appVersion
    this.enabled = options.enabled ?? Boolean(options.baseUrl)
    this.baseUrl = normalizeBaseUrl(options.baseUrl)
    this.token = options.token ?? ''
    this.ingestKey = options.ingestKey ?? ''
    this.deviceId = String(options.deviceId ?? '').trim().slice(0, 120)
    this.deviceLabel = String(options.deviceLabel ?? '').trim().slice(0, 80)
    const transport = options.fetchImpl
    this.fetchImpl = async (url, init) => {
      const session = this.writeSession
      const recovering = session.denied
      // V2 capability reports also accept read-only sessions. The first
      // ingest request still needs its own check before warmup fans out.
      const ingest = init.method === 'POST' && !url.endsWith('/clients/capabilities')
      let response: Response
      try {
        response = await (transport ?? fetch)(url, init)
      } finally {
        if (ingest) session.parallel = true
      }
      if (init.method === 'POST' && this.token && !this.ingestKey && this.writeSession === session) {
        if (response.status === 401) {
          session.denied = true
          clearRemoteCaches(this)
        } else if (recovering && response.status === 202 && url.endsWith('/events/batch')) {
          // A persisted denial can only reach the network via explicit recovery.
          session.denied = false
        }
      }
      return response
    }
    this.flushIntervalMs = telemetryLimit(options.flushIntervalMs, 5_000, 1_000, 60_000)
    this.requestTimeoutMs = telemetryLimit(options.requestTimeoutMs, 4_000, 500, 30_000)
    this.requestDedupeEnabled = options.requestDedupeEnabled !== false
    this.readRetryMax = clamp(Math.floor(options.readRetryMax ?? 2), 0, 5)
    this.readRetryBaseMs = clamp(Math.floor(options.readRetryBaseMs ?? 220), 50, 2_000)
    this.readRetryMaxMs = clamp(Math.floor(options.readRetryMaxMs ?? 2_500), 200, 10_000)
    this.sampleRate = clamp(options.sampleRate ?? 1, 0, 1)
    this.debug = options.debug ?? false
    this.viewValidationEnabled = true
    this.viewValidationFailOpen = false
    this.viewValidationCacheMs = clamp(options.viewValidationCacheMs ?? 15_000, 0, 300_000)
    this.defaultUserId = normalizeUserId(options.defaultUserId || '')
    this.defaultUsername = normalizeUserId(options.defaultUsername || '')
    this.defaultUserTier = normalizeUserTier(options.defaultUserTier) || 'free'
    this.releasePollIntervalMs = clamp(Math.floor(options.releasePollIntervalMs ?? 15_000), 2_000, 120_000)
    this.defaultReleaseChannel = normalizeReleaseChannel(options.defaultReleaseChannel, 'production')
    this.telemetry = new TelemetryDelivery(this.telemetryContext(), {
      appVersion: this.appVersion,
      maxQueueSize: telemetryLimit(options.maxQueueSize, 500, 50, 5_000),
      maxQueueBytes: telemetryLimit(options.maxQueueBytes, 1_200_000, 64_000, 10_000_000),
      maxBatchSize: telemetryLimit(options.maxBatchSize, 150, 1, 1_000),
      maxFlushRetries: telemetryLimit(options.maxFlushRetries, 2, 0, 5),
      flushRetryBaseMs: telemetryLimit(options.flushRetryBaseMs, 300, 50, 3_000),
      requestTimeoutMs: this.requestTimeoutMs,
      fetchImpl: this.fetchImpl,
      suspended: () => this.writeSession.denied,
      authorize: (send, recovery) => recovery && this.writeSession.denied ? send() : this.write(send, () => undefined),
      debug: this.debug,
    })
  }
  // Probe once per bearer before the parallel startup writes. A 401 rejects
  // this credential for ingest, not the user's native Cloud login or public GETs.
  private async write<T>(send: () => Promise<T>, refused: (changed: boolean) => T | Promise<T>): Promise<T> {
    if (!this.token || this.ingestKey) return send()
    const session = this.writeSession
    while (session.probe) await session.probe
    if (session !== this.writeSession || session.denied) return refused(session !== this.writeSession)
    if (session.parallel) return send()
    let release!: () => void
    session.probe = new Promise<void>(resolve => { release = resolve })
    try {
      return await send()
    } finally {
      session.probe = null
      release()
    }
  }
  private changeDestination() {
    this.writeSession = { denied: false, parallel: false, probe: null }
    this.telemetry.change(this.telemetryContext())
  }
  private telemetryContext() {
    return { appId: this.appId, baseUrl: this.baseUrl, token: this.token, ingestKey: this.ingestKey,
      deviceId: this.deviceId, deviceLabel: this.deviceLabel }
  }
  start() {
    if (!this.enabled || !this.baseUrl) return
    this.telemetry.setActive(true)
    if (this.started || !isBrowser) return
    this.started = true
    this.timer = setInterval(() => { void this.flush() }, this.flushIntervalMs)
    if (this.debug) console.info(`[NexusAPI:${this.appId}] control client started`) // eslint-disable-line no-console
  }
  stop() {
    this.writeSession = { ...this.writeSession, probe: null }
    this.telemetry.setActive(false)
    if (!this.started) return
    this.started = false
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.debug) console.info(`[NexusAPI:${this.appId}] control client stopped`) // eslint-disable-line no-console
  }
  setToken(token: string) {
    const next = token || ''
    if (this.token !== next) {
      this.token = next
      this.changeDestination()
    }
    clearRemoteCaches(this)
  }
  setDeviceContext(input: { deviceId?: string; deviceLabel?: string } = {}) {
    const nextDeviceId = String(input.deviceId ?? '').trim().slice(0, 120)
    const nextDeviceLabel = String(input.deviceLabel ?? '').trim().slice(0, 80)
    if (nextDeviceId !== this.deviceId || nextDeviceLabel !== this.deviceLabel) {
      this.deviceId = nextDeviceId
      this.deviceLabel = nextDeviceLabel
      this.changeDestination()
      clearRemoteCaches(this)
    }
  }
  setBaseUrl(baseUrl: string) {
    const next = normalizeBaseUrl(baseUrl)
    if (this.baseUrl !== next) {
      this.baseUrl = next
      this.changeDestination()
    }
    this.enabled = Boolean(this.baseUrl)
    clearRemoteCaches(this)
  }
  ingestConnectionEvent(event: NexusConnectionEvent) {
    if (!this.enabled || !this.baseUrl || event.source !== this.appId || !shouldSample(this.sampleRate)) return
    this.telemetry.push(event)
  }
  ingestPerformanceMetric(metric: NexusPerformanceMetric) {
    if (!this.enabled || !this.baseUrl || metric.appId !== this.appId || !shouldSample(this.sampleRate)) return
    const wrapped: NexusConnectionEvent = {
      id: metric.id,
      timestamp: metric.timestamp,
      source: metric.appId,
      target: 'all',
      type: 'performance-metric',
      payload: metric,
    }
    this.telemetry.push(wrapped)
  }
  async fetchRemoteConfig() {
    if (!this.baseUrl || !this.token) return null
    try {
      const response = await requestJsonWithPolicy<any>(`${this.baseUrl}/api/v1/config/apps/${this.appId}`, {
        method: 'GET',
        fetchImpl: this.fetchImpl,
        headers: buildReadHeaders(this, this.appId),
        timeoutMs: this.requestTimeoutMs,
        maxRetries: this.readRetryMax,
        retryBaseMs: this.readRetryBaseMs,
        retryMaxMs: this.readRetryMaxMs,
        dedupeKey: this.requestDedupeEnabled ? `config:${this.appId}` : '',
        dedupeMap: this.requestDedupeEnabled ? this.inflightGetRequests : undefined,
      })

      if (!response.ok || response.parseError) return null
      const item = response.data?.item ?? null
      return (item && typeof item === 'object') ? item : null
    } catch (error) {
      if (this.debug && error instanceof NexusControlError) {
        console.warn(`[NexusAPI:${this.appId}] config fetch failed (${error.code})`) // eslint-disable-line no-console
      }
      return null
    }
  }
  setViewValidationDefaults(options: { userId?: string; username?: string; userTier?: NexusUserTier } = {}) {
    if (options.userId != null) this.defaultUserId = normalizeUserId(options.userId)
    if (options.username != null) this.defaultUsername = normalizeUserId(options.username)
    if (options.userTier != null) {
      const nextTier = normalizeUserTier(options.userTier)
      if (nextTier) this.defaultUserTier = nextTier
    }
  }
  validateViewAccess(viewId: string, options: NexusViewAccessCheckOptions = {}): Promise<NexusViewAccessResult> {
    return this.write(() => validateViewAccess(this, viewId, options), changed => deniedViewAccess(this, viewId, options, changed))
  }
  warmupViewAccess(viewIds: string[], options: NexusViewWarmupOptions = {}): Promise<NexusViewWarmupResult> {
    return warmupViewAccess(this, viewIds, options)
  }
  fetchCatalog(options: NexusCatalogFetchOptions = {}): Promise<NexusFetchResult<NexusFeatureCatalog>> {
    return fetchCatalog(this, options)
  }
  fetchLayoutSchema(options: NexusLayoutFetchOptions = {}): Promise<NexusFetchResult<NexusUiSchemaDocument>> {
    return fetchLayoutSchema(this, options)
  }
  fetchCurrentRelease(options: NexusReleaseFetchOptions = {}): Promise<NexusFetchResult<NexusReleaseSnapshot>> {
    return fetchCurrentRelease(this, options)
  }
  fetchLiveBundle(options: NexusBundleFetchOptions = {}) {
    return fetchLiveBundle(this, options)
  }
  resolveFeatureCompatibility(input: {
    appId?: any
    appVersion?: string
    channel?: any
    catalog?: NexusFeatureCatalog | null
    layoutSchema?: NexusUiSchemaDocument | null
    release?: NexusReleaseSnapshot | null
  } = {}): NexusCompatibilityResult {
    return resolveFeatureCompatibility(this, input)
  }
  reportCapabilities(report: Partial<NexusCapabilityReport> = {}) {
    return this.write(() => reportCapabilities(this, report),
      changed => ({ ok: false, status: changed ? 0 : 401, item: null, errorCode: changed ? 'SESSION_CHANGED' : 'HTTP_401' }))
  }
  subscribeReleaseUpdates(options: NexusReleaseSubscriptionOptions = {}, listener: (event: any) => void) {
    return subscribeReleaseUpdates(this, options, listener)
  }
  /** Re-arm exhausted batches in the current credential scope after explicit recovery. */
  retryPendingTelemetry() {
    return this.enabled ? this.telemetry.retryPending() : Promise.resolve()
  }
  showTelemetryStatus() {
    if (!this.enabled || typeof document === 'undefined') return () => {}
    return showTelemetryStatus(this.telemetry, this.appId === 'mobile' && !!this.ingestKey && !this.token)
  }
  /** Inspect a persisted 401/403 in the current credential scope without sending. */
  getTelemetryAuthenticationPause() {
    return this.enabled ? this.telemetry.authenticationPause() : Promise.resolve(null)
  }
  /** Make one authorized recovery attempt in this exact scope after authentication is restored. */
  resumeTelemetryAfterAuthentication() {
    return this.enabled ? this.telemetry.resumeAfterAuthentication() : Promise.resolve(null)
  }
  async flush() {
    if (this.enabled) await this.telemetry.flush()
  }
}
