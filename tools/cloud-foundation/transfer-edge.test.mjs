import test from 'node:test'
import assert from 'node:assert/strict'
import { createReplica } from '../../packages/nexus-core/src/cloud/replica.ts'

const stamp = '2026-03-01T10:00:00Z'
const note = id => ({ id, title: id, content: 'text', tags: [], created: stamp, updated: stamp })
const ok = item => ({ status: 200, body: { ok: true, item: structuredClone(item) } })
const failure = (status, code, extra) => ({ status, body: { ok: false, error: { code, ...extra } } })

// Model the journal's pinned upper bound, compare-and-set and exact-key replay.
// Each device gets an independent local checkpoint and clock.
function cloud() {
  const rows = [], latest = new Map()
  const stream = crypto.randomUUID()
  function append({ id, ...value }) {
    const version = (latest.get('note:' + id)?.version ?? 0) + 1
    const row = { seq: rows.length + 1, kind: 'note', id, version, op: 'put', value }
    rows.push(row)
    latest.set('note:' + id, row)
    return row
  }
  function device(notes = []) {
    let disk, time = 10_000
    const calls = [], answers = new Map()
    const state = { notes, tasks: [], events: [], reminders: [], openNoteIds: [], activeNoteId: null }
    const store = { holdOccurrences: () => f.hold === true, getState: () => state, setState: patch => Object.assign(state, patch) }
    const journal = {
      read: async () => structuredClone(disk),
      write: async value => { disk = structuredClone(value) },
      replace: async (before, next) => {
        f.backup = structuredClone(before)
        disk = structuredClone(next)
      },
    }
    const f = { state, calls, journal, live: true, step: ms => { time += ms } }
    const request = async r => {
      calls.push(structuredClone(r))
      const reject = f.intercept?.(r)
      if (reject) return reject
      if (r.method === 'POST') {
        const { id, kind, key, op, baseVersion, value } = r.body
        const prior = answers.get(key)
        if (prior) return JSON.stringify(prior.job) === JSON.stringify(r.body)
          ? ok({ ...prior.ack, replayed: true }) : failure(409, 'conflict')
        if ((latest.get(kind + ':' + id)?.version ?? 0) !== baseVersion) return failure(409, 'conflict')
        const ack = { id, kind, seq: rows.length + 1, op, version: baseVersion + 1 }
        const row = op === 'put' ? { ...ack, value } : ack
        rows.push(row)
        latest.set(kind + ':' + id, row)
        answers.set(key, { ack, job: structuredClone(r.body) })
        f.afterAppend?.(row)
        return ok({ ...ack, replayed: false })
      }
      const params = new URLSearchParams(r.path.split('?')[1])
      const cursorIn = params.get('cursor')
      const [generation, pos, boundary] = cursorIn.split(':')
      if (cursorIn !== '0' && generation !== stream) return failure(409, 'conflict')
      const after = Number(pos ?? 0), through = Number(boundary ?? 0)
      const highWater = after === through ? rows.length : through
      const end = Math.min(highWater, after + Number(params.get('limit')))
      const cursor = end ? [stream, end, highWater].join(':') : '0'
      return ok({ changes: rows.slice(after, end), highWater, cursor, hasMore: end < highWater, noteBytes: f.noteBytes })
    }
    f.restart = () => createReplica(store, journal, request, async () => { f.flush?.(); return true }, () => f.live, () => time)
    f.sync = f.restart()
    return f
  }
  return { device, append, rows, latest }
}


test('completing a pinned download cannot mask later acknowledged uploads and a concurrent edit', async () => {
  const remote = cloud()
  for (let n = 0; n < 235; n++) remote.append(note('remote' + n))
  const a = remote.device(Array.from({ length: 24 }, (_, i) => note('local' + i)))
  const first = await a.sync()
  assert.equal(first.more, true)
  assert.ok(first.uploaded > 0 && first.pending > 0)
  remote.append({ ...note('remote0'), title: 'second device' })
  for (let i = 0; i < 10; i++) {
    a.step(15_000)
    const result = await a.sync()
    if (result.more || result.pending) continue
    assert.equal(result.sequence, remote.rows.length)
    assert.equal(result.highWater, result.sequence)
    assert.equal(a.state.notes.find(row => row.id === 'remote0').title, 'second device')
    assert.equal(result.remoteCount, remote.latest.size)
    return
  }
  assert.fail('download never caught up')
})

