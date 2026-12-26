import test from 'node:test'
import assert from 'node:assert/strict'
import { actionLabel, activityTarget, readFilters, selectActivity, selectAttention } from './fluxModel.ts'

const items = [
  { kind: 'planning', title: 'Meeting', detail: 'Überlappung', time: 200, reasons: ['conflict'] },
  { kind: 'task', title: 'A', time: 120, reasons: ['overdue', 'blocked', 'high-priority', 'unplanned'] },
  { kind: 'task', title: 'B', time: Infinity, reasons: ['unresolved', 'unplanned'] },
  { kind: 'reminder', title: 'C', time: 120, reasons: ['due-soon'] },
  { kind: 'task', title: 'D', time: Infinity, reasons: ['high-priority', 'unplanned'] },
]
const defaults = readFilters(null)
const select = (patch, needle = '') => selectAttention(items, { ...defaults, ...patch }, needle, { 'high-priority': 'Hohe Priorität' })

test('all presets count the same candidates, including items with more than one reason', () => {
  const { counts, rows } = select({ preset: 'focus' })
  assert.deepEqual(counts, { all: 5, overdue: 1, 'due-soon': 1, 'high-priority': 2, blocked: 1, unresolved: 1, conflict: 1, focus: 1, 'reminder-triage': 1, 'task-backlog': 3 })
  for (const [preset, count] of Object.entries(counts)) assert.equal(select({ preset }).rows.length, count)
  assert.deepEqual(rows, [items[4]])
  assert.deepEqual(select({ kind: 'task', focus: true }, 'priorität').rows, rows)
  assert.equal(select({ focus: true, preset: 'blocked' }).rows.length, 0)
  assert.equal(select({ kind: 'task' }).counts.all, 3)
})

test('time order is stable for ties and unscheduled items, leaving severity order intact', () => {
  assert.deepEqual(select({ sort: 'time' }).rows.map(row => row.title), ['A', 'C', 'Meeting', 'B', 'D'])
  assert.deepEqual(select({}).rows.map(row => row.title), ['Meeting', 'A', 'B', 'C', 'D'])
  assert.equal(select({}, 'überlappung').counts.conflict, 1)
})

test('persisted preferences round-trip and invalid values fall back independently', () => {
  const settings = { kind: 'planning', preset: 'conflict', focus: true, sort: 'time', source: 'code' }
  assert.deepEqual(readFilters(JSON.stringify(settings)), settings)
  assert.deepEqual(readFilters('{'), defaults)
  assert.deepEqual(readFilters('{"source":"note","kind":"x","focus":"false","preset":"bad"}'), { ...defaults, source: 'note' })
})

test('local history matches action labels and source, newest first without mutating the store', () => {
  const rows = [
    { type: 'task', targetName: 'Alpha', action: 'created', timestamp: '2026-03-01T10:00:00Z' },
    { type: 'note', targetName: 'Alpha', action: 'created', timestamp: '2026-03-01T12:00:00Z' },
  ]
  assert.deepEqual(selectActivity(rows, 'all', 'erstellt'), [rows[1], rows[0]])
  assert.deepEqual(selectActivity(rows, 'task', 'alpha'), [rows[0]])
  assert.equal(actionLabel('status:todo->done'), 'Offen → Erledigt')
})

test('opening activities rejects deleted, ambiguous and unrelated targets', () => {
  const catalog = { notes: [{ id: 'a', title: 'M' }, { id: 'b', title: 'M' }], codes: [{ id: 'c', name: 'file.ts' }], reminders: [{ id: 'r' }], tasks: [] }
  assert.equal(activityTarget({ type: 'note', targetName: 'M' }, catalog), null)
  assert.equal(activityTarget({ type: 'code', targetId: 'old', targetName: 'file.ts' }, catalog), null)
  assert.deepEqual(activityTarget({ type: 'code', targetName: 'file.ts' }, catalog), { kind: 'code', id: 'c' })
  assert.deepEqual(activityTarget({ type: 'note', targetName: 'Old name', targetId: 'b' }, catalog), { kind: 'note', id: 'b' })
  assert.deepEqual(activityTarget({ type: 'reminder', targetId: 'r' }, catalog), { kind: 'reminder', id: 'r' })
  assert.equal(activityTarget({ type: 'task', targetId: 'r' }, catalog), null)
  assert.equal(activityTarget({ type: 'system', targetId: 'r' }, catalog), null)
})
