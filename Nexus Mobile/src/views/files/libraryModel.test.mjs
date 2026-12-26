import assert from 'node:assert/strict'
import test from 'node:test'
import { canMoveFolder, folderTrail, libraryResults, snapshotInfo } from './libraryModel.ts'

test('folder navigation handles orphaned and cyclic data without following it indefinitely', () => {
  const folders = [
    { id: 'a', parentId: null }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'b' },
    { id: 'orphan', parentId: 'missing' }, { id: '1', parentId: '2' }, { id: '2', parentId: '1' },
  ]
  assert.deepEqual(folderTrail(folders, 'c').map(folder => folder.id), ['a', 'b', 'c'])
  assert.equal(folderTrail(folders, '1').length, 2)
  assert.equal(canMoveFolder(folders, 'a', 'c'), false)
  assert.equal(canMoveFolder(folders, 'a', 'a'), false)
  assert.equal(canMoveFolder(folders, 'c', 'a'), true)
  assert.equal(canMoveFolder(folders, 'c', 'orphan'), false)
  assert.equal(canMoveFolder(folders, 'c', '1'), false)
  assert.equal(canMoveFolder(folders, 'orphan', null), true)
})

test('filters preserve source order and scope collection memberships by type and id', () => {
  const note = { id: 'x', title: 'Ziel', tags: ['Reise'], folderId: 'a', type: 'note', pinned: true }
  const task = { id: 'x', title: 'Ankunft', type: 'task', preview: 'Flugplan' }
  const data = [note, task]
  const collection = { noteIds: ['x'], taskIds: [] }
  const filter = patch => libraryResults(data, { order: 'title', type: 'all', scope: 'all', query: '', ...patch }, [collection], collection)
  assert.deepEqual(filter({}), [task, note])
  assert.deepEqual(filter({ scope: 'workspace' }), [note])
  assert.deepEqual(filter({ scope: 'unassigned' }), [task])
  assert.deepEqual(filter({ query: 'REISE' }), [note])
  assert.deepEqual(filter({ query: 'flugplan' }), [task])
  assert.deepEqual(filter({ folder: null }), [task])
  assert.deepEqual(filter({ folder: 'a', type: 'task' }), [])
  assert.deepEqual(data, [note, task])
})

test('exchange preview flags old, invalid and empty exports', () => {
  const state = { notes: [], codes: [], tasks: [], reminders: [], canvases: [], workspaces: [] }
  const now = Date.parse('2026-12-01T00:00:00Z')
  const info = exportedAt => snapshotInfo({ state, exportedAt }, now)
  assert.equal(info(new Date(now).toISOString()).riskLevel, 'high')
  state.tasks.push({ id: 'a' })
  assert.equal(info(new Date(now).toISOString()).riskLevel, 'low')
  assert.equal(info('bad date').riskLevel, 'high')
  assert.equal(info('2026-11-29T00:00:00Z').riskLevel, 'medium')
  assert.equal(info('2026-10-01T00:00:00Z').riskLevel, 'high')
})
