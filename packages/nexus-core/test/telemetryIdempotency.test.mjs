import assert from 'node:assert/strict'
import test from 'node:test'
import { storage } from './telemetryStorageFixture.mjs'
import { randomUUID } from 'node:crypto'
import { NexusControlClient } from '../src/api/control/client.ts'

const endpoint = 'http://127.0.0.1:4011'
const otherEndpoint = 'http://127.0.0.1:4012'
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const options = { baseUrl: endpoint, appId: 'mobile', appVersion: 'test', token: 'fixture-a', maxBatchSize: 1, maxFlushRetries: 2 }

function add(client, id, source = 'mobile') {
  client.ingestConnectionEvent({ id, source, target: 'all', timestamp: Date.now(), type: 'heartbeat', payload: { status: 'online' } })
}

function fixture(t, respond, overrides) {
  let clock = 1_000_000
  const calls = []
  t.mock.method(Date, 'now', () => clock)
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const headers = new Headers(init.headers)
    const body = init.body
    const payload = JSON.parse(body)
    const request = { url: String(url), body, payload, headers, key: headers.get('Idempotency-Key'), id: payload.events[0].id }
    calls.push(request)
    const status = await respond(request, calls.length)
    if (status instanceof Response) return status
    return new Response(null, { status })
  })
  const context = { ...options, deviceId: 'test-' + randomUUID(), ...overrides }
  return { client: new NexusControlClient(context), context, calls, advance(ms = 60_000) { clock += ms } }
}

function assertReplay(original, replay) {
  assert.match(original.key, uuidV4)
  assert.equal(replay.key, original.key)
  assert.equal(typeof original.payload.sentAt, 'number')
  assert.equal(typeof original.body, 'string')
  assert.equal(replay.body, original.body)
}

for (const failure of ['network', 'timeout', 408, 429, 500, 503]) {
  test(`${failure} parks an exhausted batch and resumes its original bytes on request`, async t => {
    let recovered = false
    const f = fixture(t, request => {
      if (recovered || request.id === 'next') return 202
      if (failure === 'timeout') throw new DOMException('synthetic timeout', 'AbortError')
      if (failure === 'network') throw new TypeError('synthetic offline')
      return failure
    })
    add(f.client, 'original')
    for (let attempt = 1; attempt <= 3; attempt++) {
      await f.client.flush()
      await f.client.flush()
      assert.equal(f.calls.length, attempt)
      assertReplay(f.calls[0], f.calls[attempt - 1])
      f.advance()
    }
    add(f.client, 'next')
    for (let tick = 0; tick < 4; tick++) {
      await f.client.flush()
      f.advance()
    }
    assert.deepEqual(f.calls.map(c => c.id), ['original', 'original', 'original', 'next'])
    assert.match(f.calls[3].key, uuidV4)
    assert.notEqual(f.calls[3].key, f.calls[0].key)
    recovered = true
    await f.client.retryPendingTelemetry()
    await f.client.flush()
    assert.equal(f.calls.length, 5)
    assertReplay(f.calls[0], f.calls[4])
    f.advance()
    await f.client.flush()
    assert.equal(f.calls.length, 5)
  })
}

for (const status of [400, 409, 413, 422]) {
  test(`HTTP ${status} releases a rejected batch even across explicit resume`, async t => {
    const f = fixture(t, request => request.id === 'rejected' ? status : 202)
    add(f.client, 'rejected')
    await f.client.flush()
    add(f.client, 'next')
    f.advance()
    await f.client.flush()
    await f.client.retryPendingTelemetry()
    await f.client.flush()
    assert.deepEqual(f.calls.map(c => c.id), ['rejected', 'next'])
    for (const call of f.calls) assert.match(call.key, uuidV4)
    assert.notEqual(f.calls[0].key, f.calls[1].key)
  })
}

