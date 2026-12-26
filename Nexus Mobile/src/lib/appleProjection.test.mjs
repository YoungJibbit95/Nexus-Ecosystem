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
