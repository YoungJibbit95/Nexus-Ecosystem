import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { NexusControlClient } from '../src/api/control/client.ts'

const views = ['dashboard', 'calendar', 'notes', 'tasks', 'reminders', 'files', 'canvas', 'flux', 'settings', 'info', 'devtools']
const fixture = (fetchImpl, token = randomUUID()) => new NexusControlClient({
  baseUrl: 'http://127.0.0.1:4399', appId: 'mobile', appVersion: 'test',
  fetchImpl, token, deviceId: randomUUID(),
})
const denied = () => Response.json({ error: 'INGEST_UNAUTHORIZED' }, { status: 401 })
const allowed = () => Response.json({ item: {
  allowed: true, reason: 'POLICY', evaluatedAt: new Date().toISOString(),
  paywallEnabled: false, userTier: 'pro',
} })
function event(client, id) {
  client.ingestConnectionEvent({ id, source: 'mobile', target: 'all', timestamp: Date.now(),
    type: 'heartbeat', payload: { status: 'online' } })
}

for (const first of ['capabilities', 'views']) {
  test('one startup 401 fences warmup, capabilities and subsequent batches, first ' + first, async () => {
    const calls = []
    const client = fixture(async url => { calls.push(new URL(url).pathname); return denied() })
    const caps = first === 'capabilities' && client.reportCapabilities()
    const warmup = client.warmupViewAccess(views, { concurrency: 4 })
    event(client, 'before')
    const [report, access] = await Promise.all([caps || client.reportCapabilities(), warmup, client.flush()])
    assert.equal(report.status, 401)
    assert.deepEqual(access.allowedViews, [])
    assert.deepEqual(access.blockedViews, views)
    for (const result of Object.values(access.resultByView)) assert.equal(result.reason, 'VIEW_VALIDATION_HTTP_401_FAIL_CLOSED')
    event(client, 'after')
    await client.flush()
    await client.retryPendingTelemetry()
    await client.flush()
    assert.equal((await client.validateViewAccess('devtools', { forceRefresh: true })).allowed, false)
    assert.deepEqual(calls, [first === 'capabilities' ? '/api/v2/clients/capabilities' : '/api/v1/views/validate'])
  })
}

test('a later 401 invalidates permissions and stops telemetry until a new session', async () => {
  const calls = []
  let reject = false
  let delivered
  const client = fixture(async (url, init) => {
    calls.push(new URL(url).pathname)
    if (reject) return denied()
    if (url.endsWith('batch')) {
      delivered = JSON.parse(init.body).events.map(event => event.id)
      return new Response(null, { status: 202 })
    }
    return allowed()
  })
  assert.equal((await client.validateViewAccess('devtools')).allowed, true)
  reject = true
  await client.reportCapabilities()
  event(client, 'old')
  await client.flush()
  assert.equal((await client.validateViewAccess('devtools')).allowed, false)
  assert.equal(calls.length, 2)
  reject = false
  client.setToken(randomUUID())
  assert.equal((await client.validateViewAccess('devtools')).allowed, true)
  event(client, 'new')
  await client.flush()
  assert.equal(calls.length, 4)
  assert.deepEqual(delivered, ['new'])
})

test('queued and still running views never migrate into a replacement session', async () => {
  let release
  const first = new Promise(resolve => { release = resolve })
  const calls = []
  const client = fixture(async url => { calls.push(url); return calls.length === 1 ? first : allowed() })
  const old = client.warmupViewAccess(views, { concurrency: 4 })
  client.setToken(randomUUID())
  const fresh = await client.validateViewAccess('dashboard')
  assert.equal(fresh.allowed, true)
  release(allowed())
  const result = await old
  assert.deepEqual(result.allowedViews, [])
  for (const access of Object.values(result.resultByView)) assert.equal(access.reason, 'VIEW_VALIDATION_SESSION_CHANGED_FAIL_CLOSED')
  assert.equal(calls.length, 2)
  assert.equal((await client.validateViewAccess('dashboard')).cacheHit, true)
})

test('late denial cannot fence a new session, action-specific 403 does not revoke it', async () => {
  let release
  const first = new Promise(resolve => { release = resolve })
  let calls = 0
  const client = fixture(async () => ++calls === 1 ? first : calls === 2 ? new Response(null, { status: 403 }) : allowed())
  const old = client.reportCapabilities()
  client.setToken(randomUUID())
  assert.equal((await client.validateViewAccess('calendar')).allowed, false)
  release(denied())
  await old
  assert.equal((await client.validateViewAccess('notes')).allowed, true)
  assert.equal(calls, 3)
})

test('anonymous local views stay unchanged and never send a request', async () => {
  let calls = 0
  const client = fixture(async () => { calls++; return denied() }, '')
  const result = await client.warmupViewAccess(views)
  assert.deepEqual(result.blockedViews, ['canvas', 'flux', 'devtools'])
  assert.equal(calls, 0)
})

test('a capability success alone does not grant ingest permissions', async () => {
  const calls = []
  const client = fixture(async url => {
    calls.push(new URL(url).pathname)
    return url.endsWith('capabilities') ? allowed() : denied()
  })
  const [, warmup] = await Promise.all([client.reportCapabilities(), client.warmupViewAccess(views)])
  assert.deepEqual(warmup.allowedViews, [])
  assert.deepEqual(calls, ['/api/v2/clients/capabilities', '/api/v1/views/validate'])
})

test('warmup retains concurrency after the first successful ingest check', async () => {
  let pending = 0
  let peak = 0
  const client = fixture(async () => {
    pending++
    peak = Math.max(peak, pending)
    await new Promise(resolve => setImmediate(resolve))
    pending--
    return allowed()
  })
  const warmup = await client.warmupViewAccess(views, { concurrency: 4 })
  assert.equal(peak, 4)
  assert.deepEqual(warmup.allowedViews, views)
})