for (const status of [401, 403]) {
  test(`HTTP ${status} pauses the credential scope across restart and requires authorized recovery`, async t => {
    storage(t)
    const warnings = t.mock.method(console, 'warn', () => {})
    let restored = false
    const f = fixture(t, () => restored ? 202 : status, { maxFlushRetries: 0 })
    add(f.client, 'private-event')
    await f.client.flush()
    add(f.client, 'next-event')
    await f.client.flush()
    const restart = new NexusControlClient(f.context)
    await restart.retryPendingTelemetry()
    await restart.flush()
    assert.equal(f.calls.length, 1)
    const pause = await restart.getTelemetryAuthenticationPause()
    assert.equal(pause.status, status)
    assert.equal(pause.pendingEvents, 2)
    assert.equal(pause.expiredEvents, 0)
    assert.equal(pause.replayUntil, 1_000_000 + 86_400_000)
    assert.ok(warnings.mock.callCount() > 0)
    assert.doesNotMatch(JSON.stringify(warnings.mock.calls.map(c => c.arguments)), /fixture-a|private-event/)

    const denials = await Promise.all([restart.resumeTelemetryAfterAuthentication(), restart.resumeTelemetryAfterAuthentication()])
    assert.ok(denials.every(result => result.status === status))
    assert.equal(f.calls.length, 2)
    assertReplay(f.calls[0], f.calls[1])
    assert.equal((await restart.getTelemetryAuthenticationPause()).status, status)
    restored = true
    await restart.flush()
    assert.equal(f.calls.length, 2)
    assert.equal(await restart.resumeTelemetryAfterAuthentication(), null)
    assertReplay(f.calls[0], f.calls[2])
    assert.equal(await restart.getTelemetryAuthenticationPause(), null)
    await restart.flush()
    assert.deepEqual(f.calls.map(c => c.id), ['private-event', 'private-event', 'private-event', 'next-event'])
  })
}

test('a different token, app key, device, endpoint or app cannot observe or release another pause', async t => {
  storage(t)
  t.mock.method(console, 'warn', () => {})
  const f = fixture(t, (_, n) => n === 1 ? 401 : 202, { ingestKey: 'fixture-key' })
  add(f.client, 'first-principal')
  await f.client.flush()
  for (const change of [{ token: 'new-token' }, { ingestKey: 'new-key' }, { deviceId: 'other-device' },
    { baseUrl: otherEndpoint }, { appId: 'main' }]) {
    const other = new NexusControlClient({ ...f.context, ...change })
    assert.equal(await other.getTelemetryAuthenticationPause(), null)
    await other.resumeTelemetryAfterAuthentication()
    await other.flush()
  }
  assert.equal(f.calls.length, 1)
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  await f.client.resumeTelemetryAfterAuthentication()
  assertReplay(...f.calls)
})

test('a denied response with an aborted local pause write is persisted before another dispatch', async t => {
  const disk = storage(t)
  t.mock.method(console, 'warn', () => {})
  const f = fixture(t, (_, n) => {
    if (n > 1) return 202
    disk.abortWrite = true
    return 403
  })
  add(f.client, 'write-abort')
  await f.client.flush()
  f.advance()
  const restart = new NexusControlClient(f.context)
  await restart.flush()
  assert.equal(f.calls.length, 1)
  assert.equal((await restart.getTelemetryAuthenticationPause()).status, 403)
  await restart.resumeTelemetryAfterAuthentication()
  assertReplay(...f.calls)
})

test('a live client remembers a rejected pause commit after rotating away and back', async t => {
  const disk = storage(t)
  t.mock.method(console, 'warn', () => {})
  const f = fixture(t, (_, n) => {
    if (n > 1) return 202
    disk.abortWrites = 2
    return 401
  })
  add(f.client, 'scope-switch')
  await f.client.flush()
  f.client.setToken('different-token')
  await f.client.flush()
  f.client.setToken(f.context.token)
  f.advance()
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  assert.equal((await f.client.getTelemetryAuthenticationPause()).status, 401)
  await f.client.resumeTelemetryAfterAuthentication()
  assertReplay(...f.calls)
})

