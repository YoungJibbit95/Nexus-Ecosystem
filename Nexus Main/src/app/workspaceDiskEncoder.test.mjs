import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlanningDocument } from '../../../packages/nexus-core/src/planning/domain.ts'
import { parseRuntimeExchange } from '../../../packages/nexus-core/src/workspace/runtimeExchange.ts'
import { createDiskProcessor } from './workspaceDiskEncoding.ts'
import { createWorkspaceDiskEncoder } from './workspaceDiskEncoder.ts'

function fixture() {
  return {
    notes: ['a', 'b', 'c'].map(id => ({
      id, title: id, content: 'Ä 😀'.repeat(10000), tags: [], dirty: false,
      created: '2026-01-01', updated: '2026-01-01', metadata: { id },
    })),
    codes: [], tasks: [], canvases: [], folders: [], workspaces: [], reminders: [],
    activeWorkspaceId: null, activeCanvasId: null, openNoteIds: [], activeNoteId: null,
    openCodeIds: [], activeCodeId: null, planning: emptyPlanningDocument('main'),
  }
}

function harness() {
  const process = createDiskProcessor(), requests = []
  const worker = {
    postMessage(request) {
      const copy = structuredClone(request)
      requests.push(copy)
      queueMicrotask(() => this.onmessage({ data: process(copy) }))
    },
    terminate() { this.stopped = true },
  }
  return { worker, requests, encoder: createWorkspaceDiskEncoder(() => worker) }
}

test('successful revision is the only commit point, including retry and revert', async () => {
  const { encoder, requests, worker } = harness()
  const first = fixture()
  assert.deepEqual(parseRuntimeExchange(await encoder.encode(first)).state, first)
  encoder.commit()
  assert.equal(await encoder.encode(first), null)
  assert.deepEqual(Object.keys(requests[1].fields), ['planning'])
  const changed = { ...first, notes: first.notes.map(n => n.id === 'b' ? { ...n, content: 'neu' } : n) }
  assert.deepEqual(parseRuntimeExchange(await encoder.encode(changed)).state, changed)
  assert.equal(requests[2].fields.notes, undefined)
  assert.deepEqual(requests[2].edits.notes, [[1, changed.notes[1]]])
  // An unsuccessful write must not suppress a retry, or dirty a revert.
  assert.deepEqual(parseRuntimeExchange(await encoder.encode(changed)).state, changed)
  assert.equal(await encoder.encode(first), null)
  encoder.dispose()
  assert.equal(worker.stopped, true)
})

test('reordering, removal and invalid snapshots retain a consistent delta base', async () => {
  const { encoder } = harness()
  const original = fixture()
  await encoder.encode(original)
  encoder.commit()
  await assert.rejects(encoder.encode({ ...original, notes: [null, ...original.notes.slice(1)] }), /notes/)
  assert.equal(await encoder.encode(original), null)
  for (const notes of [original.notes.slice().reverse(), original.notes.slice(1), [], original.notes]) {
    const current = { ...original, notes }
    assert.deepEqual(parseRuntimeExchange(await encoder.encode(current)).state, current)
    encoder.commit()
  }
})

test('worker transport failure restarts with a full validated snapshot and preserves deduplication', async () => {
  const { worker, encoder } = harness()
  const first = fixture()
  await encoder.encode(first)
  encoder.commit()
  worker.postMessage = () => { throw new Error('worker disconnected') }
  const next = { ...first, activeNoteId: 'b', openNoteIds: ['b'] }
  assert.deepEqual(parseRuntimeExchange(await encoder.encode(next)).state, next)
  assert.equal(worker.stopped, true)
  encoder.commit()
  assert.equal(await encoder.encode(next), null)
  await assert.rejects(encoder.encode({ ...first, notes: [null] }), /notes/)
})
