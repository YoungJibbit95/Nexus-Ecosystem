import { betaScope } from '../../../packages/nexus-core/src/cloud/betaScope.ts'
export type MobileWorkspace = { id: string; name: string }
type Catalog = { active: string; items: MobileWorkspace[] }
const catalogKey = 'nx-mobile-catalog-v1'
const local = { id: 'local', name: 'Auf diesem Gerät' }
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

export function parseCatalog(raw: string | null): Catalog {
  if (raw === null) return { active: local.id, items: [local] }
  const value = JSON.parse(raw)
  if (!Array.isArray(value?.items) || !value.items.length || value.items[0]?.id !== local.id ||
      value.items.some((item: MobileWorkspace, i: number) => !item || typeof item.name !== 'string' || !item.name.trim() ||
        (i > 0 && (typeof item.id !== 'string' || !uuid.test(item.id)))) ||
      new Set(value.items.map((item: MobileWorkspace) => item.id)).size !== value.items.length ||
      !value.items.some((item: MobileWorkspace) => item.id === value.active)) {
    throw new Error('Die Workspace-Liste ist beschädigt. Die lokalen Daten bleiben erhalten.')
  }
  return value
}
export function readWorkspaces() {
  const beta = betaScope()
  if (beta) return { active: beta.id, items: [beta] }
  return parseCatalog(typeof window === 'undefined' ? null : window.localStorage.getItem(catalogKey))
}

// The iPhone's explicit local choice answers the invitation for this workspace only.
export function rememberLocalChoice(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string, linked: boolean) {
  if (!linked && storage.getItem(key) === null) storage.setItem(key, 'local')
}

// Scope is immutable for the lifetime of the JS context. All stores, journals
// and pending operations stay attached to their original workspace until reload.
function initialWorkspace() {
  try {
    const catalog = readWorkspaces()
    return catalog.items.find(item => item.id === catalog.active)!
  } catch { return local }
}
export const workspace = betaScope() ?? initialWorkspace()
export const localWorkspace = workspace.id === local.id
export const scopedKey = (name: string) => localWorkspace ? name : name + ':workspace:' + workspace.id
export function activateWorkspace(id: string | null, name: string) {
  if (betaScope()) throw new Error('Workspace im Cloud-Konto wechseln.')
  const catalog = readWorkspaces()
  if (id === null) {
    if (!name.trim() || name.length > 72) throw new Error('Bitte einen Namen mit bis zu 72 Zeichen eingeben.')
    if (catalog.items.some(item => item.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())) {
      throw new Error('Dieser Name wird bereits verwendet.')
    }
    id = crypto.randomUUID()
    catalog.items.push({ id, name: name.trim() })
  }
  if (!catalog.items.some(item => item.id === id)) throw new Error('Workspace nicht gefunden.')
  window.localStorage.setItem(catalogKey, JSON.stringify({ active: id, items: catalog.items }))
}

export function ownsNotification(scope: string, extra?: { workspaceId?: unknown }) {
  return (extra?.workspaceId ?? local.id) === scope
}
