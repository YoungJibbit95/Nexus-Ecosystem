import test from 'node:test'
import assert from 'node:assert/strict'
import { ownsNotification, parseCatalog, scopedKey } from './mobileWorkspace.ts'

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
