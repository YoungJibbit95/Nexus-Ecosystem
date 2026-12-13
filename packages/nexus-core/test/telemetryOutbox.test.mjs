import assert from 'node:assert/strict'
import test from 'node:test'
import { storage } from './telemetryStorageFixture.mjs'
import { TelemetryScopeFactory } from '../src/api/control/client/telemetry-scope.ts'
import { createTelemetryOutbox } from '../src/api/control/client/telemetry-outbox.ts'

const scope = 'a'.repeat(64)
const event = JSON.stringify({ type: 'view', path: '/private-view' })
const queue = state => [...state.queue]
const key = () => crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'HKDF', false, ['deriveKey'])

test('v2 opens a v1 encrypted queue in place and fences readers that discard 401/403', async t => {
  const disk = storage(t, { version: 1 })
  const material = await key()
  const profile = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'])
  disk.profile.set('hmac-v1', profile)
  const utf8 = s => new TextEncoder().encode(s)
  const salt = await crypto.subtle.sign('HMAC', profile, utf8('nexus-control/outbox/profile-salt/v1/' + scope))
  const aes = await crypto.subtle.deriveKey({
    name: 'HKDF', hash: 'SHA-256', salt, info: utf8('nexus-control/outbox/sealing-key/v1'),
  }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const revision = crypto.randomUUID()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const reclaimAfter = 86400000
  const additionalData = utf8(`nexus-control-outbox/v1/${scope}/${revision}/${reclaimAfter}`)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, aes,
    utf8(JSON.stringify({ queue: [event], batches: [] })))
  disk.rows.set(scope, { revision, iv, ciphertext, reclaimAfter })
  assert.deepEqual(await createTelemetryOutbox().update(scope, queue, material), [event])
  assert.equal(disk.version, 2)
  assert.deepEqual(disk.createdStores, [])
  assert.equal(disk.rows.get(scope).revision, revision)
  await assert.rejects(new Promise((resolve, reject) => {
    const request = indexedDB.open('nexus-control-telemetry-outbox', 1)
    request.onerror = () => reject(request.error)
    request.onsuccess = resolve
  }), { name: 'VersionError' })
})

test('concurrent clients preserve both changes across restart and store only authenticated ciphertext', async t => {
  const idb = storage(t)
  const { rows } = idb
  const secret = await key()
  const a = createTelemetryOutbox()
  const b = createTelemetryOutbox()
  const second = JSON.stringify({ id: 2 })
  await Promise.all([a.update(scope, s => s.queue.push(event), secret), b.update(scope, s => s.queue.push(second), secret)])
  const restart = createTelemetryOutbox()
  assert.deepEqual((await restart.update(scope, queue, secret)).sort(), [event, second].sort())
  assert.equal(idb.opens, 1)
  assert.equal(idb.profile.size, 1)
  assert.equal(idb.profile.get('hmac-v1').extractable, false)
  const row = rows.get(scope)
  assert.deepEqual(Object.keys(row).sort(), ['ciphertext', 'iv', 'reclaimAfter', 'revision'])
  assert.equal(Buffer.from(row.ciphertext).includes('/private-view'), false)
  await assert.rejects(restart.update(scope, queue, await key()))
  const other = 'b'.repeat(64)
  rows.set(other, row)
  await assert.rejects(restart.update(other, queue, secret))
  new Uint8Array(row.ciphertext)[0] ^= 1
  await assert.rejects(restart.update(scope, s => { s.queue = [] }, secret))
  assert.strictEqual(rows.get(scope), row)
})

test('acknowledgement waits for commit and aborted removal preserves the original state', async t => {
  const idb = storage(t)
  const secret = await key()
  const client = createTelemetryOutbox()
  await client.update(scope, s => s.queue.push(event), secret)
  idb.abortWrite = true
  await assert.rejects(client.update(scope, s => { s.queue = [] }, secret), /aborted/)
  assert.deepEqual(await createTelemetryOutbox().update(scope, queue, secret), [event])
  await assert.rejects(client.update(scope, s => { s.throttleUntil = -1 }, secret), /Invalid telemetry outbox/)
  await client.update(scope, s => { s.throttleUntil = 1200 }, secret)
  assert.equal(await client.update(scope, s => s.throttleUntil, secret), 1200)
  await client.update(scope, s => { s.queue = [] }, secret)
  assert.equal(idb.rows.size, 0)
})