test('expiry and capacity cannot turn authorization recovery into a new submission of old events', async t => {
  t.mock.method(console, 'warn', () => {})
  const f = fixture(t, (_, n) => n === 1 ? 401 : 202, { maxQueueSize: 50, maxBatchSize: 50 })
  for (let i = 0; i < 50; i++) add(f.client, 'blocked-' + i)
  await f.client.flush()
  f.advance(86_400_000)
  add(f.client, 'fresh-event')
  await f.client.flush()
  const pause = await f.client.getTelemetryAuthenticationPause()
  assert.equal(pause.status, 401)
  assert.equal(pause.expiredEvents, 50)
  assert.equal(pause.pendingEvents, 1)
  assert.equal(f.calls.length, 1)
  await f.client.resumeTelemetryAfterAuthentication()
  assert.deepEqual(f.calls[1].payload.events.map(e => e.id), ['fresh-event'])
  assert.notEqual(f.calls[0].key, f.calls[1].key)
  assert.equal(await f.client.getTelemetryAuthenticationPause(), null)
})

for (const status of [200, 201, 204]) {
  test(`HTTP ${status} does not acknowledge telemetry`, async t => {
    const f = fixture(t, (_, n) => n === 1 ? status : 202)
    add(f.client, 'original')
    await f.client.flush()
    f.advance()
    await f.client.retryPendingTelemetry()
    await f.client.flush()
    assert.equal(f.calls.length, 2)
    assertReplay(...f.calls)
  })
}

for (const change of ['token', 'endpoint', 'device']) {
  test(`a pending response and overlapping flush respect a ${change} switch`, async t => {
    let finish
    const blocked = new Promise(resolve => { finish = resolve })
    let started
    const entered = new Promise(resolve => { started = resolve })
    const f = fixture(t, (_, n) => {
      if (n !== 1) return 202
      started()
      return blocked
    })
    add(f.client, 'old')
    const pending = f.client.flush()
    await Promise.race([entered, pending])
    assert.equal(f.calls.length, 1)
    const overlapping = f.client.flush()
    if (change === 'token') f.client.setToken('fixture-b')
    else if (change === 'endpoint') f.client.setBaseUrl(otherEndpoint)
    else f.client.setDeviceContext({ deviceId: f.context.deviceId + '-new' })
    add(f.client, 'new')
    finish(503)
    await Promise.all([pending, overlapping])
    f.advance()
    await f.client.retryPendingTelemetry()
    await f.client.flush()
    assert.deepEqual(f.calls.map(c => c.id), ['old', 'new'])
    assert.equal(f.calls[0].headers.get('authorization'), 'Bearer fixture-a')
    assert.equal(f.calls[1].headers.get('authorization'), change === 'token' ? 'Bearer fixture-b' : 'Bearer fixture-a')
    assert.equal(f.calls[1].headers.get('x-nexus-device-id'), change === 'device' ? f.context.deviceId + '-new' : f.context.deviceId)
    assert.equal(f.calls[0].url, endpoint + '/api/v1/events/batch')
    assert.equal(f.calls[1].url, (change === 'endpoint' ? otherEndpoint : endpoint) + '/api/v1/events/batch')
  })
}

test('a second app cannot resume the first app’s offline telemetry', async t => {
  const f = fixture(t, request => request.id === 'mobile-event' ? 503 : 202)
  add(f.client, 'mobile-event')
  await f.client.flush()
  const main = new NexusControlClient({ ...f.context, appId: 'main', token: 'fixture-main' })
  add(main, 'wrong-source')
  add(main, 'main-event', 'main')
  f.advance()
  await main.retryPendingTelemetry()
  await main.flush()
  assert.deepEqual(f.calls.map(c => c.id), ['mobile-event', 'main-event'])
  assert.equal(f.calls[1].headers.get('authorization'), 'Bearer fixture-main')
  assert.equal(f.calls[1].headers.get('x-nexus-app-id'), 'main')
})

test('a fresh client resumes a parked offline batch from IndexedDB', async t => {
  if (typeof globalThis.indexedDB === 'undefined') storage(t)
  const context = { ...options, token: 'synthetic-' + randomUUID(), maxFlushRetries: 0 }
  const f = fixture(t, (_, n) => {
    if (n === 1) throw new TypeError('synthetic offline')
    return 202
  }, context)
  add(f.client, 'restart-event')
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  f.advance()
  const restarted = new NexusControlClient(f.context)
  await restarted.flush()
  assert.equal(f.calls.length, 1)
  await restarted.retryPendingTelemetry()
  await restarted.flush()
  assert.equal(f.calls.length, 2)
  assertReplay(...f.calls)
  const afterAck = new NexusControlClient(f.context)
  await afterAck.retryPendingTelemetry()
  await afterAck.flush()
  assert.equal(f.calls.length, 2)
})

