import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyPlanningDocument } from '../../../packages/nexus-core/src/planning/domain.ts'
import { parseRuntimeExchange } from '../../../packages/nexus-core/src/workspace/runtimeExchange.ts'
import { buildNoteKnowledgeGraph, rankNotesForQuery } from '../../../packages/nexus-core/src/notes/knowledge.ts'
import { encodeDiskRuntime } from './workspaceDiskEncoding.ts'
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
