import assert from 'node:assert/strict'
import test from 'node:test'
import { abortableFetch, normalizeControlBaseUrl, NEXUS_CONTROL_CANONICAL_URL } from '../src/api/control/utils.ts'

test('hosted API origins require the standard HTTPS port and loopback development supports custom ports', () => {
  const hosted = new URL(NEXUS_CONTROL_CANONICAL_URL)
  hosted.port = '8443'
  assert.equal(normalizeControlBaseUrl(hosted.href, ''), '')
  hosted.port = '443'
  assert.equal(normalizeControlBaseUrl(hosted.href, ''), NEXUS_CONTROL_CANONICAL_URL)
  assert.equal(normalizeControlBaseUrl('http://127.0.0.1:4399', ''), 'http://127.0.0.1:4399')
})

test('control requests enforce the redirect policy even if a caller requests follow', async t => {
  const url = 'https://control.example.test/events'
  const fetch = t.mock.method(globalThis, 'fetch', async (target, init) => {
    assert.equal(target, url)
    assert.equal(init.method, 'POST')
    assert.equal(init.redirect, 'error')
    return new Response(null, { status: 204 })
  })
  const response = await abortableFetch(url, { method: 'POST', redirect: 'follow' }, 1000)
  assert.equal(response.status, 204)
  assert.equal(fetch.mock.callCount(), 1)
})
