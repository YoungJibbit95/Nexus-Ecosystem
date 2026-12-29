import assert from 'node:assert/strict'
import test from 'node:test'
import { abortableFetch, normalizeControlBaseUrl } from './utils.ts'

test('Control endpoints keep standard hosted origins and local test ports separate', () => {
  for (const host of ['nexus-api.cloud', 'staging.nexus-api.cloud']) {
    assert.equal(normalizeControlBaseUrl('https://' + host + ':443/v1/', ''), 'https://' + host + '/v1')
    assert.equal(normalizeControlBaseUrl('https://' + host + ':8443/v1', ''), '')
  }
  assert.equal(normalizeControlBaseUrl('http://127.0.0.1:4141/', ''), 'http://127.0.0.1:4141')
})

test('Control transport stops at redirects even when request options ask to follow', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init.method, init.redirect])
    return Response.json({ ok: true })
  })
  const url = 'http://127.0.0.1:4141/api/v1/session'
  const response = await abortableFetch(url, { method: 'GET', redirect: 'follow' }, 1000)
  assert.equal(response.status, 200)
  assert.deepEqual(calls, [[url, 'GET', 'error']])
})
