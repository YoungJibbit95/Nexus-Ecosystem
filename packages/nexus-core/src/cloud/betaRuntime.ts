import type { createApplicationCommandOwner } from '../application/applicationCommands'
import { agentBrief, bindAgentRuntime } from './agentActions'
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
    planning: Args[5], local: Args[6] & { canvas: Hydratable, collections: Hydratable, reminders: { drain(): Promise<unknown> } },
    capture: ReturnType<typeof createApplicationCommandOwner>): Promise<BetaRuntime> {
  const operation = new AbortController()
  const timeout = setTimeout(() => operation.abort(), 20_000)
  try {
    await readyForSync([app, local.canvas, local.collections], operation.signal)
    await planning.commandOwner.ready()
    if (planning.getError()) throw new Error('storage')
  } finally { clearTimeout(timeout) }
  return bindAgentRuntime({
    agentBrief: () => agentBrief(app.getState()),
    notes: () => app.getState().notes.map(({ id, title }) => ({ id, title })),
    hubFiles() {
      const {notes,codes} = app.getState()
      const canvases: { id:string, name:string, updated?:string }[] = local.canvas.getState().canvases ?? []
      return [
        ...notes.map(({id,title,updated}) => ({ id, title, updated, kind:'note' as const })),
        ...(codes ?? []).map(({id,name,updated}) => ({ id, title:name, updated, kind:'code' as const })),
        ...canvases.map(({id,name,updated}) => ({ id, title:name, updated, kind:'canvas' as const })),
      ]
    },
    openCode(id) {
      const state = app.getState()
      if (workspaceOperation.isActive() || !state.codes?.some(c=>c.id===id)) return
      const open = state.openCodeIds ?? []
      app.setState({activeCodeId:id, openCodeIds:open.includes(id) ? open : [...open,id]})
    },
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
      await capture.drain()
      await local.reminders.drain()
      return persistenceRegistry.flush()
    },
  }, planning, capture)
}
