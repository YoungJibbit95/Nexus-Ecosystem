import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTaskBoard, filterTaskBoard, selectedOnBoard, TASK_WORK_MODES } from './taskBoardModel.ts'

const now = Date.parse('2026-12-13T10:00:00Z')
const hours = n => new Date(now + n * 3600000).toISOString()
const task = (id, fields = {}) => ({ id, title: id, status: 'todo', priority: 'mid', tags: [], ...fields })
const tasks = [
  task('normal'),
  task('first', { deadline: hours(48), tags: ['today'] }),
  task('second', { deadline: hours(-1), tags: ['today'] }),
  task('working', { status: 'doing', priority: 'high' }),
  task('finished', { status: 'done', priority: 'high', deadline: hours(-1), blocked: true }),
  task('waiting', { dependsOnTaskIds: ['working', 'finished', 'missing'], tags: ['focus'] }),
  task('manual', { blocked: true, deadline: 'invalid' }),
]

test('all work modes agree with their counters, including completed and missing dependencies', () => {
  const { rows, counts, stats, allTags } = buildTaskBoard(tasks, now)
  assert.deepEqual(counts, { board: 7, focus: 5, 'due-soon': 1, 'high-priority': 1, blocked: 2 })
  assert.deepEqual(stats, { total: 7, doing: 1, done: 1, overdue: 1 })
  assert.deepEqual(allTags, ['today', 'focus'])
  assert.equal(rows.find(r => r.task.id === 'waiting').dependencyCount, 1)
  for (const mode of TASK_WORK_MODES) {
    const result = filterTaskBoard(rows, mode, '', [], '', true)
    assert.equal(result.visible, counts[mode])
    assert.equal(Object.values(result.columns).flat().length, result.visible)
  }
  const ids = mode => filterTaskBoard(rows, mode, '', [], '', true).columns.todo.map(row => row.task.id)
  assert.deepEqual(ids('focus'), ['second', 'first', 'waiting', 'manual'])
  assert.deepEqual(ids('board'), ['normal', 'first', 'second', 'waiting', 'manual'])
})

test('deadlines enter and leave the 48-hour window without a store update', () => {
  const data = [task('future', { deadline: hours(50) })]
  const initial = buildTaskBoard(data, now)
  assert.equal(initial.nextChange, Date.parse(hours(2)))
  const due = buildTaskBoard(data, initial.nextChange)
  assert.equal(due.counts['due-soon'], 1)
  const late = buildTaskBoard(data, due.nextChange)
  assert.equal(late.stats.overdue, 1)
  assert.equal(late.counts['due-soon'], 0)
  assert.equal(late.nextChange, Infinity)
})

test('combined search, tag and priority filters stay current on immutable edits', () => {
  const original = task('a', { title: 'Räume', desc: 'Straße', priority: 'high', tags: ['focus'] })
  const data = [original, { ...original, status: 'done', id: 'b' }]
  const query = list => filterTaskBoard(buildTaskBoard(list, now).rows, 'board', '  STRAßE ', ['high'], 'focus', false)
  assert.equal(query(data).visible, 1)
  assert.equal(query([{ ...original, desc: 'edited' }]).visible, 0)
  assert.equal(query([{ ...original, priority: 'low' }]).visible, 0)
  assert.equal(query([{ ...original, tags: [] }]).visible, 0)
})

test('batch actions lose hidden tasks on search, work mode, tag, status or priority change', () => {
  const { rows } = buildTaskBoard(tasks, now)
  const ids = ['normal','first','working','finished','removed']
  const visible = (mode='board', query='', priorities=[], tag='', done=true) =>
    [...selectedOnBoard(ids, filterTaskBoard(rows,mode,query,priorities,tag,done).columns)]
  assert.deepEqual(visible('board','FIRST'), ['first'])
  assert.deepEqual(visible('high-priority'), ['working'])
  assert.deepEqual(visible('board','',['high']), ['working','finished'])
  assert.deepEqual(visible('board','',[],'today'), ['first'])
  assert.deepEqual(visible('board','',[],'',false), ['normal','first','working'])
  assert.deepEqual(visible('board','absent'), [])
  assert.deepEqual([...selectedOnBoard(visible('board','FIRST'),filterTaskBoard(rows,'board','',[],'',true).columns)], ['first'])
})
