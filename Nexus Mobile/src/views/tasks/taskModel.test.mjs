import test from 'node:test'
import assert from 'node:assert/strict'
import { createReminderTimeEdit, resolveReminderTimeEdit } from '../../../../packages/nexus-core/src/time/reminderTimeEdit.ts'
import { normalizeTags, taskFilter, taskLanes, taskSelection } from './taskModel.ts'
import { deadlineChange, formatDeadline, reminderInstant } from './taskDeadline.ts'

test('editing a task preserves precise instants and associates a zone only with new civil deadlines', () => {
  const original = { deadline:'2026-03-29T23:59:07.456Z' }
  const edit = createReminderTimeEdit(original.deadline, 'Europe/Berlin')
  assert.equal(edit.initialLocal, '2026-03-30T01:59')
  const same = resolveReminderTimeEdit(edit, edit.initialLocal)
  assert.deepEqual(deadlineChange(original,'2026-03-30','Europe/Berlin',same), {})
  assert.equal(reminderInstant(same),original.deadline)
  assert.deepEqual(deadlineChange(original,'2026-03-30','Europe/Berlin',null), { deadline:'2026-03-30', deadlineTimeZone:'Europe/Berlin' })
  assert.deepEqual(deadlineChange(undefined,'2026-03-29','Europe/Berlin',null), { deadline:'2026-03-29', deadlineTimeZone:'Europe/Berlin' })
  assert.deepEqual(deadlineChange({deadline:'2026-03-29',deadlineTimeZone:'Asia/Tokyo'},'2026-03-29','UTC',null), {})
  assert.deepEqual(deadlineChange(original,'','UTC',null), { deadline:undefined, deadlineTimeZone:undefined })
  assert.match(formatDeadline(original), /\d\d:\d\d Uhr/)
})
test('a clock gap or ambiguous minute never silently moves a deadline or its reminder', () => {
  const edit = createReminderTimeEdit('', 'Europe/Berlin')
  for (const local of ['2026-03-29T02:30','2026-10-25T02:30','2026-10-25T']) {
    const time = resolveReminderTimeEdit(edit, local)
    assert.equal(deadlineChange(undefined,local.slice(0,10),edit.timeZone,time), null)
    assert.equal(reminderInstant(time), null)
  }
  const later = resolveReminderTimeEdit(edit,'2026-10-25T02:30','2026-10-25T01:30:00.000Z')
  const patch = deadlineChange({deadline:'2026-10-25',deadlineTimeZone:'Asia/Tokyo'},'2026-10-25',edit.timeZone,later)
  assert.deepEqual(patch, {deadline:'2026-10-25T01:30:00.000Z',deadlineTimeZone:undefined})
  assert.equal(reminderInstant(later), patch.deadline)
  assert.equal(reminderInstant(null, 0), '1970-01-01T01:00:00.000Z')
})
test('an existing fold and its original fractional seconds survive a title-only edit', () => {
  const original = { deadline:'2026-11-01T01:25:14.987-05:00' }
  const edit = createReminderTimeEdit(original.deadline,'America/New_York')
  const time = resolveReminderTimeEdit(edit,edit.initialLocal)
  assert.equal(time.selectedOccurrence,'2026-11-01T06:25:00.000Z')
  assert.deepEqual(deadlineChange(original,'2026-11-01',edit.timeZone,time), {})
  assert.equal(reminderInstant(time),original.deadline)
})
test('focus skips blocked work and combined filters preserve the shared reason order', () => {
  const tasks = [{ id:'a', status:'doing', title:'Alpha', tags:['UX'] }, { id:'b', status:'todo', title:'Beta', priority:'high', tags:['UX'] }, { id:'c', status:'todo', title:'Gamma' }]
  const facts = new Map([['c',['due-soon']], ['b',['blocked','high-priority']], ['a',['unplanned']]])
  assert.deepEqual(taskFilter(tasks,facts,'focus','',[],'').map(row => row.id), ['c','a'])
  assert.deepEqual(taskFilter(tasks,facts,'blocked','be',['high'],'UX').map(row => row.id), ['b'])
  assert.deepEqual(normalizeTags(' #UX,, UX, today '), ['UX','today'])
})

test('status summaries preserve the filtered order and respect hidden completed tasks', () => {
  const tasks = ['doing', 'done', 'todo', 'doing'].map((status, id) => ({ status, id }))
  const open = taskLanes(tasks, false)
  assert.deepEqual(open.all.map(t => t.id), [0, 2, 3])
  assert.deepEqual(open.doing.map(t => t.id), [0, 3])
  assert.equal(open.todo.length, 1)
  assert.deepEqual(taskLanes(tasks, true).all, tasks)
  assert.deepEqual(taskLanes([], true), { all: [], todo: [], doing: [], done: [] })
})

test('batch edits drop filtered, collapsed and paginated tasks and require a fresh delete confirmation', () => {
  const rows = [
    {id:'a', status:'todo', title:'Alpha', tags:['day']},
    {id:'b', status:'doing', title:'Beta', tags:['week']},
    {id:'c', status:'done', title:'Closed', tags:[]},
  ]
  const selected = ['a','b']
  const view = (query='', tag='') => taskFilter(rows,new Map(),'board',query,[],tag)
  for (const page of [taskLanes(view(),true).doing, view('Beta'), view('', 'week'), view().slice(1,2)]) {
    const { selection, confirmDelete } = taskSelection(page,selected,selected)
    assert.deepEqual(selection,['b'])
    assert.equal(confirmDelete,false)
    assert.deepEqual(taskSelection(rows,selection,null).selection,['b'])
    assert.equal(taskSelection(rows,selection,selection).confirmDelete,true)
  }
  assert.equal(taskSelection(rows,['a'],['b']).confirmDelete,false)
  assert.deepEqual(taskSelection([],selected,selected), {selection:[],confirmDelete:false})
  assert.deepEqual(taskSelection(taskLanes(view(),false).all,['a','c'],null).selection,['a'])
  const many = Array.from({length:36},(_,i) => ({id:String(i)}))
  assert.deepEqual(taskSelection(many.slice(0,35),['34','35'],null).selection,['34'])
})
