import test from 'node:test'
import assert from 'node:assert/strict'
import { contextTargets, noteReminders, searchTargets } from './contextTargets.ts'

const project = (id, name, nodes) => ({ id, name, nodes })
const node = (id, title, linkedNoteId) => ({ id, title, linkedNoteId })

test('references stay project-scoped and filtered by linked note', () => {
  const a = project('a', 'Garten', [node('same', 'Samen', 'one'), node('x', 'Dünger', 'two')])
  const b = project('b', 'Küche', [node('same', 'Kräuter', 'one')])
  const links = contextTargets([], [a, b], 'one')
  assert.deepEqual(links.map(link => link.ref), [
    { kind: 'canvas-node', canvasId: 'a', id: 'same' },
    { kind: 'canvas-node', canvasId: 'b', id: 'same' },
  ])
  assert.equal(searchTargets(links, ' KRÄU küche ')[0].ref.canvasId, 'b')
  assert.equal(searchTargets(links, 'garten kräuter').length, 0)
})

test('repair cannot pick an ambiguous destination or read the body', () => {
  const a = project('a', 'A', [node('one', '', 'n')])
  const b = project('b', 'B', [node('x', 'A', 'n'), node('x', 'B', 'n')])
  const note = { id: 'n', title: 'N', get content() { throw new Error('body') } }
  assert.deepEqual(contextTargets([note, note], [a, a, b]), [])
  assert.equal(contextTargets([note], [b])[0].ref.id, 'n')
})

test('direct reminder backlinks retain completed items after open ones', () => {
  const reminders = [
    { id: '1', linkedNoteId: 'n', done: true }, { id: '2', linkedNoteId: 'n', done: false },
    { id: '3', linkedNoteId: 'n' }, { id: '3', linkedNoteId: 'other' },
  ]
  assert.deepEqual(noteReminders(reminders, 'n').map(item => item.id), ['2', '1'])
  assert.equal(reminders[0].id, '1')
})
