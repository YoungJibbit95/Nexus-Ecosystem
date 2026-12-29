import { draftRegistry } from '../storage/draftRegistry'
import { persistenceRegistry } from '../storage/browserPersistence'
import { workspaceOperation } from '../storage/workspaceOperation'
import type { BetaRuntime } from './betaSession'
import { startWorkspaceSync } from './workspaceSync'
import { readyForSync } from './workspaceStore'
import { openCloudSettings } from './betaScope'

type Hydratable = Parameters<typeof readyForSync>[0][number]
type Args = Parameters<typeof startWorkspaceSync>
export async function betaRuntime(scope: string, app: Args[3] & Hydratable,
    planning: Args[5], local: Args[6] & { canvas: Hydratable, collections: Hydratable, reminders: { drain(): Promise<unknown> } }): Promise<BetaRuntime> {
  const operation = new AbortController()
  const timeout = setTimeout(() => operation.abort(), 20_000)
  try {
    await readyForSync([app, local.canvas, local.collections], operation.signal)
    await planning.commandOwner.ready()
    if (planning.getError()) throw new Error('storage')
  } finally { clearTimeout(timeout) }
  return {
    notes: () => app.getState().notes.map(({ id, title }) => ({ id, title })),
    importCopy(title, content) {
      if (workspaceOperation.isActive() || !title || !content || new TextEncoder().encode(content).length > 16000) throw new Error('storage')
      draftRegistry.flush()
      const current = app.getState().notes
      const now = new Date().toISOString()
      const id = crypto.randomUUID()
      const note = { id, title, content, created: now, updated: now, tags: [], dirty: false }
      app.setState({ notes: [note, ...current], activeNoteId: id, openNoteIds: [id, ...app.getState().openNoteIds] })
      window.dispatchEvent(new Event('nexus-cloud-sync'))
    },
    start(channel, account) {
      return startWorkspaceSync(channel.client, { user: { id: account.account }, expiresAt: account.expiresAt },
        scope, app, { ...channel, openSettings: openCloudSettings }, planning, local)
    },
    async save() {
      if (workspaceOperation.isActive()) return false
      draftRegistry.flush()
      await planning.commandOwner.drain()
      await local.reminders.drain()
      return persistenceRegistry.flush()
    },
  }
}
