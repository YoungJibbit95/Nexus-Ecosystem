import test from 'node:test'
import assert from 'node:assert/strict'
import { shift, visibleDates, collectDates, defaultFilter, onDay } from './calendarModel.ts'

test('civil weeks start on Monday and month navigation clamps to the last day', () => {
  assert.equal(shift('2028-01-31', 1, 'month'), '2028-02-29')
  assert.equal(shift('2026-03-31', -1, 'month'), '2026-02-28')
  assert.equal(shift('2026-12-31', 1), '2027-01-01')
  assert.equal(visibleDates('2026-03-29','week')[0], '2026-03-23')
  assert.equal(visibleDates('2026-03-29','month').length, 42)
  assert.equal(visibleDates('2026-03-29','month')[41], '2026-04-05')
})

test('calendar respects snooze, date-only deadlines, exclusive event ends and hidden history', () => {
  const planning = {
    events: [{ title: 'Release', start: '2026-03-28T21:00:00Z', end: '2026-03-29T22:00:00Z' }],
    blocks: [{ taskId: 't', state: 'inactive', start: '2026-03-29T11:00:00Z', end: '2026-03-29T12:00:00Z' }]
  }
  const tasks = [{ id: 't', title: 'Ticket', deadline: '2026-03-29', priority: 'high' }]
  const reminders = [{ title: 'Check', datetime: '2026-03-28T12:00:00Z', snoozeUntil: '2026-03-28T23:15:00Z' }]
  const load = filter => collectDates(tasks, reminders, planning, 'Europe/Berlin', { ...defaultFilter, ...filter })
  assert.deepEqual(onDay(load(), '2026-03-29').map(x => x.kind), ['task','event','reminder'])
  assert.deepEqual(onDay(load(), '2026-03-30'), [])
  assert.deepEqual(load({ done: true, priority: 'high' }).map(x => x.kind), ['task','block'])
  assert.deepEqual(load({ query: 'CHECK' }).map(x => x.kind), ['reminder'])
})
