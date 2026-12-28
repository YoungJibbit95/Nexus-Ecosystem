import test from 'node:test'
import assert from 'node:assert/strict'
import { groupRemindersByDay, indexReminders, reminderBuckets, searchReminders } from './reminderList.ts'

const now = new Date(2026, 9, 25, 0, 30)
const at = minutes => new Date(now.getTime() + minutes * 60000).toISOString()
const item = (id, when) => ({ id, title: 'Entry ' + id, msg: '', datetime: at(when), done: false })
const ids = rows => rows.map(row => row.reminder.id)

test('clock transitions reuse sorted reminders, honor snooze and preserve search matches', () => {
  const source = [item('later', 45), { ...item('sleep', -50), snoozeUntil: at(25), msg: 'Render' },
    item('past', -1), item('edge', 30), { ...item('done', 5), done: true }, item('now', 0)]
  const index = indexReminders(Object.freeze(source))
  const first = reminderBuckets(index, now.getTime())
  assert.deepEqual(ids(first.overdue), ['past'])
  assert.deepEqual(ids(first.upcoming), ['now', 'sleep', 'edge', 'later'])
  assert.deepEqual(ids(first.soon), ['now', 'sleep', 'edge'])
  assert.deepEqual(ids(first.done), ['done'])
  assert.equal(searchReminders(first.all, 'RENDER')[0], source[1])
  assert.equal(index.nextReminder, at(-1))
  const later = reminderBuckets(index, Date.parse(at(26)))
  assert.deepEqual(ids(later.overdue), ['past', 'now', 'sleep'])
  assert.deepEqual(ids(later.soon), ['edge', 'later'])
  assert.equal(first.all, later.all)
})

test('group by the next local calendar day even at a clock change', () => {
  const tomorrow = { ...item('tomorrow', 0), datetime: new Date(2026, 9, 26, 0, 10).toISOString() }
  const groups = groupRemindersByDay([item('now', 0), tomorrow], now)
  assert.deepEqual([...groups.keys()], ['Today', 'Tomorrow'])
})
