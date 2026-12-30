import test from 'node:test'
import assert from 'node:assert/strict'
import { findSettings } from './settingsSearch.ts'

const ids = (query, personal = false) => findSettings(query, personal).map(item => item.id)

test('German sync terms surface both destinations and preserve service qualifiers', () => {
  for (const word of ['sync', 'Synchronisierung', 'synchronisieren', 'Abgleich', 'abgleichen']) {
    assert.deepEqual(ids(word), ['account', 'apple'])
    assert.deepEqual(ids(word + ' Cloud'), ['account'])
    assert.deepEqual(ids('Apple ' + word), ['apple'])
  }
  assert.deepEqual(ids('iCloud'), ['apple'])
})

test('personal chat is only searchable with its own device bridge', () => {
  assert.deepEqual(ids('ChatGPT'), ['dots'])
  assert.deepEqual(ids('ChatGPT', true), ['dots', 'personal'])
  assert.deepEqual(ids('CHATGPT   personlich', true), ['personal'])
  assert.deepEqual(ids('ChatGPT Dots', true), ['dots'])
  assert.equal(ids('', false).includes('personal'), false)
})

test('workspace help and connected workspace settings have distinct names', () => {
  assert.deepEqual(findSettings('Workspace', true).map(item => item.title),
    ['Nexus-Konto & Cloud', 'Workspace, Hilfe & Zurücksetzen'])
  assert.deepEqual(ids('workspace zurücksetzen'), ['workspace'])
  assert.deepEqual(ids('gerate abgleich'), ['account'])
  assert.deepEqual(ids('schriftgrosse'), ['appearance', 'editor'])
})
