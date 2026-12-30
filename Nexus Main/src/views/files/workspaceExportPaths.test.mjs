import assert from 'node:assert/strict'
import test from 'node:test'
import { planWorkspaceExportPaths as plan } from './workspaceExportPaths.ts'

const empty = { notes: [], codes: [], tasks: [], reminders: [], canvases: [] }
const pair = ['abcdefgh-a', 'abcdefgh-b'].map(id => ({
  id, title: 'Same Name', name: 'Same Name', lang: 'typescript',
}))

test('equal titles and equal ID prefixes keep distinct paths and source records in every category', () => {
  const snapshot = Object.fromEntries(Object.keys(empty).map(key => [key, pair]))
  const paths = plan(snapshot)
  const files = Object.values(paths).flat()
  assert.equal(new Set(files.map(x => x.path.toLowerCase())).size, 10)
  assert.deepEqual(paths.notes.map(x => x.path), ['notes/1-same-name.md', 'notes/2-same-name.md'])
  assert.deepEqual(paths.codes.map(x => x.path), ['code/1-same-name.ts', 'code/2-same-name.ts'])
  for (const rows of Object.values(paths)) {
    assert.equal(rows[0].record, pair[0])
    assert.equal(rows[1].record, pair[1])
  }
})

test('filenames are bounded ASCII leaves, independent of IDs, with a safe extension', () => {
  const first = Object.freeze({ id: 'foreign/id', name: 'CON. ', lang: 'x'.repeat(17) })
  const codes = [first, { id: '2', name: '🌿', lang: '' }, { id: '3', name: 'A'.repeat(300), lang: 'shell' }]
  const rows = plan({ ...empty, codes }).codes
  assert.deepEqual(rows.map(x => x.path), ['code/1-con.txt', 'code/2-item.txt', 'code/3-' + 'a'.repeat(48) + '.sh'])
  assert.equal(rows[0].record.id, first.id)
  assert.equal(plan({ ...empty, codes }).codes[0].path, rows[0].path)
})

test('a late duplicate or blank ID rejects the entire plan, numbering never wraps', () => {
  for (const id of ['  ', 'same', null]) {
    assert.throws(() => plan({ ...empty, notes: pair, canvases: [{ id: 'same' }, { id }] }), /Datensatz-ID/)
  }
  const tasks = Array.from({ length: 1001 }, (_, index) => ({ id: String(index) }))
  assert.equal(plan({ ...empty, tasks }).tasks[1000].path, 'tasks/1001-item.json')
})