test('a duplicate ID cannot erase the other synchronized record across restart', async () => {
  const remote = cloud()
  const a = remote.device([note('a'), note('b')])
  await a.sync()
  a.state.notes[1].id = 'a'
  const result = await a.restart()()
  assert.ok(result.blocked.some(row => row.reason === 'id'))
  assert.equal(remote.latest.get('note:b').op, 'put')
  a.state.notes[1].id = 'b'
  const repaired = await a.restart()()
  assert.equal(repaired.blocked.length, 0)
  assert.equal(remote.rows.length, 2)
})

test('an invalid ID with an invalid payload must not imply a deletion', async () => {
  const remote = cloud()
  const a = remote.device([note('a')])
  await a.sync()
  Object.assign(a.state.notes[0], { id: 'invalid id', tags: [false] })
  const result = await a.restart()()
  assert.equal(result.blocked.length, 1)
  assert.equal(remote.latest.get('note:a').op, 'put')
  assert.equal(remote.rows.length, 1)
})

test('an interrupted multi-page recovery keeps the old checkpoint and never uploads an unconfirmed draft', async () => {
  const remote = cloud()
  const a = remote.device([note('draft')])
  for (let i = 0; i < 80; i++) remote.append(note('cloud' + i))
  a.intercept = () => failure(503, 'unavailable')
  await assert.rejects(a.sync(), { code: 'unavailable' })
  const before = await a.journal.read()
  let reads = 0
  a.intercept = () => ++reads === 2 ? failure(503, 'unavailable') : undefined
  await assert.rejects(a.sync.recover(), { code: 'unavailable' })
  assert.deepEqual(await a.journal.read(), before)
  assert.equal(a.backup, undefined)
  delete a.intercept
  await a.sync.recover()
  assert.deepEqual(a.backup, before)
  const restored = await a.journal.read()
  assert.equal(restored.sequence, 80)
  assert.equal(restored.conflicts.size, 81)
  assert.deepEqual(a.state.notes, [note('draft')])
  assert.ok(a.calls.slice(1).every(r => r.method === 'GET'))
  assert.equal(remote.rows.length, 80)
})

test('a late acknowledgement after disconnect is replayed once without losing an offline edit', async () => {
  const remote = cloud()
  const a = remote.device([note('shared')])
  a.afterAppend = () => { a.live = false }
  await assert.rejects(a.sync(), { code: 'unauthorized' })
  const before = await a.journal.read()
  const original = before.pending.get('note:shared')
  assert.equal(before.sequence, 0)
  assert.equal(remote.rows.length, 1)
  a.state.notes[0].title = 'offline edit'
  a.live = true
  delete a.afterAppend
  const resume = a.restart()
  await resume()
  a.step(15_000)
  await resume()
  assert.deepEqual(a.calls.filter(c => c.method === 'POST')[1].body, original)
  assert.equal(remote.rows.length, 2)
  assert.equal(remote.latest.get('note:shared').version, 2)
  const b = remote.device()
  await b.sync()
  assert.equal(b.state.notes[0].title, 'offline edit')
})

test('a rate limit on the next page retains the previous page and retries its successor without writes', async () => {
  const remote = cloud()
  for (let i = 0; i < 115; i++) remote.append(note('cloud' + i))
  const a = remote.device()
  let reads = 0
  a.intercept = () => ++reads === 2 ? failure(429, 'rate_limited', { retryAfterSeconds: 9 }) : undefined
  await assert.rejects(a.sync(), { code: 'rate_limited', retryAfterMs: 9000 })
  const checkpoint = await a.journal.read()
  assert.ok(checkpoint.sequence > 0 && checkpoint.sequence < 115)
  assert.equal(a.state.notes.length, checkpoint.sequence)
  a.step(1000)
  await assert.rejects(a.sync(), { code: 'rate_limited', retryAfterMs: 8000 })
  assert.equal(reads, 2)
  a.step(8000)
  const resumed = await a.sync()
  assert.equal(resumed.downloaded, 115)
  assert.equal(a.calls[2].path, a.calls[1].path)
  assert.equal((await a.journal.read()).sequence, 115)
  assert.equal(new Set(a.state.notes.map(row => row.id)).size, 115)
  assert.equal(a.state.notes.length, 115)
  assert.ok(a.calls.every(r => r.method === 'GET'))
})

