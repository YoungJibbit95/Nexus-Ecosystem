import type { BetaCloud } from '@nexus/core/cloud/betaAccount'

const bridge = (window as Window & { api?: {
  integratedCloud?: boolean
  cloudBeta?: BetaCloud
} }).api

// Availability is not consent. The normal renderer boots the local selector,
// and only a remote-only selection skips the local catalog and account UI.
export const nativeCloud = bridge?.cloudBeta
export const integratedCloud = !!nativeCloud && bridge?.integratedCloud === true
export let cloudWorkspace = !integratedCloud && (import.meta.env.MODE === 'cloud-beta' || !!nativeCloud)
export function selectRemoteWorkspace() { cloudWorkspace = true }

export type OpenLocal = (id: string) => void
let launch: ((openLocal?: OpenLocal) => Promise<boolean>) | undefined
export function registerCloud(action: NonNullable<typeof launch>) { launch = action }
export const openMainCloud = integratedCloud
  ? (openLocal?: OpenLocal) => launch?.(openLocal) ?? Promise.resolve(false)
  : undefined
