import { test } from 'node:test'
import assert from 'node:assert/strict'
import { followChanges, followUntil, idleDelay, onFollowChange } from '../../packages/nexus-core/src/cloud/syncCadence.ts'

test('fast sync is temporary, explicit and limited to an unblocked foreground workspace', () => {
  assert.equal(idleDelay(false, false), 30000)
  let calls = 0
  const stop = onFollowChange(() => calls++)
  followChanges(true)
  const end = followUntil()
  assert.ok(end > Date.now() && end <= Date.now() + 600000)
  assert.equal(idleDelay(false, false, end - 1), 4000)
  assert.equal(idleDelay(false, false, end), 30000)
  assert.equal(idleDelay(true, false), 30000)
  assert.equal(idleDelay(false, true), 30000)
  stop()
  followChanges(false)
  assert.equal(calls, 1)
  assert.equal(followUntil(), 0)
  assert.equal(idleDelay(false, false), 30000)
})
