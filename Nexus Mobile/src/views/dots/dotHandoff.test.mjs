import assert from 'node:assert/strict'
import test from 'node:test'
import { dotAddress, dotMailDraft, dotRequest, offerRequest } from './dotHandoff.ts'

test('Dotmail accepts a personal or workspace address and rejects additional recipients and headers', () => {
  assert.equal(dotAddress(' Dot@DOTMAIL.COM '), 'Dot@dotmail.com')
  assert.equal(dotAddress('dot.name@team-1234.dotmail.com'), 'dot.name@team-1234.dotmail.com')
  for (const address of ['@dotmail.com', 'foo@evildotmail.com', 'me@dotmail.com.example.org', 'me@example.org',
    'me@dotmail.com?bcc=x', 'a@dotmail.com,b@dotmail.com', 'bad%0d%0abcc@dotmail.com', 'a\nb@dotmail.com']) {
    assert.equal(dotMailDraft(address, 'Text'), null)
  }
})

test('only reviewed content enters a draft, without IDs, body headers or truncation', () => {
  const item = { key: 'id-1', label: 'Aufgabe', title: 'Rückfrage', when: 'Montag', text: 'Nur nach Freigabe' }
  const short = dotRequest('Hilfe', [item], false)
  assert.ok(short.includes('Montag') && !short.includes('Nur nach') && !short.includes('id-1'))
  assert.match(dotRequest('Hilfe', [item], true), /Nur nach Freigabe/)
  const text = 'Plan? &bcc=elsewhere#tag\nö👍'
  const url = new URL(dotMailDraft('me@dotmail.com', text))
  assert.equal(url.searchParams.get('body'), text.replace('\n', '\r\n'))
  assert.deepEqual([...url.searchParams.keys()], ['subject', 'body'])
  assert.equal(dotMailDraft('me@dotmail.com', 'ö'.repeat(800)), null)
})

test('the browser capability reads a single preview and expires on revocation', () => {
  let tool, signal
  const stop = offerRequest({ registerTool(def, opts) { tool = def; signal = opts.signal } }, 'Entwurf', assert.fail)
  try {
    assert.equal(tool.annotations.readOnlyHint, true)
    assert.deepEqual(tool.execute(), { request: 'Entwurf' })
  } finally { stop() }
  assert.equal(signal.aborted, true)
  assert.throws(tool.execute, /abgelaufen/)
})