test('events recorded before authentication never join the authenticated batch', async t => {
  const f = fixture(t, () => 202, { token: '', ingestKey: '' })
  add(f.client, 'anonymous')
  await f.client.flush()
  assert.equal(f.calls.length, 0)
  f.client.setToken('fixture-signed-in')
  add(f.client, 'authenticated')
  await f.client.retryPendingTelemetry()
  await f.client.flush()
  f.advance()
  await f.client.flush()
  assert.deepEqual(f.calls.map(c => c.id), ['authenticated'])
})

test('a disabled client cannot deliver or re-arm the stored queue of an enabled client', async t => {
  if (!globalThis.indexedDB) storage(t)
  const f = fixture(t, (_, n) => n === 1 ? 503 : 202, { maxFlushRetries: 0 })
  add(f.client, 'pending')
  await f.client.flush()
  f.advance()
  const disabled = new NexusControlClient({ ...f.context, enabled: false })
  await disabled.retryPendingTelemetry()
  await disabled.flush()
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  await f.client.retryPendingTelemetry()
  await f.client.flush()
  assertReplay(...f.calls)
})

test('a failed local acknowledgement after 202 replays the same committed batch after restart', async t => {
  const disk = storage(t)
  const receipts = new Map()
  const f = fixture(t, request => {
    if (!receipts.has(request.key)) {
      receipts.set(request.key, Buffer.from(request.body, 'utf8'))
      disk.abortWrite = true
    }
    return 202
  })
  add(f.client, 'Grüße–📊')
  await f.client.flush()
  const restarted = new NexusControlClient(f.context)
  await restarted.flush()
  assert.equal(f.calls.length, 1)
  f.advance()
  await restarted.flush()
  assert.equal(f.calls.length, 2)
  assertReplay(...f.calls)
  assert.equal(receipts.size, 1)
  assert.deepEqual(receipts.get(f.calls[1].key), Buffer.from(f.calls[1].body, 'utf8'))
  await new NexusControlClient(f.context).flush()
  assert.equal(f.calls.length, 2)
})

for (const appId of ['main', 'code', 'mobile', 'code-mobile']) {
  for (const [token, ingestKey] of [['fixture-token', ''], ['', 'fixture-key'], ['fixture-token', 'fixture-key'], ['', '']]) {
    test(`${appId} sends configured credentials (token=${!!token}, key=${!!ingestKey})`, async t => {
      const f = fixture(t, () => 202, { appId, token, ingestKey })
      add(f.client, 'event', appId)
      await f.client.flush()
      assert.equal(f.calls.length, token || ingestKey ? 1 : 0)
      if (!f.calls.length) return
      const { headers, payload } = f.calls[0]
      assert.equal(headers.get('authorization'), token ? 'Bearer ' + token : null)
      assert.equal(headers.get('x-nexus-ingest-key'), ingestKey || null)
      assert.equal(headers.get('x-nexus-app-id'), appId)
      assert.equal(payload.appId, appId)
    })
  }
}

test('ingestion snapshots the event and its nested payload before the first flush', async t => {
  const f = fixture(t, () => 202)
  const event = { id: 'before', timestamp: Date.now(), source: 'mobile', target: 'all', type: 'heartbeat', payload: { status: 'online' } }
  f.client.ingestConnectionEvent(event)
  event.id = 'after'
  event.payload.status = 'offline'
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].id, 'before')
  assert.deepEqual(f.calls[0].payload.events[0].payload, { status: 'online' })
})

