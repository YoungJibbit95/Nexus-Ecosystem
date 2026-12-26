import assert from 'node:assert/strict'
import test from 'node:test'
import { relativeDay, weekPulse } from './mobilePulse.ts'

test('dashboard trends have seven local days even at month and year boundaries', () => {
  const week = weekPulse('2027-01-02', [
    { updated: '2026-12-27T23:59' }, { created: '2027-01-02T00:01' },
    { updated: '2026-12-26T23:59' }, { updated: 'invalid' },
  ], [{ status: 'done', updated: '2026-12-31T12:00' }, { status: 'doing', updated: '2026-12-31T12:00' }])
  assert.deepEqual(week.map(x => x.notes), [1,0,0,0,0,0,1])
  assert.deepEqual(week.map(x => x.done), [0,0,0,0,1,0,0])
  assert.equal(week[4].day, '2026-12-31')
  assert.equal(relativeDay('2028-02-28', 1), '2028-02-29')
})
