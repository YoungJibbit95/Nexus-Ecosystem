import assert from 'node:assert/strict'
import test from 'node:test'
import { viewAdvice } from './viewAdvice.ts'

test('native workspace sign-in is never offered as a fix for missing view validation', () => {
  for (const label of ['Canvas', 'Flux']) {
    for (const reason of ['VIEW_VALIDATION_UNAVAILABLE_FAIL_CLOSED', 'AUTH_REQUIRED_SKIPPED']) {
      const advice = viewAdvice('native', reason, label)
      assert.equal(advice.action, 'alternative')
      assert.ok(advice.message.includes(label))
      assert.equal(viewAdvice('local', reason, label).action, 'account')
      assert.match(viewAdvice('pending', reason, label).message, /Freigabe/)
    }
  }
})

test('temporary failures can be retried, denials stay closed', () => {
  const action = reason => viewAdvice('signed-in', reason, 'Flux').action
  for (const reason of ['OFFLINE_FREE_TIER_BLOCKED', 'ACCESS_UNAVAILABLE', 'VIEW_VALIDATION_TIMEOUT_FAIL_CLOSED']) {
    assert.equal(action(reason), 'retry')
  }
  for (const reason of ['VIEW_VALIDATION_HTTP_403_FAIL_CLOSED', 'PAYWALL_BLOCKED', null]) {
    assert.equal(action(reason), 'account')
  }
  assert.equal(action('VIEW_UNAVAILABLE'), 'dismiss')
})
