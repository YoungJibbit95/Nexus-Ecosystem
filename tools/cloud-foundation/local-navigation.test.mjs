import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bindCloudNavigation, localRoute } from '../../packages/nexus-core/src/cloud/localNavigation.ts'

test('local shortcuts follow available views and the active shell lifecycle', async () => {
  const calls = []
  assert.equal(localRoute('notes'), undefined)
  const detach = bindCloudNavigation(['notes', 'tasks'], async view => { calls.push(view) })
  assert.equal(localRoute('calendar'), undefined)
  await localRoute('notes')()
  const unbind = bindCloudNavigation(['calendar'], async view => { calls.push(view) })
  detach()
  assert.equal(localRoute('tasks'), undefined)
  await localRoute('calendar')()
  unbind()
  assert.equal(localRoute('calendar'), undefined)
  assert.deepEqual(calls, ['notes', 'calendar'])
})
