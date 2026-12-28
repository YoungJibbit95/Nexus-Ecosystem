import { importIncoming } from './appleIncoming.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { projectApple, sendChanges, fingerprint } from './appleProjection.ts'

const task = { id: 'todo', title: 'Lesen', desc: 'Kapitel 2', notes: 'Seite 42', status: 'todo',
  deadline: '2027-03-28T15:15:00+02:00', deadlineTimeZone: 'Europe/Berlin' }
const reminder = { id: 'todo', title: 'Rückruf', msg: 'Mila', notes: 'Termin klären', done: false,
  datetime: '2027-03-28T13:15:00Z', repeat: 'weekly' }
const spring = { start: '2027-03-27T23:00:00Z', end: '2027-03-28T22:00:00Z' }
const make = (target, changes = {}) => projectApple(target, {
  workspaceId: 'local', tasks: [task], reminders: [reminder], zone: 'Europe/Berlin',
  planning: { blocks: [], events: [], durations: {} },
  dayRange: (day, zone) => {
    assert.equal(day, '2027-03-28')
    assert.equal(zone, 'Europe/Berlin')
    return spring
  }, ...changes,
})

test('tasks and reminders carry separate keys, local instants, notes and recurrence', () => {
  const [a, b] = make('reminders')
  assert.notEqual(a.key, b.key)
  assert.notEqual(a.key, make('reminders', { workspaceId: 'other' })[0].key)
  assert.equal(a.start, '2027-03-28T13:15:00.000Z')
  assert.equal(a.notes, 'Kapitel 2\n\nSeite 42')
  assert.equal(b.notes, 'Mila\n\nTermin klären')
  assert.equal(b.repeat, 'weekly')
  const [c, d] = make('calendar')
  assert.equal(c.end, '2027-03-28T13:45:00.000Z')
  assert.equal(d.end, '2027-03-28T13:30:00.000Z')
  assert.equal(make('reminders', { reminders: [{ ...reminder, snoozeUntil: '2027-03-29T04:30:00Z' }] })[1].start, '2027-03-29T04:30:00.000Z')
})

test('date-only tasks keep the exclusive day boundary and undated tasks require no invented time', () => {
  const [date, undated] = make('calendar', { tasks: [{ ...task, deadline: '2027-03-28' }, { ...task, deadline: undefined }], reminders: [] })
  assert.equal(date.end, spring.end)
  assert.equal(date.start, spring.start)
  assert.equal(date.allDay, true)
  assert.equal(undated, undefined)
  assert.equal(make('reminders', { tasks: [{ ...task, deadline: undefined }] })[0].start, undefined)
})

test('task blocks replace the due-date event and imports and fixtures stay private', () => {
  const [slot, manual, extra] = make('calendar', {
    planning: { durations: {}, blocks: [{ ...spring, state: 'active', taskId: task.id, id: 'block' }],
      events: [{ ...spring, source: { kind: 'ics' } }, { ...spring, source: { kind: 'manual' }, title: 'Eigen' }] },
    tasks: [task, { ...task, id: 'task-welcome-1' }], reminders: [{ ...reminder, id: 'rem-welcome-1' }],
  })
  assert.equal(slot.key, make('calendar')[0].key)
  assert.equal(slot.start, spring.start)
  assert.equal(manual.title, 'Eigen')
  assert.equal(extra, undefined)
})

test('only changed projections are sent, completion stops recurrence, ledger contains no message', async () => {
  const items = make('reminders')
  const known = Object.fromEntries(await Promise.all(items.map(async item => [item.key, await fingerprint(item)])))
  assert.ok(!JSON.stringify(known).includes('Mila'))
  const writes = []
  const write = async item => writes.push(item)
  const { confirmed } = await sendChanges(items, known, () => true, write)
  assert.equal(writes.length, 0)
  await sendChanges(make('reminders', { reminders: [{ ...reminder, done: true }] }), confirmed, () => true, write)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].completed, true)
  assert.equal(writes[0].repeat, 'none')
})

test('retries failed items without rewriting successful ones and stops stale batches', async () => {
  const items = make('calendar')
  const result = await sendChanges(items, {}, () => true, async item => {
    if (item === items[0]) throw Error('Berechtigung fehlt')
  })
  assert.ok(result.error)
  assert.equal(Object.keys(result.confirmed).length, 1)
  let written = 0
  await sendChanges(items, result.confirmed, () => true, async () => { written++ })
  assert.equal(written, 1)
  assert.equal(await sendChanges(items, {}, () => false, async () => { written++ }), undefined)
  assert.equal(written, 1)
})

const empty = { notes: [], tasks: [], reminders: [] }
const planning = { revision: 1, receipts: {}, events: [], blocks: [], durations: {} }
const now = '2030-10-14T11:00:00Z'
const entry = (char, title, due) => ({ id: char.repeat(64), title, due, text: 'S. 18' })

test('iOS inbox imports as new records once, including after local deletion, without echo to Apple', () => {
  const rows = [entry('a', 'Notiz: Ideen'), entry('b', 'Aufgabe: Drucken', '2030-10-20'), entry('c', 'Treffen', now)]
  const { state, planning: saved, added } = importIncoming(empty, planning, rows, now)
  assert.equal(added, 3)
  assert.equal(state.tasks[0].deadline, '2030-10-20')
  assert.equal(state.notes[0].title, 'Ideen')
  assert.equal(state.notes[0].content, 'S. 18')
  assert.equal(state.reminders[0].datetime, '2030-10-14T11:00:00.000Z')
  assert.equal(make('reminders', state).length, 0)
  assert.equal(make('calendar', state).length, 0)
  assert.equal(importIncoming(empty, saved, rows, now).added, 0)
  assert.equal(empty.tasks.length, 0)
})

test('inbox leaves incomplete reminders for correction and treats imported notes as literal text', () => {
  const bad = entry('b', 'Erinnerung: Rückruf')
  const rows = [bad, entry('c', 'Heute'), { ...entry('d', 'Notiz: Text'), text: '<img>' }]
  const next = importIncoming(empty, planning, rows, now)
  assert.equal(next.skipped, 1)
  assert.equal(next.state.tasks[0].title, 'Heute')
  assert.equal(next.state.reminders.length, 0)
  assert.notEqual(next.state.notes[0].content, '<img>')
  assert.equal(importIncoming(next.state, next.planning, [{ ...bad, due: now }], now).added, 1)
})

test('invalid Apple days leave no receipt and a corrected item imports once', () => {
  const task = entry('a', 'Task: Report', '2030-02-29')
  const reminder = entry('b', 'Reminder: Call', '2030-02-30T09:00:00Z')
  const result = importIncoming(empty, planning, [task, reminder, entry('c', 'Note: Keep')], now)
  assert.equal(result.added, 1)
  assert.equal(result.skipped, 2)
  assert.equal(result.state.tasks.length, 0)
  assert.equal(result.state.reminders.length, 0)
  assert.equal(Object.keys(result.planning.receipts).length, 1)
  const corrected = [
    { ...task, due: '2028-02-29', zone: 'Europe/Berlin' },
    { ...reminder, due: '2030-03-01T00:30:00+02:00' },
  ]
  const next = importIncoming(result.state, result.planning, corrected, now)
  assert.equal(next.added, 2)
  assert.equal(next.state.tasks[0].deadline, '2028-02-29')
  assert.equal(next.state.tasks[0].deadlineTimeZone, 'Europe/Berlin')
  assert.equal(next.state.reminders[0].datetime, '2030-02-28T22:30:00.000Z')
  assert.equal(importIncoming(empty, next.planning, corrected, now).added, 0)
})
