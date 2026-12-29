// From packages/nexus-core, pipe runtime.json to:
// node --import tsx "../../Nexus Main/scripts/benchmark-workspace.mjs"
// Runs against an in-memory sink. Prints timings and counts only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseRuntimeExchange, createRuntimeExchange } from '../../packages/nexus-core/src/workspace/runtimeExchange.ts'
import { rankNotesForQuery } from '../../packages/nexus-core/src/notes/knowledge.ts'
import { createStoreManagerStorage } from '../../packages/nexus-core/src/storage/browserPersistence.ts'
import { encodeDiskRuntime } from '../src/app/workspaceDiskEncoding.ts'
import { exportProjectFiles } from '../src/app/projectFiles.ts'
import { createWorkspaceBackupSnapshot, parseWorkspaceBackupSnapshot, createWorkspaceBackupPreview } from '../src/app/workspaceBackup.ts'
import { noteSections } from '../src/views/notes/notesDocumentSections.ts'

const original = parseRuntimeExchange(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
assert.ok(original?.version === 2, 'Expected a version 2 runtime on stdin')
const { planning, reminderOccurrences, ...runtime } = original.state
const { canvases, workspaces, activeCanvasId, activeWorkspaceId, ...app } = runtime
const results = {}
async function measure(label, operation) {
  const samples = []
  for (let index = 0; index < 7; index++) {
    const start = performance.now()
    await operation(index)
    samples.push(+(performance.now() - start).toFixed(2))
  }
  results[label] = { medianMs: [...samples].sort((a, b) => a - b)[3], samples }
}

await measure('search', index => rankNotesForQuery(app.notes, ['a', 'ren', 'rend', 'render', 'renderer', 'rendering', 'core'][index]))
const sources = { app, canvas: { canvases, activeCanvasId }, workspaces: { workspaces, activeWorkspaceId },
  workspaceFs: {}, terminal: {}, planning, reminderOccurrences }
const backup = createWorkspaceBackupSnapshot(sources)
await measure('backupCreate', () => createWorkspaceBackupSnapshot(sources))
await measure('backupValidate', () => assert.ok(parseWorkspaceBackupSnapshot(backup).ok))
await measure('backupPreview', () => {
  const preview = createWorkspaceBackupPreview(backup, sources)
  assert.equal(preview.conflicts.length, 0)
  assert.equal(preview.newItems, 0)
})
await measure('noteSections', () => app.notes.forEach(({content}) => noteSections(content)))
for (const {content} of app.notes) {
  const parts = noteSections(content)
  if (parts) assert.equal(parts.map(p => content.slice(p.start, p.end)).join(''), content)
}
let latest
globalThis.window = { addEventListener() {}, removeEventListener() {}, localStorage: { setItem(_, value) { latest = value } } }
globalThis.document = window
for (const deferEncoding of [false, true]) {
  const store = createStoreManagerStorage({ debounceMs: 60000, deferEncoding })
  await measure(deferEncoding ? 'deferred20Edits' : 'eager20Edits', async () => {
    for (let i = 0; i < 20; i++) store.setItem('test', { state: { ...app, activeNoteId: String(i) } })
    assert.ok(await store.flush())
  })
  assert.equal(JSON.parse(latest).value.state.activeNoteId, '19')
  store.dispose()
}
await measure('previousDiskEncoding', () => {
  const snapshot = createRuntimeExchange('Nexus Main', runtime, planning, reminderOccurrences)
  JSON.stringify(snapshot.state)
  return JSON.stringify(snapshot, null, 2)
})
await measure('compactDiskEncoding', () => encodeDiskRuntime(original.state))
const encoded = encodeDiskRuntime(original.state)
assert.deepEqual(parseRuntimeExchange(encoded.content).state, original.state)
const paths = new Set()
const { count } = await exportProjectFiles('sample', runtime, async (path, body, revision) => {
  assert.equal(revision, null)
  assert.ok(Buffer.byteLength(body) <= 2 * 1024 * 1024)
  assert.ok(!paths.has(path.toLowerCase()))
  paths.add(path.toLowerCase())
  return { ok: true }
})
console.log(JSON.stringify({
  notes: app.notes.length, tasks: app.tasks.length, nodes: canvases.reduce((n, c) => n + c.nodes.length, 0),
  diskBytes: Buffer.byteLength(encoded.content), exportedFiles: count, results,
}, null, 2))
