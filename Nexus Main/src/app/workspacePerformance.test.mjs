import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyPlanningDocument } from '../../../packages/nexus-core/src/planning/domain.ts'
import { parseRuntimeExchange } from '../../../packages/nexus-core/src/workspace/runtimeExchange.ts'
import { buildNoteKnowledgeGraph, rankNotesForQuery } from '../../../packages/nexus-core/src/notes/knowledge.ts'
import { encodeDiskRuntime } from './workspaceDiskEncoding.ts'
import { readLooseWorkspace } from './workspaceDirectory.ts'
import { exportProjectFiles } from './projectFiles.ts'
import { nodeTasks } from '../views/canvas/nodeSources.ts'

const empty = () => ({
  notes: [], tasks: [], codes: [], reminders: [], workspaces: [], folders: [], canvases: [],
  openNoteIds: [], openCodeIds: [], activeNoteId: null, activeCodeId: null,
  activeCanvasId: null, activeWorkspaceId: null, planning: emptyPlanningDocument('fixture'),
})

test('compact disk snapshots roundtrip including metadata and detect same-timestamp changes', () => {
  const state = empty()
  state.notes.push({ id: 'one', title: 'Eins', content: 'Zeile\n"ä" 😀', tags: [], dirty: false,
    created: '2026-01-01', updated: '2026-01-02', extra: { retain: true } })
  const encoded = encodeDiskRuntime(state)
  assert.deepEqual(parseRuntimeExchange(encoded.content).state, state)
  assert.equal(encodeDiskRuntime(state, encoded.state), null)
  state.notes[0].content += '!'
  assert.notEqual(encodeDiskRuntime(state, encoded.state), null)
  assert.throws(() => encodeDiskRuntime({ ...state, notes: [null] }), /notes/)
})

test('search and backlinks follow edited text and preserve accents and preview scoring', () => {
  const one = { id: 'a', title: 'Alpha', content: 'Crème  brûlée  [[Beta]]' }
  const two = { id: 'b', title: 'Beta', content: '' }
  assert.equal(rankNotesForQuery([one], 'creme')[0].preview, 'Crème brûlée [[Beta]]')
  assert.equal(buildNoteKnowledgeGraph([one, two]).incomingByNoteId.get('b')[0].sourceId, 'a')
  one.content = 'test '.repeat(400)
  assert.equal(rankNotesForQuery([one], 'creme').length, 0)
  assert.equal(rankNotesForQuery([one], 'test', 1, false)[0].score, 120)
  assert.equal(buildNoteKnowledgeGraph([one, two]).outgoingByNoteId.get('a').length, 0)
})

test('canvas subscriptions ignore unrelated edits and expose the picker again on deletion', () => {
  const tasks = Array.from({ length: 541 }, (_, index) => ({ id: String(index) }))
  const linked = nodeTasks(tasks, '540')
  assert.deepEqual(linked, [tasks[540]])
  assert.equal(nodeTasks([{ id: 'new' }, ...tasks], '540'), linked)
  const removed = tasks.slice(0, -1)
  assert.equal(nodeTasks(removed, '540'), removed)
  assert.equal(nodeTasks(tasks, null), tasks)
})

test('paged project imports preserve nested folder order with bounded parallel reads', async () => {
  let active = 0, peak = 0
  const dir = path => ({ path, isDirectory: true })
  const fs = {
    async readDir(path, recursive, offset) {
      assert.equal(recursive, false)
      if (path === 'root/Nexus Workspace') return { ok: false, code: 'ENOENT' }
      if (path === 'root') return { ok: true, entries: [dir('root/node_modules'), dir('root/Studio'), dir('root/Nexus Exports')] }
      if (path === 'root/Studio') return { ok: true, entries: [dir('root/Studio/Notes')] }
      assert.equal(path, 'root/Studio/Notes')
      return { ok: true, entries: Array.from({ length: 5 }, (_, i) => ({ path: path + '/' + ((offset || 0) + i) + '.md' })),
        nextOffset: offset ? undefined : 5 }
    },
    async read(path) {
      peak = Math.max(peak, ++active)
      await new Promise(resolve => setTimeout(resolve, path.endsWith('0.md') ? 10 : 1))
      active--
      return { ok: true, data: '# ' + path.split('/').pop() }
    },
  }
  const imported = (await readLooseWorkspace('root', fs)).applyTo(empty())
  assert.equal(peak, 4)
  assert.deepEqual(imported.notes.map(n => n.title), Array.from({ length: 10 }, (_, i) => i + '.md'))
  assert.deepEqual(imported.folders.map(f => f.name), ['Studio', 'Notes'])
  assert.equal(imported.folders[1].parentId, imported.folders[0].id)
  assert.ok(imported.notes.every(n => n.folderId === imported.folders[1].id))
})

test('project export uses safe unique paths, longest canvas prefix, and commits the manifest last', async () => {
  const input = {
    ...empty(), folders: [{ id: 'a', name: 'Nova' }, { id: 'b', name: 'Nova Studio' }, { id: 'n', name: 'Notes', parentId: 'b' }],
    notes: ['Intro', 'INTRO', '../CON'].map((title, i) => ({ id: String(i), title, folderId: 'n', content: 'body' })),
    tasks: [{ id: 't', title: 'CON', folderId: 'n' }], canvases: [{ id: 'c', name: 'Nova Studio Mindmap' }],
  }
  const writes = new Map()
  const { directory, count } = await exportProjectFiles('root', input, async (path, body, revision) => {
    assert.equal(revision, null)
    assert.ok(!path.split('/').includes('..'))
    writes.set(path, body)
    return { ok: true }
  })
  const prefix = 'root/' + directory + '/Nova Studio/'
  assert.equal(count, 5)
  assert.equal(writes.get(prefix + 'Notes/INTRO-2.md'), 'body')
  assert.ok(writes.has(prefix + 'Tasks/_CON.json'))
  assert.ok(writes.has(prefix + 'Canvas/Nova Studio Mindmap.nexus-canvas.json'))
  assert.equal([...writes.keys()].at(-1), 'root/' + directory + '/manifest.json')
  const partial = []
  await assert.rejects(exportProjectFiles('root', input, async path => {
    partial.push(path)
    return { ok: false, error: 'conflict' }
  }), /unvollständig/)
  assert.ok(!partial.some(path => path.endsWith('manifest.json')))
})