test('Retry-After delays replay beyond the normal backoff', async t => {
  const f = fixture(t, (_, n) => n === 1 ? new Response(null, { status: 429, headers: { 'Retry-After': '10' } }) : 202)
  add(f.client, 'rate-limited')
  await f.client.flush()
  f.advance(9_999)
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  f.advance()
  await f.client.flush()
  assert.equal(f.calls.length, 2)
  assertReplay(...f.calls)
})

test('a server throttle also holds back new batches beyond the replay window', async t => {
  const day = 86_400_000
  const f = fixture(t, (_, n) => n === 1
    ? new Response(null, { status: 503, headers: { 'Retry-After': '172800' } })
    : 202)
  add(f.client, 'uncertain')
  await f.client.flush()
  f.advance(day)
  add(f.client, 'later')
  await f.client.retryPendingTelemetry()
  await f.client.flush()
  f.advance(day - 1)
  await f.client.flush()
  assert.deepEqual(f.calls.map(c => c.id), ['uncertain'])
  f.advance(1)
  await f.client.flush()
  assert.deepEqual(f.calls.map(c => c.id), ['uncertain', 'later'])
  assert.notEqual(f.calls[0].key, f.calls[1].key)
})

test('offline flushes consume no attempts before the browser reconnects', async t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const navigator = { onLine: false }
  Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor)
    else delete globalThis.navigator
  })
  const f = fixture(t, (_, n) => n === 1 ? 503 : 202, { maxFlushRetries: 1 })
  add(f.client, 'offline')
  for (let tick = 0; tick < 4; tick++) {
    await f.client.flush()
    f.advance()
  }
  assert.equal(f.calls.length, 0)
  navigator.onLine = true
  await f.client.flush()
  f.advance()
  await f.client.flush()
  assert.equal(f.calls.length, 2)
  assertReplay(...f.calls)
})

test('a second client cannot acquire an active IndexedDB batch lease', async t => {
  if (typeof globalThis.indexedDB === 'undefined') storage(t)
  let release
  let enter
  const response = new Promise(resolve => { release = resolve })
  const entered = new Promise(resolve => { enter = resolve })
  const f = fixture(t, (_, n) => {
    if (n !== 1) return 202
    enter()
    return response
  })
  add(f.client, 'leased')
  const sending = f.client.flush()
  try {
    await Promise.race([entered, sending])
    assert.equal(f.calls.length, 1)
    const contender = new NexusControlClient(f.context)
    await contender.retryPendingTelemetry()
    await contender.flush()
    assert.equal(f.calls.length, 1)
  } finally {
    release(202)
    await sending
  }
  const fresh = new NexusControlClient(f.context)
  await fresh.flush()
  assert.equal(f.calls.length, 1)
})

test('stop before start suspends pending uploads until start resumes them', async t => {
  const f = fixture(t, () => 202)
  add(f.client, 'queued-before-stop')
  await f.client.stop()
  await f.client.flush()
  f.advance()
  await f.client.flush()
  assert.equal(f.calls.length, 0)
  try {
    f.client.start()
    await f.client.flush()
    assert.deepEqual(f.calls.map(request => request.id), ['queued-before-stop'])
  } finally {
    await f.client.stop()
  }
})


test('each batch starts a fresh budget and retries exactly at its exponential deadlines', async t => {
  const attempts = new Map()
  const f = fixture(t, ({ id }) => {
    const attempt = (attempts.get(id) ?? 0) + 1
    attempts.set(id, attempt)
    return attempt === 3 ? 202 : 500
  }, { flushRetryBaseMs: 100, maxFlushRetries: 2 })
  for (const id of ['first', 'second']) {
    add(f.client, id)
    const start = f.calls.length
    await f.client.flush()
    assert.equal(f.calls.length, start + 1)
    for (const delay of [100, 200]) {
      const before = f.calls.length
      f.advance(delay - 1)
      await f.client.flush()
      assert.equal(f.calls.length, before)
      f.advance(1)
      await f.client.flush()
      assert.equal(f.calls.length, before + 1)
      assertReplay(f.calls[start], f.calls[before])
    }
    assert.equal(attempts.get(id), 3)
  }
  assert.notEqual(f.calls[0].key, f.calls[3].key)
})

