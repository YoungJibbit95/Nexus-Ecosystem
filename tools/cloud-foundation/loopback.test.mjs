import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { createAccountClient, createDeviceClient } from './client.mts'

const origin = process.env.NEXUS_CLOUD_TEST_ORIGIN
const account = process.env.NEXUS_CLOUD_TEST_BEARER

// For the local test service only. One credential per adapter, never follow redirects.
function transport(expected, token) {
  return async ({ method, path, body, scope }) => {
    assert.equal(scope, expected)
    const response = await fetch(origin + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }
}

test('loopback API links two devices, a grant, the inbox and the journal', {
  skip: !origin && !account ? 'Requires a disposable local Nexus Cloud API' : false,
}, async t => {
  assert.ok(origin && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) && account)
  const owner = createAccountClient(transport('account', account))
  const workspace = randomUUID()
  await owner.registerWorkspace(workspace, 'API test')
  assert.ok((await owner.workspaces()).some(row => row.id === workspace))

  async function pair(client) {
    const row = await owner.pairDevice(workspace, client, 'Test ' + client)
    t.after(() => owner.revokeDevice(workspace, row.id))
    return createDeviceClient(transport('device', row.token))
  }
  const main = await pair('main')
  const mobile = await pair('mobile')
  assert.equal((await owner.devices(workspace)).length, 2)
  const grant = await owner.issueGrant(workspace, 'mobile', 120)
  t.after(() => owner.revokeGrant(workspace, grant.id))
  assert.equal((await owner.grants(workspace)).length, 1)
  const sender = transport('grant', grant.token)
  const draft = { kind: 'note', title: 'Test', content: 'Example' }
  const proposal = await sender({ scope: 'grant', method: 'POST', path: '/api/cloud/v1/proposals',
    body: { key: randomUUID(), target: 'mobile', draft } })
  assert.equal(proposal.status, 200)
  assert.deepEqual(await main.inbox(), [])
  const [entry] = await mobile.inbox()
  assert.deepEqual(entry.draft, draft)
  assert.equal(entry.id, proposal.body.item.id)
  await mobile.resolve(entry.id, 'dismissed')
  assert.deepEqual(await mobile.inbox(), [])

  const put = { op: 'put', key: randomUUID(), id: randomUUID(), kind: 'note', baseVersion: 0, value: draft }
  assert.equal((await main.push(put)).replayed, false)
  assert.equal((await main.push(put)).replayed, true)
  const first = await mobile.pull()
  assert.deepEqual(first.changes[0].value, draft)
  await mobile.push({ op: 'delete', key: randomUUID(), id: put.id, kind: put.kind, baseVersion: 1 })
  await assert.rejects(main.push({ ...put, key: randomUUID() }), { code: 'conflict' })
  const next = await mobile.pull(first.cursor)
  assert.equal(next.changes[0].op, 'delete')
  const page = await main.pull('0', 1)
  assert.equal(page.hasMore, true)
  assert.deepEqual(await main.pull(page.cursor), next)
})

test('lost mobile acknowledgement, intervening Main write and revoked retry stay distinct', {
  skip: !origin && !account ? 'Requires a disposable local Nexus Cloud API' : false,
}, async t => {
  assert.ok(origin && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) && account)
  const owner = createAccountClient(transport('account', account))
  const workspace = randomUUID()
  await owner.registerWorkspace(workspace, 'Offline test')
  const a = await owner.pairDevice(workspace, 'main', 'Main')
  t.after(() => owner.revokeDevice(workspace, a.id))
  const b = await owner.pairDevice(workspace, 'mobile', 'Mobile')
  let revoked = false
  t.after(async () => { if (!revoked) await owner.revokeDevice(workspace, b.id) })
  const main = createDeviceClient(transport('device', a.token))
  const send = transport('device', b.token)
  let committed = false
  const interrupted = createDeviceClient(async request => {
    const reply = await send(request)
    committed = reply.status === 200 && reply.body?.item?.replayed === false
    throw new Error('test response lost')
  })
  // The pending record belongs to the test harness, not a production outbox.
  const pending = { kind: 'note', id: randomUUID(), key: randomUUID(), op: 'put',
    baseVersion: 0, value: { title: 'From mobile' } }
  await assert.rejects(interrupted.push(pending), { code: 'transport' })
  assert.equal(committed, true)
  const first = await main.pull()
  assert.equal(first.changes.length, 1)
  assert.deepEqual(first.changes[0].value, pending.value)
  await main.push({ ...pending, key: randomUUID(), baseVersion: 1, value: { title: 'From Main' } })

  const mobile = createDeviceClient(send)
  const ack = await mobile.push(structuredClone(pending))
  assert.equal(ack.replayed, true)
  assert.equal(ack.seq, 1)
  const start = await mobile.pull('0', 1)
  assert.equal(start.hasMore, true)
  assert.equal(start.highWater, 2)
  const end = await mobile.pull(start.cursor)
  assert.equal(end.hasMore, false)
  assert.deepEqual(end.changes.map(row => [row.version, row.value.title]), [[2, 'From Main']])
  const stale = { ...pending, key: randomUUID(), baseVersion: 1 }
  await assert.rejects(mobile.push(stale), { code: 'conflict' })
  await owner.revokeDevice(workspace, b.id)
  revoked = true
  await assert.rejects(mobile.push(pending), { code: 'unauthorized' })
  await assert.rejects(mobile.pull(end.cursor), { code: 'unauthorized' })
  assert.deepEqual(await main.pull(first.cursor), end)
})
