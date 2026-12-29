import type { Workspace } from './betaAccount'

type Link = { local: string, scope: string, paused: boolean }
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>
const key = 'nx-main-cloud-projects-v1'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

// No filenames, account names, tokens or server IDs. scope is localScope()
// for this client, account and remote. It is never a credential.
export class ProjectLinks {
  private readonly storage: StoragePort
  constructor(storage: StoragePort) { this.storage = storage }

  private read(): Link[] {
    const raw = this.storage.getItem(key)
    if (raw === null) return []
    const links: Link[] = JSON.parse(raw)
    const locals = new Set<string>(), scopes = new Set<string>()
    if (!Array.isArray(links)) throw Error('storage')
    for (const link of links) {
      if (!link || typeof link.local !== 'string' || typeof link.scope !== 'string' ||
          (link.local !== 'local' && !uuid.test(link.local)) || !uuid.test(link.scope) ||
          typeof link.paused !== 'boolean' || locals.has(link.local) || scopes.has(link.scope)) throw Error('storage')
      locals.add(link.local)
      scopes.add(link.scope)
    }
    return links
  }
  get(local: string) { return this.read().find(row => row.local === local) }
  owner(scope: string) { return this.read().find(row => row.scope === scope)?.local }

  // Set a durable reservation before pairing. A retry may only reuse the
  // same destination, never create another cloud copy or merge by name.
  reserve(local: string, scope: string) {
    const links = this.read()
    if ((local !== 'local' && !uuid.test(local)) || !uuid.test(scope) ||
        links.some(row => row.local === local || row.scope === scope)) throw Error('scope')
    this.storage.setItem(key, JSON.stringify([...links, { local, scope, paused: true }]))
  }
  check(local: string, scope: string, explicit: boolean) {
    const row = this.get(local)
    if (!row || row.scope !== scope || (!explicit && row.paused)) throw Error('unpaired')
  }
  pause(local: string, scope: string, paused: boolean) {
    const links = this.read()
    const row = links.find(item => item.local === local && item.scope === scope)
    if (!row) throw Error('unpaired')
    row.paused = paused
    this.storage.setItem(key, JSON.stringify(links))
  }
}

export type MainCloud = {
  links: ProjectLinks
  project?: Workspace
  mobile?: boolean
  preferAgent?: boolean
  openOnDevice?: () => void
  openLocal?: (local: string) => void
  auto: boolean
  applyTheme?: (node: HTMLElement) => () => void
  dismiss: (message: string, renew: boolean) => void
}
