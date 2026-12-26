import test from 'node:test'
import assert from 'node:assert/strict'
import { localDeadline, deadlineChange, normalizeTags, taskFilter } from './taskModel.ts'

test('editing a task preserves precise instants and associates a zone only with new civil deadlines', () => {
  const original = { deadline:'2026-03-29T23:59:07.456Z' }
  assert.deepEqual(deadlineChange(original,localDeadline(original.deadline),'Europe/Berlin'), {})
  assert.deepEqual(deadlineChange(undefined,'2026-03-29','Europe/Berlin'), { deadline:'2026-03-29', deadlineTimeZone:'Europe/Berlin' })
  assert.deepEqual(deadlineChange({deadline:'2026-03-29',deadlineTimeZone:'Asia/Tokyo'},'2026-03-29','UTC'), {})
})
test('focus skips blocked work and combined filters preserve the shared reason order', () => {
  const tasks = [{ id:'a', status:'doing', title:'Alpha', tags:['UX'] }, { id:'b', status:'todo', title:'Beta', priority:'high', tags:['UX'] }, { id:'c', status:'todo', title:'Gamma' }]
  const facts = new Map([['c',['due-soon']], ['b',['blocked','high-priority']], ['a',['unplanned']]])
  assert.deepEqual(taskFilter(tasks,facts,'focus','',[],'').map(row => row.id), ['c','a'])
  assert.deepEqual(taskFilter(tasks,facts,'blocked','be',['high'],'UX').map(row => row.id), ['b'])
  assert.deepEqual(normalizeTags(' #UX,, UX, today '), ['UX','today'])
})