test('concurrent edits converge only after reviewing the current remote revision', async () => {
  const remote = cloud()
  remote.append(note('shared'))
  const a = remote.device(), b = remote.device()
  await Promise.all([a.sync(), b.sync()])
  a.state.notes[0].title = 'a'
  b.state.notes[0].title = 'b'
  await a.sync()
  const previous = (await b.sync()).conflicts[0]
  assert.equal(previous.version, 2)
  a.state.notes[0].title = 'new a'
  await a.sync()
  b.step(15_000)
  await assert.rejects(b.sync({ ...previous, keepLocal: false }), /stale/)
  assert.equal(b.state.notes[0].title, 'b')
  const sync = b.restart()
  const current = (await sync()).conflicts[0]
  assert.equal(current.version, 3)
  const done = await sync({ ...current, keepLocal: true })
  assert.equal(done.conflicts.length, 0)
  assert.equal(done.pending, 0)
  a.step(15_000)
  await a.sync()
  assert.equal(remote.rows.length, 4)
  assert.equal(a.state.notes[0].title, 'b')
})

test('editor and promoted tasks keep typed note and canvas links on a second device', async () => {
  const remote = cloud()
  const a = remote.device()
  const task = { title: 'Review', desc: '', status: 'todo', priority: 'mid', tags: [],
    created: stamp, updated: stamp, subtasks: [] }
  const link = { kind: 'note', id: 'n1' }
  const node = { kind: 'canvas-node', canvasId: 'c1', id: 'node1' }
  a.state.tasks = [
    { ...task, id: 'new', entityLinks: [] },
    { ...task, id: 'linked', entityLinks: [link, node], linkedNoteId: 'n1', linkedCanvasNodeId: 'node1' },
    { ...task, id: 'promoted', entityLinks: [node], promotionSource: node, linkedCanvasNodeId: 'node1' },
  ]
  const result = await a.sync()
  assert.deepEqual(result.blocked, [])
  const b = remote.device()
  const loaded = await b.sync()
  assert.equal(loaded.downloaded, 3)
  assert.equal(loaded.pending, 0)
  const here = id => b.state.tasks.find(t => t.id === id)
  assert.ok(here('new'))
  assert.deepEqual(here('linked'), a.state.tasks[1])
  assert.deepEqual(here('promoted'), a.state.tasks[2])
  assert.equal((await b.restart()()).uploaded, 0)
})

test('unattempted drafts and deletions follow edits before the next slice, even across a restart', async () => {
  const remote = cloud()
  const a = remote.device(Array.from({ length: 14 }, (_, i) => note('n' + i)))
  assert.equal((await a.sync()).pending, 2)
  a.state.notes.pop()
  a.state.notes.at(-1).title = 'new draft'
  const sent = await a.restart()()
  assert.equal(sent.pending, 0)
  assert.equal(remote.rows.length, 13)
  assert.equal(remote.rows.at(-1).value.title, 'new draft')
  assert.equal(remote.latest.has('note:n13'), false)
  const restored = a.state.notes.at(-1)
  a.state.notes = []
  assert.equal((await a.restart()()).pending, 1)
  a.state.notes = [restored]
  assert.equal((await a.restart()()).pending, 0)
  assert.equal(remote.latest.get('note:n12').op, 'put')
  assert.equal(remote.rows.filter(row => row.id === 'n12').length, 1)
})

test('an edit during a POST cancels the later unsent draft in that slice', async () => {
  const remote = cloud()
  const a = remote.device([note('first'), note('unsent')])
  a.afterAppend = () => { a.state.notes.pop() }
  const done = await a.sync()
  assert.equal(done.pending, 0)
  assert.equal(done.uploaded, 1)
  assert.deepEqual(remote.rows.map(row => row.id), ['first'])
})

test('a failed POST freezes only its own key and permits changing later unsent jobs', async () => {
  const remote = cloud()
  const a = remote.device([note('first'), note('unsent')])
  a.intercept = r => r.method === 'POST' ? failure(503, 'unavailable') : undefined
  await assert.rejects(a.sync(), { code: 'unavailable' })
  const first = a.calls.find(r => r.method === 'POST').body
  delete a.intercept
  a.state.notes[1].title = 'changed before first POST'
  await a.restart()()
  assert.deepEqual(a.calls.filter(r => r.method === 'POST')[1].body, first)
  assert.equal(remote.rows.at(-1).value.title, 'changed before first POST')
  assert.equal(remote.rows.length, 2)
})

