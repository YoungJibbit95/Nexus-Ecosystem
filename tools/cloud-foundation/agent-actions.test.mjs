import test from 'node:test'
import assert from 'node:assert/strict'
import { BetaSession } from '../../packages/nexus-core/src/cloud/betaSession.ts'
import { agentBrief, applyAgentAction, bindAgentRuntime } from '../../packages/nexus-core/src/cloud/agentActions.ts'

const future = () => new Date(Date.now() + 600000).toISOString()
const action = (kind = 'task') => ({ id: crypto.randomUUID(), kind, title: 'Review', content: 'Private draft', datetime: future() })

async function fixture(client = 'main') {
  const identity = { account: 'fixture', username: 'test', role: 'developer', expiresAt: Date.now() + 600000 }
  const workspace = { id: crypto.randomUUID(), name: 'Selected', planTier: 'pro', agentEligible: true, connectionStatus: 'ready' }
  const agent = { id: crypto.randomUUID(), name: 'ChatGPT', agentEligible: true, workspaceWide: true, status: 'connected',
    scopes: ['notes:read','notes:create','planning:propose'], expiresAt: future() }
  const requests = [], writes = []
  const native = {
    profile: async () => ({ beta: true }),
    login: async () => identity,
    refresh: async () => identity,
    workspaces: async input => { requests.push(input); return { items: [workspace] } },
    connections: async input => { requests.push(input); return { items: [agent] } },
    open: async () => ({ session: 'fixture', device: crypto.randomUUID() }),
    close: async () => {}, signOut: async () => {},
  }
  const snapshot = { generation: 'g1', revision: 1, receipts: {} }
  const execute = async command => {
    writes.push(command)
    if (command.expected.revision !== snapshot.revision) return { ok: false, code: 'stale' }
    snapshot.receipts[command.key] = { ids: ['new-id'] }
    snapshot.revision++
    return { ok: true, acknowledged: true, replayed: false,
      ...command.kind === 'capture-task' ? { ids: ['new-id'] } : { id: 'new-id' } }
  }
  const runtime = bindAgentRuntime({
    notes: () => [], start: () => () => {}, save: async () => true,
  }, { getSnapshot: () => snapshot, commandOwner: { execute } }, { execute })
  const session = new BetaSession(native, client, async () => runtime, () => {}, () => {},
    { getItem() {}, setItem() {}, removeItem() {} })
  await session.begin(true)
  const linked = await session.connect(workspace, true)
  const apply = (draft, confirmed = true) => applyAgentAction(session, linked, agent, draft, confirmed)
  return { apply, requests, writes, linked, agent, workspace, session, native, snapshot }
}

for (const client of ['main','mobile']) test(client + ' routes explicit confirmations through the linked workspace and its command owners', async () => {
  const { apply, writes, requests, workspace } = await fixture(client)
  const reminder = action('reminder')
  for (const draft of [action(), action('note'), reminder]) {
    const result = await apply({ ...draft, tags: ['ignore'], status: 'done', repeat: 'daily', workspace: 'other' })
    assert.deepEqual(result, { ok: true, id: 'new-id' })
    assert.deepEqual(requests.splice(0), [{ account: 'fixture' }, { account: 'fixture', workspace: workspace.id }])
    assert.equal(writes.at(-1).key, 'agent:' + draft.id)
    assert.deepEqual(writes.at(-1).expected, { generation: 'g1', revision: writes.length })
  }
  assert.deepEqual(writes.map(x => [x.kind, x.fields]), [
    ['capture-task', { title: 'Review', desc: 'Private draft' }],
    ['capture-note', { title: 'Review', content: 'Private draft' }],
    ['capture-reminder', { title: 'Review', msg: 'Private draft', datetime: reminder.datetime, repeat: 'none' }],
  ])
})