test('RAM fallback is client-local, atomic on validation failure, and preserves live scopes at capacity', async () => {
  const a = createTelemetryOutbox({ memoryOnly: true })
  const b = createTelemetryOutbox({ memoryOnly: true })
  for (let i = 0; i < 32; i++) await a.update(String(i), s => s.queue.push(event))
  await assert.rejects(a.update('overflow', s => s.queue.push(event)), /scope limit/)
  await assert.rejects(a.update('0', s => s.queue.push('invalid')))
  assert.deepEqual(await a.update('0', queue), [event])
  assert.deepEqual(await b.update('0', queue), [])
  await a.update('0', s => { s.queue = [] })
  await a.update('overflow', s => s.queue.push(event))
})

test('a new factory derives the same encryption key after restart across label changes', async t => {
  const idb = storage(t)
  const context = {
    baseUrl: 'https://example.test', appId: 'main', token: 'sample-token', ingestKey: 'sample-ingest',
    deviceId: 'sample-device', deviceLabel: 'first label',
  }
  const first = await new TelemetryScopeFactory().open(context)
  await first.update(s => s.queue.push(event))
  const factory = new TelemetryScopeFactory()
  const restarted = await factory.open({ ...context, deviceLabel: 'changed label' })
  assert.deepEqual(await restarted.update(queue), [event])
  for (const changes of [
    { appId: 'mobile' }, { baseUrl: 'https://other.test' }, { token: 'changed-token' },
    { ingestKey: 'changed-ingest' }, { deviceId: 'changed-device' },
  ]) {
    const different = await factory.open({ ...context, ...changes })
    assert.deepEqual(await different.update(queue), [])
  }
  assert.equal(idb.rows.size, 1)
  assert.match([...idb.rows.keys()][0], /^[0-9a-f]{64}$/)
})
test('a copied scope cannot be opened in a different profile with identical credentials', async t => {
  const second = storage(t)
  const material = await key()
  await createTelemetryOutbox().update(scope, s => s.queue.push(event), material)
  const copied = structuredClone(second.rows.get(scope))
  second.rows.clear()
  second.profile.clear()
  const client = createTelemetryOutbox()
  await client.update(scope, queue, material)
  assert.equal(second.profile.size, 0)
  await client.update(scope, state => state.queue.push(event), material)
  second.rows.set(scope, copied)
  await assert.rejects(client.update(scope, queue, material))
  assert.equal(second.profile.size, 1)
  second.profile.clear()
  await assert.rejects(client.update(scope, queue, material), /Missing key/)
  assert.equal(second.profile.size, 0)
  assert.equal(second.rows.size, 1)
})

test('capacity reclaims one expired scope and preserves a live lease', async t => {
  const idb = storage(t)
  const material = await key()
  const client = createTelemetryOutbox()
  let now = Date.UTC(2026, 0, 1)
  t.mock.method(Date, 'now', () => now)
  const day = 86400000
  const id = i => i.toString(16).padStart(64, '0')
  await client.update(id(0), state => state.batches.push({
    id: 'batch', count: 1, body: JSON.stringify({ events: [{}] }), attempts: 1, maxAttempts: 2,
    parked: false, nextAt: 0, leaseOwner: 'sender', leaseUntil: now + 40 * day,
  }), material)
  for (let i = 1; i < 32; i++) await client.update(id(i), s => s.queue.push(event), material)
  now += 29 * day
  await assert.rejects(client.update(id(32), s => s.queue.push(event), material), /scope limit/)
  now += 2 * day
  await client.update(id(32), s => s.queue.push(event), material)
  assert.equal(idb.rows.size, 32)
  assert.ok(idb.rows.has(id(0)))
  assert.deepEqual(await client.update(id(32), queue, material), [event])
})

for (const memoryOnly of [false, true]) {
  test(`32 authentication pauses survive retention and capacity pressure (RAM=${memoryOnly})`, async t => {
    storage(t)
    const material = await key()
    const outbox = createTelemetryOutbox({ memoryOnly })
    let now = Date.UTC(2026, 0, 1)
    t.mock.method(Date, 'now', () => now)
    const id = i => i.toString(16).padStart(64, '0')
    for (let i = 0; i < 32; i++) {
      await outbox.update(id(i), state => {
        state.authPause = { status: 401, batchId: 'original', expiredEvents: 0 }
        state.queue.push(event)
      }, material)
    }
    now += 60 * 86400000
    await assert.rejects(outbox.update(id(32), state => state.queue.push(event), material), /scope limit/)
    for (let i = 0; i < 32; i++) {
      await outbox.update(id(i), state => {
        assert.equal(state.authPause.status, 401)
        assert.deepEqual(state.queue, [event])
      }, material)
    }
  })
}
