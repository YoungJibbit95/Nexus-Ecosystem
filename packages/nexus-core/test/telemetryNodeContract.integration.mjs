import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const configuredRoot = process.env.NEXUS_RC_NODE_ROOT
if (!configuredRoot || !path.isAbsolute(configuredRoot)) {
  throw new Error('NEXUS_RC_NODE_ROOT must name the absolute path to the release candidate API/nexus-control-plane.')
}
const root = await realpath(configuredRoot)
if (path.basename(root) !== 'nexus-control-plane' || path.basename(path.dirname(root)) !== 'API') {
  throw new Error('NEXUS_RC_NODE_ROOT must resolve to API/nexus-control-plane.')
}
const fromCandidate = relative => import(pathToFileURL(path.resolve(root, relative)).href)
const { NexusControlClient } = await import('../src/api/control/client.ts')
const { normalizeAppId } = await fromCandidate('../schemas/src/contracts.mjs')
const { asJson, readJsonBody, getBearerToken, timingSafeStringEqual } = await fromCandidate('src/security.mjs')
const { createIngestHelpers } = await fromCandidate('src/server/helpers/ingest.mjs')
const { createReject } = await fromCandidate('src/server/helpers/http-utils.mjs')
const { handleEventBatchRoute } = await fromCandidate('src/server/routes/auth/ingest-routes.mjs')
const { ControlPlaneStore } = await fromCandidate('src/store.mjs')

test('SDK retries a lost Node acceptance with the original bytes and one committed event', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'nexus-rc-telemetry-'))
  const store = new ControlPlaneStore({
    dataDir, guidesDir: path.join(dataDir, 'guides'), buildManifestPath: path.join(dataDir, 'manifest.json'),
  })
  t.after(async () => {
    try { await store.close() } finally { await rm(dataDir, { recursive: true, force: true }) }
  })
  await store.init()
  const ingestKey = randomUUID()
  store.policies.ingestKeys = { mobile: ingestKey }
  store.policies.allowAnonymousIngest = false

  const withCors = () => ({})
  const reject = createReject({ asJson, withCors })
  const { allowIngest } = createIngestHelpers({ store, reject, normalizeAppId, getBearerToken, timingSafeStringEqual })
  const requests = []
  const replies = []
  const errors = []
  const route = '/api/v1/events/batch'
  const server = createServer(async (req, res) => {
    try {
      const handled = await handleEventBatchRoute({
        req, res, pathname: req.url, store, reject, withCors, allowIngest,
        readJsonBody: (input, limit, captureBytes, parse) => readJsonBody(input, limit, raw => {
          requests.push({ raw: Buffer.from(raw), key: input.headers['idempotency-key'] })
          captureBytes(raw)
        }, parse),
        asJson: (output, status, payload, headers) => {
          replies.push({ status, payload })
          // The real store has committed. Lose only the first HTTP response.
          if (replies.length === 1 && status === 202) output.destroy()
          else asJson(output, status, payload, headers)
        },
      })
      if (!handled) asJson(res, 404, {})
    } catch (error) {
      errors.push(error)
      res.destroy()
    }
  })
  await new Promise((resolve, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  }))
  const baseUrl = 'http://127.0.0.1:' + server.address().port
  const send = globalThis.fetch
  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (String(url) !== baseUrl + route) throw new Error('Unexpected non-fixture destination')
    return send(url, { ...init, redirect: 'error' })
  })
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const client = new NexusControlClient({
    appId: 'mobile', appVersion: '1.0.0', baseUrl, ingestKey, deviceId: randomUUID(),
    flushRetryBaseMs: 50, maxFlushRetries: 1, sampleRate: 1,
  })
  t.after(() => client.stop())
  client.ingestConnectionEvent({
    id: randomUUID(), source: 'mobile', target: 'all', type: 'navigation',
    timestamp: now, payload: { route: '/fixture/ü' },
  })
  await client.flush()
  assert.deepEqual(errors, [])
  const accepted = { status: 202, payload: { ok: true, accepted: 1 } }
  assert.deepEqual(replies, [accepted])
  const committed = await readFile(store.files.registry)
  const registry = JSON.parse(committed)
  assert.equal(registry.apps.mobile.eventCount, 1)
  assert.equal(registry.receipts.length, 1)
  assert.equal(registry.receipts[0].principal, 'app:mobile')

  now += 1_000
  await client.flush()
  assert.deepEqual(errors, [])
  assert.deepEqual(replies, [accepted, accepted])
  assert.equal(requests.length, 2)
  assert.match(requests[0].key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  assert.equal(requests[1].key, requests[0].key)
  assert.deepEqual(requests[1].raw, requests[0].raw)
  assert.deepEqual(await readFile(store.files.registry), committed)
  assert.equal(store.auditLog.filter(row => row.action === 'events.batch.ingest').length, 1)
  now += 1_000
  await client.flush()
  assert.equal(requests.length, 2)
})
