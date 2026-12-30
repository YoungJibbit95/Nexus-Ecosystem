import test from 'node:test'
import assert from 'node:assert/strict'
import { ownsNotification, parseCatalog, rememberLocalChoice, scopedKey } from './mobileWorkspace.ts'

test('existing installs keep their original keys and notification ownership', () => {
  assert.equal(scopedKey('nx-app-v3'), 'nx-app-v3')
  assert.equal(parseCatalog(null).active, 'local')
  assert.ok(ownsNotification('local', {}))
  assert.ok(!ownsNotification('team', {}))
  assert.ok(!ownsNotification('local', { workspaceId: 'team' }))
  assert.ok(ownsNotification('team', { workspaceId: 'team' }))
})
test('unknown, repeated and missing workspace IDs cannot become storage keys', () => {
  const item = { id: crypto.randomUUID(), name: 'Projekt' }
  const local = { id: 'local', name: 'Lokal' }
  const valid = { active: item.id, items: [local, item] }
  assert.deepEqual(parseCatalog(JSON.stringify(valid)), valid)
  for (const items of [[local], [local,item,item], [local,{ id: '../', name: 'x' }], [], [item]]) {
    assert.throws(() => parseCatalog(JSON.stringify({ active: item.id, items })))
  }
})

test('workspace keys keep their original scope through failure, switch and reload', async t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor)
    else delete globalThis.window
  })
  const a = crypto.randomUUID(), b = crypto.randomUUID()
  const items = [{ id: 'local', name: 'Local' }, { id: a, name: 'First' }, { id: b, name: 'Second' }]
  let catalog = JSON.stringify({ active: a, items })
  let writable = false
  globalThis.window = { localStorage: {
    getItem: key => key === 'nx-mobile-catalog-v1' ? catalog : null,
    setItem(key, value) {
      assert.equal(key, 'nx-mobile-catalog-v1')
      if (!writable) throw new Error('test storage unavailable')
      catalog = value
    },
  } }
  const first = await import('./mobileWorkspace.ts?before-switch')
  const original = first.scopedKey('pending')
  assert.equal(first.workspace.id, a)
  assert.throws(() => first.activateWorkspace(b, ''), /storage unavailable/)
  assert.equal(first.readWorkspaces().active, a)
  writable = true
  first.activateWorkspace(b, '')
  assert.equal(first.readWorkspaces().active, b)
  assert.equal(first.scopedKey('pending'), original)
  const second = await import('./mobileWorkspace.ts?after-switch')
  assert.equal(second.workspace.id, b)
  assert.notEqual(second.scopedKey('pending'), original)
  assert.equal(second.ownsNotification(second.workspace.id, { workspaceId: a }), false)
  assert.equal(second.ownsNotification(second.workspace.id, { workspaceId: b }), true)
  second.activateWorkspace(a, '')
  const again = await import('./mobileWorkspace.ts?return-to-first')
  assert.equal(again.scopedKey('pending'), original)
})

test('choosing local on iPhone only records a first decision for the selected unlinked project', () => {
  const values = new Map([['previous', 'asked'], ['prior-local', 'local']])
  const writes = []
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { writes.push([key, value]); values.set(key, value) },
  }
  for (const key of ['new', 'new', 'previous', 'prior-local']) rememberLocalChoice(storage, key, false)
  rememberLocalChoice(storage, 'linked', true)
  assert.deepEqual(writes, [['new', 'local']])
  assert.equal(values.get('previous'), 'asked')
  assert.equal(values.has('linked'), false)
})
