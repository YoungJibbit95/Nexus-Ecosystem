import type { NexusAppId } from '../../types'
import { createTelemetryOutbox, type TelemetryOutboxState } from './telemetry-outbox'

export { telemetryUuid } from './telemetry-outbox'

/** Captured identity and headers for a single delivery context. */
export interface TelemetryContext {
  appId: NexusAppId
  baseUrl: string
  token: string
  ingestKey: string
  deviceId: string
  deviceLabel: string
}

/** Grants access only to the outbox for the resolved context. */
export interface TelemetryScope {
  readonly id: string
  update<T>(mutate: (state: TelemetryOutboxState) => T): Promise<T>
}

const encoder = new TextEncoder()
const salt = encoder.encode('nexus-control/telemetry-outbox/hkdf-sha256/v1')

/** One factory per client. The caller keeps the handle for the active destination. */
export class TelemetryScopeFactory {
  private readonly outbox = createTelemetryOutbox()
  private readonly memory = createTelemetryOutbox({ memoryOnly: true })
  private readonly subtle = globalThis.crypto?.subtle
  private epoch = 0

  async open(context: TelemetryContext): Promise<TelemetryScope> {
    const subtle = this.subtle
    if (!subtle) {
      // This handle is client-local. Returning to an earlier identity starts a new
      // epoch, and the private storage key contains no credential or device data.
      const epoch = String(++this.epoch)
      return { id: 'memory:' + epoch, update: mutate => this.memory.update(epoch, mutate) }
    }

    const identity = JSON.stringify([context.appId, context.baseUrl, context.deviceId, context.token, context.ingestKey])
    const material = await subtle.importKey('raw', encoder.encode(identity), 'HKDF', false, ['deriveBits', 'deriveKey'])
    const parameters = (purpose: string) => ({
      name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('nexus-control/telemetry-outbox/v1/' + purpose),
    })
    const bits = await subtle.deriveBits(parameters('scope-id'), material, 256)
    const scope = Array.from(new Uint8Array(bits), byte => byte.toString(16).padStart(2, '0')).join('')
    return { id: scope, update: mutate => this.outbox.update(scope, mutate, material) }
  }
}
