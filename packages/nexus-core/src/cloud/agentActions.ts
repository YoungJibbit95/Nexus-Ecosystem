import type { createApplicationCommandOwner } from '../application/applicationCommands'
import type { createBrowserPlanningStore } from '../planning/browserPlanningStore'
import type { Connection, Workspace } from './betaAccount'
import type { BetaRuntime, BetaSession, Linked } from './betaSession'
import { activeAgents } from './hubGate.ts'

export type AgentAction = { id: string, title: string, content?: string } &
  ({ kind: 'task' | 'note' } | { kind: 'reminder', datetime: string })
export type AgentActionResult = { ok: true, id: string } |
  { ok: false, code: 'invalid' | 'permission' | 'inactive' | 'storage' | 'unconfirmed' | 'duplicate' }

type Planning = ReturnType<typeof createBrowserPlanningStore>
type Capture = ReturnType<typeof createApplicationCommandOwner>
type BriefSource = {
  tasks: { id: string, title: string, status: string, deadline?: string }[]
  notes: { id: string, title: string, content: string }[]
}

// Local only. Never return mutable store records, file attachments or unrelated metadata.
export function agentBrief(state: BriefSource) {
  return {
    tasks: state.tasks.slice(0, 80).map(({ id, title, status, deadline }) => ({
      id, title: title.slice(0, 160), status, ...(deadline ? { due: deadline } : {}),
    })),
    notes: state.notes.slice(0, 80).map(({ id, title, content }) => ({
      id, title: title.slice(0, 160), content: content.slice(0, 1500),
    })),
  }
}

// Keep privileged command owners off the public runtime object. Both owners use
// the same durable planning receipts and reject stale workspace generations.
const owners = new WeakMap<BetaRuntime, { planning: Planning, capture: Capture, pending: Set<string> }>()
export function bindAgentRuntime(runtime: BetaRuntime, planning: Planning, capture: Capture) {
  owners.set(runtime, { planning, capture, pending: new Set() })
  return runtime
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function validTime(value: string) {
  return typeof value === 'string' && Date.parse(value) > Date.now() && new Date(value).toISOString() === value
}

export async function applyAgentAction(session: BetaSession, linked: Linked, agent: Connection,
    draft: AgentAction, confirmed: boolean): Promise<AgentActionResult> {
  if (confirmed !== true) return { ok: false, code: 'unconfirmed' }
  const owner = owners.get(linked.runtime)
  if (!owner || !session.isLinked(linked)) return { ok: false, code: 'inactive' }
  if (!draft) return { ok: false, code: 'invalid' }
  const { id, title, kind, content = '' } = draft
  const datetime = draft.kind === 'reminder' ? draft.datetime : ''
  if (typeof id !== 'string' || !uuid.test(id) || !['note','task','reminder'].includes(kind) ||
      typeof title !== 'string' || !title.trim() || title.trim().length > 160 ||
      typeof content !== 'string' || content.length > 16000 || new TextEncoder().encode(content).length > 16000 ||
      (kind === 'reminder' && !validTime(datetime))) return { ok: false, code: 'invalid' }

  const scope = kind === 'note' ? 'notes:create' : 'planning:propose'
  const { account } = linked.auth
  const workspace = linked.workspace.id
  const connection = agent.id
  if (!agent.scopes.includes(scope)) return { ok: false, code: 'permission' }

  const { planning, capture, pending } = owner
  const key = 'agent:' + id.toLowerCase()
  const { generation, revision, receipts } = planning.getSnapshot()
  if (pending.has(key) || Object.prototype.hasOwnProperty.call(receipts, key)) return { ok: false, code: 'duplicate' }
  pending.add(key)
  try {
    if (!await linked.runtime.save()) return { ok: false, code: 'storage' }
    if (!session.isLinked(linked)) return { ok: false, code: 'inactive' }
    // Check membership and the exact grant again at confirmation. No chat text,
    // draft fields or brief are passed to these requests.
    try {
      const auth = await session.refresh()
      const { items }: { items: Workspace[] } = await session.native.workspaces({ account })
      if (!session.isLinked(linked)) return { ok: false, code: 'inactive' }
      const current = items.find(item => item.id === workspace)
      if (!activeAgents(auth, current, [agent]).length) return { ok: false, code: 'permission' }
      const grants = await session.native.connections({ account, workspace })
      if (!session.isLinked(linked)) return { ok: false, code: 'inactive' }
      const fresh = grants.items.find(item => item.id === connection)
      if (!fresh || !fresh.scopes.includes(scope) || !activeAgents(auth, current, [fresh]).length ||
          !(Date.parse(agent.expiresAt) > Date.now()))
        return { ok: false, code: 'permission' }
    } catch { return { ok: false, code: 'inactive' } }

    if (kind === 'reminder' && !validTime(datetime)) return { ok: false, code: 'invalid' }
    const base = { key, expected: { generation, revision } }
    const result = kind === 'task'
      ? await planning.commandOwner.execute({ ...base, kind: 'capture-task', fields: { title, desc: content } })
      : kind === 'note'
        ? await capture.execute({ ...base, kind: 'capture-note', fields: { title, content } })
        : await capture.execute({ ...base, kind: 'capture-reminder', fields: { title, msg: content, datetime, repeat: 'none' } })
    if (result.ok === false) return { ok: false, code: result.code === 'validation' ? 'invalid' : 'storage' }
    if (result.replayed) return { ok: false, code: 'duplicate' }
    const created = 'ids' in result ? result.ids[0] : result.id
    if (!result.acknowledged || !created) return { ok: false, code: 'storage' }
    if (typeof window !== 'undefined' && session.isLinked(linked)) window.dispatchEvent(new Event('nexus-cloud-sync'))
    return { ok: true, id: created }
  } catch {
    return { ok: false, code: 'storage' }
  } finally { pending.delete(key) }
}
