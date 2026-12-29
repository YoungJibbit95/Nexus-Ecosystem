import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { CloudError, createAccountClient, createDeviceClient } from './client.mts'

const id = randomUUID()
const createdAt = '2026-01-01T10:00:00.000Z'
const put = { op: 'put', id, kind: 'note', value: { title: '🌿' }, key: randomUUID(), baseVersion: 0 }
const change = { seq: 1, version: 1, kind: put.kind, id, op: put.op, value: put.value }
const page = { cursor: 'opaque:1:1', highWater: 1, hasMore: false, changes: [change] }
const ok = item => ({ status: 200, body: { ok: true, item } })

test('construction is inert, methods are scoped and list responses omit credentials', async () => {
  const calls = []
  const device = { id, name: 'Test', client: 'main', createdAt, expiresAt: '2026-01-02T10:00:00Z' }
  const account = createAccountClient(async request => {
    calls.push(request)
    return ok([{ ...device, token: 'unexpected' }])
  })
  assert.equal(calls.length, 0)
  await assert.rejects(account.devices('../other'), { code: 'invalid' })
  assert.deepEqual(await account.devices(id), [device])
  assert.deepEqual(calls, [{ scope: 'account', method: 'GET', path: '/api/cloud/v1/workspaces/' + id + '/devices' }])
})

test('inbox listing and decision are separate and validate receipts', async () => {
  const entry = { id, createdAt, draft: { kind: 'reminder', title: 'Test', msg: '', datetime: createdAt } }
  const calls = []
  const api = createDeviceClient(async request => {
    calls.push(request)
    return ok(request.method === 'GET' ? [entry] : { id: randomUUID(), status: 'saved' })
  })
  assert.deepEqual(await api.inbox(), [entry])
  assert.equal(calls.length, 1)
  await assert.rejects(api.resolve(id, 'saved'), { code: 'protocol' })
  assert.deepEqual(calls[1], { scope: 'device', method: 'POST', path: '/api/cloud/v1/inbox/' + id,
    body: { decision: 'saved' } })
  for (const datetime of ['tomorrow', '2026-02-31T12:00:00Z', '2026-02-01T12:00:00']) {
    const bad = createDeviceClient(async () => ok([{ ...entry, draft: { ...entry.draft, datetime } }]))
    await assert.rejects(bad.inbox(), { code: 'protocol' })
  }
})

test('opaque cursors are encoded and pages are never followed automatically', async () => {
  const calls = []
  const api = createDeviceClient(async request => {
    calls.push(request.path)
    return ok({ ...page, hasMore: true, highWater: 2 })
  })
  await assert.rejects(api.pull('0', 51), { code: 'invalid' })
  assert.equal((await api.pull('a&b:c', 1)).hasMore, true)
  assert.deepEqual(calls, ['/api/cloud/v1/changes?cursor=a%26b%3Ac&limit=1'])
})

test('reject inconsistent pages, unsafe data and incorrect mutation acknowledgements', async () => {
  for (const bad of [
    { ...page, cursor: '0' }, { ...page, changes: [] }, { ...page, hasMore: true },
    { ...page, changes: [{ ...change, op: 'delete' }] },
    { ...page, changes: [{ ...change, value: { nested: { constructor: 'no' } } }] },
    { ...page, changes: [{ ...change, value: { text: 'a'.repeat(32768) } }] },
    { ...page, changes: [change, { ...change, seq: 3 }], highWater: 3 },
  ]) await assert.rejects(createDeviceClient(async () => ok(bad)).pull(), { code: 'protocol' })
  const api = createDeviceClient(async () => ok({ ...change, id: randomUUID(), replayed: true }))
  await assert.rejects(api.push(put), { code: 'protocol' })
  await assert.rejects(api.push({ ...put, value: { bad: Infinity } }), { code: 'invalid' })
})

test('retry is explicit, preserving the original mutation and hiding adapter exceptions', async () => {
  const calls = []
  const api = createDeviceClient(async request => {
    calls.push(request.body)
    if (calls.length === 1) throw new Error('confidential')
    return ok({ ...change, replayed: true })
  })
  await assert.rejects(api.push(put), err => err instanceof CloudError && err.code === 'transport' &&
    !err.stack.includes('confidential') && !err.cause)
  assert.equal(calls.length, 1)
  assert.equal((await api.push(put)).replayed, true)
  assert.deepEqual(calls, [put, put])
})

test('distinguish HTTP conflicts from unrecognized and contradictory errors', async () => {
  for (const [status, code, expected] of [
    [409, 'conflict', 'conflict'], [401, 'unauthorized', 'unauthorized'],
    [503, 'unavailable', 'unavailable'], [200, 'conflict', 'protocol'], [400, 'unknown', 'protocol'],
  ]) {
    const api = createDeviceClient(async () => ({ status, body: { ok: false, error: { code } } }))
    await assert.rejects(api.push(put), { code: expected })
  }
})

test('reminder instants follow the service calendar without shifting the original offset', async () => {
  const receive = datetime => createDeviceClient(async () => ok([{
    id, createdAt, draft: { kind: 'reminder', title: 'Meeting', msg: '', datetime },
  }])).inbox()
  for (const datetime of ['0000-01-01T10:00:00Z', '2030-01-01T24:00:00Z',
    '2030-02-29T10:00:00Z', '2030-01-01T08:00:00+24:00']) {
    await assert.rejects(receive(datetime), { code: 'protocol' })
  }
  for (const datetime of ['2028-02-29T00:01:00+05:30', '2030-12-31T23:59:59.999-04:00']) {
    const [row] = await receive(datetime)
    assert.equal(row.draft.datetime, datetime)
  }
})

test('inbox completion requires the requested decision for the same delivery', async () => {
  for (const decision of ['saved', 'dismissed']) {
    const opposite = decision === 'saved' ? 'dismissed' : 'saved'
    const api = status => createDeviceClient(async () => ok({ id, status }))
    assert.deepEqual(await api(decision).resolve(id, decision), { id, status: decision })
    await assert.rejects(api(opposite).resolve(id, decision), { code: 'protocol' })
  }
})
