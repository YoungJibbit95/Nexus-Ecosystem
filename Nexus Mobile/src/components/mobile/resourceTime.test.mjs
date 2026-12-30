import test from 'node:test'
import assert from 'node:assert/strict'
import { resourceTime } from './resourceTime.ts'

test('dates in search and files preserve day-only deadlines and relative days', () => {
  const now = new Date(2026, 11, 31, 16, 5)
  assert.equal(resourceTime('2026-12-31', now), 'Heute')
  assert.equal(resourceTime('2027-01-01', now), 'Morgen')
  assert.equal(resourceTime('2027-01-01T10:12:00', now), 'Morgen, 10:12')
  assert.equal(resourceTime('2026-12-12', now), '12. Dezember')
  assert.equal(resourceTime('bad-date', now), '')
  assert.equal(resourceTime(undefined, now), '')
})