test('the same conflict choice survives an unchanged poll but expires on a newer local edit', async () => {
  const remote = cloud()
  remote.append(note('shared'))
  const a = remote.device([{ ...note('shared'), content: 'draft' }])
  const first = (await a.sync()).conflicts[0]
  assert.deepEqual((await a.sync()).conflicts[0], first)
  a.state.notes[0].content = 'new draft'
  a.step(15_000)
  const next = (await a.sync()).conflicts[0]
  assert.equal(next.version, first.version)
  assert.notEqual(next.localRevision, first.localRevision)
  await assert.rejects(a.sync({ ...first, keepLocal: false }), /stale/)
  assert.equal(a.state.notes[0].content, 'new draft')
  a.step(15_000)
  const result = await a.sync({ ...next, keepLocal: false })
  assert.equal(result.conflicts.length, 0)
  assert.equal(a.state.notes[0].content, 'text')
})

test('restarting at cursor zero renegotiates large notes before replaying an uncertain POST', async () => {
  const remote = cloud()
  const a = remote.device([{ ...note('large'), content: 'x'.repeat(65_536) }])
  a.noteBytes = 2 * 1024 * 1024
  const queue = await a.sync()
  assert.equal(queue.pending, 1)
  a.intercept = r => r.method === 'POST' ? failure(503, 'unavailable') : undefined
  await assert.rejects(a.sync(), { code: 'unavailable' })
  const job = a.calls.find(r => r.method === 'POST').body
  assert.equal((await a.journal.read()).cursor, '0')
  delete a.intercept
  const start = a.calls.length
  const done = await a.restart()()
  assert.equal(a.calls[start].method, 'GET')
  assert.deepEqual(a.calls[start + 1].body, job)
  assert.equal(done.pending, 0)
  assert.equal(done.uploaded, 1)
  assert.equal(remote.rows.length, 1)
})

test('a default occurrence synthesized mid-import yields to a later page, genuine evidence does not', async () => {
  for (const outcome of ['idle', 'foreground-requested']) {
    const remote = cloud()
    const id = 'r'
    const common = { datetime: stamp, repeat: 'none', done: false }
    const source = { title: 'Review', msg: '', ...common }
    const occurrence = { reminderId: id, anchor: stamp, index: 0, skipped: 0, ...common }
    remote.rows.push({ seq: 1, id, kind: 'reminder', op: 'put', version: 1, value: source })
    for (let n = 0; n < 201; n++) remote.append(note('fill' + n))
    remote.rows.push({ seq: 203, id, kind: 'reminderOccurrence', op: 'put', version: 1,
      value: { ...occurrence, outcome: 'native-observed' } })
    const a = remote.device()
    a.state.occurrences = []
    a.flush = () => {
      if (a.state.reminders.length && !a.state.occurrences.length) {
        a.state.occurrences.push({ ...occurrence, outcome, id })
      }
    }
    const first = await a.sync()
    assert.equal(first.more, true)
    if (outcome === 'idle') assert.equal(first.pending, 0)
    // The other device's revision already exists, so CAS rejects a second first write.
    a.intercept = r => r.method === 'POST' ? failure(409, 'conflict') : undefined
    const second = await a.restart()()
    assert.equal(second.conflicts.length, outcome === 'idle' ? 0 : 1)
    assert.equal(a.state.occurrences[0].outcome, outcome === 'idle' ? 'native-observed' : outcome)
    if (outcome === 'idle') assert.ok(a.calls.every(r => r.method === 'GET'))
  }
})

test('an unavailable occurrence ledger cannot delete confirmed delivery evidence or strand other data', async () => {
  const remote = cloud()
  const id = 'r'
  const common = { datetime: stamp, repeat: 'none', done: false }
  const reminder = { id, title: 'Reminder', msg: '', ...common }
  const occurrence = { id, reminderId: id, anchor: stamp, index: 0, skipped: 0, outcome: 'native-observed', ...common }
  const a = remote.device()
  a.state.reminders = [reminder]
  a.state.occurrences = [occurrence]
  await a.sync()
  a.state.reminders.push({ ...reminder })
  a.hold = true
  a.state.occurrences = []
  remote.append(note('unrelated'))
  const affected = await a.restart()()
  assert.equal(affected.blocked[0].reason, 'id')
  assert.equal(a.state.notes[0].id, 'unrelated')
  assert.equal(remote.latest.get('reminderOccurrence:r').op, 'put')
  a.state.reminders.pop()
  a.state.occurrences = [occurrence]
  a.hold = false
  const repaired = await a.restart()()
  assert.equal(repaired.pending, 0)
  assert.equal(repaired.conflicts.length, 0)
  assert.equal(remote.rows.length, 3)
})
