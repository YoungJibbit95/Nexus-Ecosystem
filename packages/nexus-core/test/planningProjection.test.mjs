import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlanningDocument, planningIssues, createDayIssueReader } from '../src/planning/domain.ts'
import { selectPlanningToday } from '../src/planning/today.ts'
import { taskEntityLabels, taskEntityLinks } from '../src/planning/entityLinks.ts'

const now = '2026-12-13T10:00:00Z'
const at = (m) => new Date(Date.parse(now) + m * 60000).toISOString()
const range = (id, from, to) => ({ id, start: at(from), end: at(to), timeZone: 'UTC' })

test('indexed conflicts match the command validator for ties, gaps, boundaries and dependencies', () => {
  const planning = emptyPlanningDocument('projection')
  const tasks = [{ id: 'a', status: 'todo', blocked: true, dependsOnTaskIds: ['missing', 'b'], deadline: now },
    { id: 'b', status: 'done' }]
  planning.events = [range('long', -1200, 900), range('left', -60, 0), range('right', 0, 60),
    range('tie', 0, 60), { ...range('bad', -1, 0), start: 'invalid' }]
  planning.blocks = Array.from({ length: 111 }, (_, i) => ({
    ...range('b' + i, (i * 13) % 320 - 140, (i * 13) % 320 - 115),
    taskId: i % 2 ? 'a' : 'missing', state: i % 5 ? 'active' : 'inactive',
  }))
  const byId = new Map(tasks.map(t => [t.id, t]))
  const read = createDayIssueReader(planning, byId)
  for (const entity of [...planning.blocks, ...planning.events]) {
    const block = 'taskId' in entity
    const task = byId.get(entity.taskId)
    const expected = planningIssues({ tasks, planning }, entity, 'UTC', task, entity.id)
    assert.deepEqual(read(entity, block, task), block ? expected : expected.filter(issue => issue.code === 'overlap'))
  }
})

test('today preserves overnight conflicts, inactive history, civil dates and snoozed reminders', () => {
  const planning = emptyPlanningDocument('overnight')
  planning.events = [range('previous-day', -680, -620)]
  planning.blocks = [
    { ...range('overnight', -650, -570), state: 'active', taskId: 'scheduled' },
    { ...range('old', 0, 20), state: 'inactive', taskId: 'orphan' },
  ]
  const tasks = [
    { id: 'scheduled', status: 'doing', dependsOnTaskIds: ['missing'] },
    { id: 'civil', status: 'todo', deadline: '2026-12-13', deadlineTimeZone: 'Europe/Berlin' },
    { id: 'late', status: 'todo', deadline: at(-3) },
    { id: 'finished', status: 'done', deadline: at(-10) },
  ]
  const reminders = [{ id: 'r', datetime: at(-900), snoozeUntil: at(10), done: false }]
  const result = selectPlanningToday({ planning, tasks, reminders, day: '2026-12-13', now,
    timeZone: 'UTC', horizon: { start: at(-600), end: at(840) } })
  assert.deepEqual(result.tasks.map(row => row.task.id), ['scheduled', 'civil', 'late'])
  assert.equal(result.tasks[0].blocked, true)
  assert.equal(result.dueTaskCount, 2)
  assert.equal(result.overdueTaskCount, 1)
  assert.equal(result.commitmentCount, 1)
  assert.equal(result.dueReminderCount, 1)
  assert.equal(result.reminderPoints[0].overdue, false)
  assert.equal(result.issues[0].entityId, 'previous-day')
  assert.deepEqual(result.unresolvedBlocks.map(row => row.id), ['old'])
})

test('labels match full links, reject ambiguous legacy IDs and never fetch document content', () => {
  const node = { id: 'n', title: 'Graph', content: 'body' }
  const catalog = { notes: [{ id: 'a', title: 'Note', content: 'body' }], canvases: [
    { id: 'one', nodes: [node] }, { id: 'two', nodes: [{ ...node }] },
  ] }
  const cases = [{ linkedNoteId: 'a', linkedCanvasNodeId: 'n' }, { linkedCanvasNodeId: 'missing' },
    { entityLinks: [{ kind: 'canvas-node', id: 'n', canvasId: 'one' }, { kind: 'note', id: 'a' }] }]
  const labels = task => taskEntityLinks(task, catalog).map(row => ({
    ...row, resolved: row.resolved && { title: row.resolved.title },
  }))
  const expected = cases.map(labels)
  for (const source of [...catalog.notes, ...catalog.canvases.flatMap(c => c.nodes)]) {
    Object.defineProperty(source, 'content', { get() { throw Error('Body read') } })
  }
  cases.forEach((task, i) => assert.deepEqual(taskEntityLabels(task, catalog), expected[i]))
  const renamed = { ...catalog, notes: [{ id: 'a', title: 'New' }] }
  assert.equal(taskEntityLabels(cases[0], renamed)[0].resolved.title, 'New')
  const duplicate = { ...catalog, notes: [...renamed.notes, ...renamed.notes] }
  assert.equal(taskEntityLabels(cases[0], duplicate)[0].resolved, null)
})
