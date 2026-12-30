import type { Workspace } from './betaAccount'

// One JS context owns exactly one set of persisted stores. Account changes
// tear down the context. No profile or service credential enters web storage.
let scope: Workspace | undefined
export function bindBetaScope(value: Workspace) {
  if (scope || !value.id || value.id === 'local') throw new Error('workspace')
  scope = Object.freeze({ id: value.id, name: value.name })
}
export const betaScope = () => scope
export const openCloudSettings = () => window.dispatchEvent(new CustomEvent('nexus-cloud-settings',{detail:'sync'}))
export const switchCloudWorkspace = () => window.dispatchEvent(new Event('nexus-cloud-switch'))
