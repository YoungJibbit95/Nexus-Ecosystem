import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkspaceBackupSnapshot, parseWorkspaceBackupSnapshot } from './workspaceBackup.ts'
import { buildImportBackup } from './importBackup.ts'
import { noteSections } from '../views/notes/notesDocumentSections.ts'
import { buildContextRelations } from '../../../packages/nexus-core/src/planning/contextRelations.ts'

const note = {
  id: 'one', title: 'Linked', tags: [], dirty: false, created: '2026-01-01', updated: '2026-01-02',
  content: '## A [long]   block 👋\n'.repeat(32000),
}

test('journal preparation detaches large documents and rejects changes after verification', () => {
  const source = createWorkspaceBackupSnapshot({ app: { notes: [note] } })
  const prepare = value => parseWorkspaceBackupSnapshot(value, true)
  const first = prepare(source)
  assert.ok(first.ok)
  const second = prepare(first.snapshot)
  assert.ok(second.ok)
  assert.deepEqual(second, parseWorkspaceBackupSnapshot(first.snapshot))
  assert.notEqual(first.snapshot.data.app.notes[0], second.snapshot.data.app.notes[0])
  const changed = prepare(source).snapshot
  changed.data.app.notes[0].content = '!' + note.content.slice(1)
  assert.equal(prepare(changed).ok, false)
  const modified = prepare(source).snapshot
  modified.data.app.notes[0].extension = { extra: 'new' }
  assert.equal(prepare(modified).ok, false)
  assert.equal(second.snapshot.data.app.notes[0].content, note.content)
})

test('import worker stops after transport failure and never retries a rejected snapshot', async () => {
  const source = { app: { notes: [note], codes: [], tasks: [] }, canvas: { canvases: [] } }
  let stopped = 0
  const transport = postMessage => ({ postMessage, terminate() { stopped++ } })
  const result = await buildImportBackup(source, () => transport(function () { this.onerror() }))
  assert.ok(parseWorkspaceBackupSnapshot(result).ok)
  assert.equal(stopped, 1)
  await assert.rejects(buildImportBackup(source, () => transport(function () {
    this.onmessage({ data: { error: 'invalid snapshot' } })
  })), /invalid snapshot/)
  assert.equal(stopped, 2)
  let opened = false
  await buildImportBackup({ ...source, app: { ...source.app, notes: [] } }, () => { opened = true })
  assert.equal(opened, false)
})

test('small card sections preserve whole fences, spacing and UTF-16 offsets', () => {
  for (const nl of ['\n', '\r\n']) {
    const block = ['```nexus-callout', 'info | 📌', 'x'.repeat(245), '```', '', ''].join(nl)
    const intro = '# Test' + nl + nl + block.repeat(2)
    const source = intro + block.repeat(6) + '# Next' + nl + 'z'.repeat(34000)
    const parts = noteSections(source, 480, true)
    assert.equal(parts[0].end, intro.length)
    assert.equal(parts[0].continuesCallouts, true)
    assert.equal(parts.map(({ start, end }) => source.slice(start, end)).join(''), source)
    assert.equal(noteSections(source, 1800)[0].end, source.indexOf('# Next'))
    assert.equal(noteSections('````example' + nl + source + nl + '````', 480, true), null)
  }
})

test('context excerpts match the complete replacement even across spaces and UTF-16 boundaries', () => {
  for (const content of [note.content, ' x\u00a0##   ', 'x'.repeat(219) + ' [] ab', 'x'.repeat(219) + '👋', 'x'.repeat(219) + '   ']) {
    const result = buildContextRelations([{ id: 't', linkedNoteId: note.id }], { notes: [{ ...note, content }], canvases: [] })
    const expected = content.replace(/[#*`\[\]()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220)
    assert.equal(result.byTask.get('t')[0].summary, expected)
  }
})