test('no implicit acceptance, malformed drafts or overdue reminders', async () => {
  const { apply, requests, writes } = await fixture()
  assert.equal((await apply(action(), false)).code, 'unconfirmed')
  for (const invalid of [{ id: 'invalid' }, { title: '  ' }, { title: 'x'.repeat(161) }, { kind: 'edit' },
    { content: '€'.repeat(5400) }, { kind: 'reminder', datetime: '2025-01-01' },
    { kind: 'reminder', datetime: new Date(0).toISOString() }]) {
    assert.equal((await apply({ ...action(), ...invalid })).code, 'invalid')
  }
  assert.deepEqual([requests, writes], [[], []])
})

test('a double tap, replay or mutated preview cannot write twice', async () => {
  const { apply, writes } = await fixture()
  const draft = action()
  const first = apply(draft)
  draft.title = 'Changed after confirmation'
  assert.equal((await apply(draft)).code, 'duplicate')
  assert.equal((await first).ok, true)
  assert.equal((await apply({ ...draft, kind: 'note' })).code, 'duplicate')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].fields.title, 'Review')
})

test('both current access and the reviewed grant must cover this exact action', async () => {
  const { apply, native, agent, workspace, writes } = await fixture()
  for (const patch of [{ id: 'another' }, { status: 'pending' }, { agentEligible: false },
    { expiresAt: new Date(0).toISOString() }, { scopes: ['notes:read'] }]) {
    native.connections = async () => ({ items: [{ ...agent, ...patch }] })
    assert.equal((await apply(action())).code, 'permission')
    assert.equal((await apply(action('note'))).code, 'permission')
  }
  native.connections = async () => ({ items: [agent] })
  for (const patch of [{ id: 'another' }, { planTier: undefined }, { connectionStatus: 'disabled' }, { agentEligible: false }]) {
    native.workspaces = async () => ({ items: [{ ...workspace, ...patch }] })
    assert.equal((await apply(action())).code, 'permission')
  }
  native.workspaces = async () => ({ items: [workspace] })
  agent.scopes = ['notes:read', 'notes:write']
  assert.equal((await apply(action('note'))).code, 'permission')
  assert.equal((await apply(action('reminder'))).code, 'permission')
  assert.equal(writes.length, 0)
})

test('failed save, stale revision, session mismatch and logout while checking fail closed', async () => {
  const { apply, linked, session, agent, native, snapshot, writes } = await fixture()
  assert.equal((await applyAgentAction(session, { ...linked }, agent, action(), true)).code, 'inactive')
  linked.runtime.save = async () => false
  assert.equal((await apply(action())).code, 'storage')
  assert.equal(writes.length, 0)
  linked.runtime.save = async () => { snapshot.revision++; return true }
  assert.equal((await apply(action())).code, 'storage')
  assert.deepEqual(snapshot.receipts, {})
  linked.runtime.save = async () => true
  native.connections = async () => { await session.exit('logout'); return { items: [agent] } }
  assert.equal((await apply(action())).code, 'inactive')
  assert.equal(writes.length, 1)
})

test('revoked role or a failed permission check never triggers a local write', async () => {
  const { apply, native, writes } = await fixture()
  native.connections = async () => { throw new Error('offline') }
  assert.equal((await apply(action())).code, 'inactive')
  native.refresh = async () => ({ ...await native.login(), role: 'guest' })
  assert.equal((await apply(action())).code, 'inactive')
  assert.equal(writes.length, 0)
})

test('local brief is bounded and excludes unrelated fields', () => {
  const record = { id: 'local', title: 'Title', status: 'todo', deadline: '2027-01-01', content: 'a'.repeat(4000), other: 'private' }
  const items = Array(100).fill(record)
  const brief = agentBrief({ notes: items, tasks: items })
  assert.equal(brief.notes.length, 80)
  assert.equal(brief.tasks.length, 80)
  assert.deepEqual(brief.tasks[0], { id: 'local', title: 'Title', status: 'todo', due: '2027-01-01' })
  assert.deepEqual(brief.notes[0], { id: 'local', title: 'Title', content: 'a'.repeat(1500) })
  assert.equal(record.content.length, 4000)
})
