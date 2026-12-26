import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indexReminders, reminderBuckets, groupReminders } from './reminderModel.ts'

test('snooze takes precedence and open and completed reminders stay separate at 30 minutes', () => {
  const now = new Date(2026, 9, 24, 23, 45)
  const instant = minutes => new Date(+now + minutes * 60000).toISOString()
  const data = [
    { title:'Snooze', datetime:instant(-50), snoozeUntil:instant(30) },
    { title:'Due', datetime:instant(-2) },
    { title:'Done', datetime:instant(-1), done:true },
    { title:'Later', datetime:instant(31) },
    { title:'Now', datetime:instant(0) },
  ]
  const buckets = reminderBuckets(indexReminders(data), +now)
  assert.deepEqual(buckets.upcoming.map(row => row.reminder.title), ['Now','Snooze','Later'])
  assert.deepEqual(buckets.soon.map(row => row.reminder.title), ['Now','Snooze'])
  assert.deepEqual(buckets.overdue.map(row => row.reminder.title), ['Due'])
  assert.equal(buckets.done.length,1)
  assert.deepEqual(groupReminders(buckets.all,now).map(([name]) => name), ['Heute','Morgen'])
  assert.equal(data[0].title,'Snooze')
})