test('unconfirmed telemetry stays dormant at the 24-hour replay limit, including explicit resume', async t => {
  const f = fixture(t, ({ id }) => id === 'uncertain' ? 500 : 202)
  add(f.client, 'uncertain')
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  f.advance(24 * 60 * 60 * 1_000)
  await f.client.flush()
  await f.client.retryPendingTelemetry()
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  add(f.client, 'new')
  await f.client.flush()
  assert.deepEqual(f.calls.map(c => c.id), ['uncertain', 'new'])
  assert.notEqual(f.calls[0].key, f.calls[1].key)
})

test('queue pressure preserves the unacknowledged body and key of a parked batch', async t => {
  const f = fixture(t, (_, n) => n === 1 ? 500 : 202, { maxFlushRetries: 0, maxQueueSize: 50, maxBatchSize: 50 })
  for (let i = 0; i < 50; i++) add(f.client, 'original-' + i)
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].payload.events.length, 50)
  for (let i = 0; i < 60; i++) add(f.client, 'new-' + i)
  f.advance()
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  await f.client.retryPendingTelemetry()
  await f.client.flush()
  assert.equal(f.calls.length, 2)
  assertReplay(...f.calls)
})

test('one explicit resume can reclaim an expired final IndexedDB lease', async t => {
  if (typeof globalThis.indexedDB === 'undefined') storage(t)
  let release
  let enter
  const response = new Promise(resolve => { release = resolve })
  const entered = new Promise(resolve => { enter = resolve })
  const f = fixture(t, (_, n) => {
    if (n !== 1) return 202
    enter()
    return response
  }, { maxFlushRetries: 0, requestTimeoutMs: 500 })
  add(f.client, 'unanswered')
  const sending = f.client.flush()
  try {
    await Promise.race([entered, sending])
    assert.equal(f.calls.length, 1)
    f.advance(60_000)
    const restored = new NexusControlClient(f.context)
    await restored.retryPendingTelemetry()
    await restored.flush()
    assert.equal(f.calls.length, 2)
    assertReplay(...f.calls)
  } finally {
    release(503)
    await sending
  }
  await f.client.retryPendingTelemetry()
  await f.client.flush()
  assert.equal(f.calls.length, 2)
})

test('offline admissions retain the app version at capture across restart and upgrade', async t => {
  if (typeof globalThis.indexedDB === 'undefined') storage(t)
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const navigator = { onLine: false }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor)
    else delete globalThis.navigator
  })
  const f = fixture(t, () => 202, { appVersion: '1.0.0', maxBatchSize: 5 })
  add(f.client, 'before-upgrade')
  await f.client.flush()
  assert.equal(f.calls.length, 0)
  const upgraded = new NexusControlClient({ ...f.context, appVersion: '2.0.0' })
  add(upgraded, 'after-upgrade')
  navigator.onLine = true
  await upgraded.flush()
  await upgraded.flush()
  assert.deepEqual(f.calls.map(c => [c.payload.appVersion, c.payload.events.map(e => e.id)]), [
    ['1.0.0', ['before-upgrade']],
    ['2.0.0', ['after-upgrade']],
  ])
})

test('new admissions reclaim an expired full batch only after its replay window', async t => {
  const f = fixture(t, ({ id }) => id.startsWith('old-') ? 500 : 202, { maxFlushRetries: 0, maxQueueSize: 50, maxBatchSize: 50 })
  const day = 24 * 60 * 60 * 1_000
  for (let i = 0; i < 50; i++) add(f.client, 'old-' + i)
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].payload.events.length, 50)
  f.advance(day - 1)
  add(f.client, 'waiting')
  await f.client.flush()
  assert.equal(f.calls.length, 1)
  f.advance(2)
  add(f.client, 'after-expiry')
  await f.client.flush()
  await f.client.flush()
  const delivered = f.calls.slice(1).flatMap(c => c.payload.events.map(e => e.id))
  assert.ok(delivered.includes('after-expiry'))
  assert.ok(delivered.every(id => ['waiting', 'after-expiry'].includes(id)))
  assert.equal(new Set(delivered).size, delivered.length)
  assert.ok(f.calls.slice(1).every(c => c.key !== f.calls[0].key))
})
