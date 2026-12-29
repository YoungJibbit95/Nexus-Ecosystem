import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkspaceBackupSnapshot, parseWorkspaceBackupSnapshot } from './workspaceBackup.ts'
import { buildImportBackup } from './importBackup.ts'
import { copyParsedJson } from './copyParsedJson.ts'
import { createDateTimeFormatter } from '../lib/utils.ts'
import { cardRuns, intersectingSections, noteSections } from '../views/notes/notesDocumentSections.ts'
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

test('import copies preserve JSON metadata without sharing mutable containers', () => {
  const metadata = JSON.parse('{"__proto__":{"custom":[null,{"x":1}]},"constructor":{"own":true},"hasOwnProperty":42}')
  const data = { notes: [{ ...note, metadata }], extra: ['📝', null, false, 0, [1]] }
  const copy = copyParsedJson(data)
  assert.deepEqual(copy, data)
  const detached = copy.notes[0].metadata
  assert.equal(Object.getPrototypeOf(detached), Object.prototype)
  assert.ok(Object.hasOwn(detached, '__proto__'))
  detached.__proto__.custom[1].x = 2
  detached.constructor.own = false
  copy.extra[4].push(2)
  assert.equal(metadata.__proto__.custom[1].x, 1)
  assert.equal(metadata.constructor.own, true)
  assert.deepEqual(data.extra[4], [1])
})

test('journal compares nested metadata, statistics and checksum even when the object identity is unchanged', () => {
  const source = createWorkspaceBackupSnapshot({ app: { notes: [{ ...note, extra: { values: [1, { x: 2 }] } }] } })
  const prepare = value => parseWorkspaceBackupSnapshot(value, true)
  for (const edit of [
    copy => { copy.data.app.notes[0].extra.values[1].x = 3 },
    copy => { copy.data.app.notes[0].extra.values.pop() },
    copy => { copy.stats.notes++ },
    copy => { copy.checksum = 'invalid' },
  ]) {
    const copy = prepare(source).snapshot
    edit(copy)
    assert.equal(prepare(copy).ok, false)
  }
  const first = prepare(source).snapshot
  first.data.app.notes[0].extra = { values: [1, { x: 2 }] }
  const next = prepare(first).snapshot
  next.data.app.notes[0].extra.values[1].x = 4
  assert.equal(first.data.app.notes[0].extra.values[1].x, 2)
  assert.equal(prepare(next).ok, false)
})

test('dashboard renders the same local dates and invalid date placeholder', () => {
  const format = createDateTimeFormatter()
  const reference = new Intl.DateTimeFormat('de-DE', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  })
  for (const value of ['2026-03-29T01:00:00Z', '2026-10-25T02:25:00+02:00']) {
    assert.equal(format(value), reference.format(new Date(value)))
    assert.equal(format(new Date(value)), format(value))
  }
  assert.equal(format('invalid'), '—')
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

test('cards coalesce only unseen sections and keep their exact combined height', () => {
  const sections = [10, 20, 50, 30, 40, 100].map(height => ({ height }))
  assert.deepEqual(cardRuns(sections, new Set([0, 3]), false), [
    { kind: 'content', index: 0 },
    { kind: 'gap', index: 1, until: 3, height: 70 },
    { kind: 'content', index: 3 },
    { kind: 'gap', index: 4, until: 6, height: 140 },
  ])
  assert.deepEqual(cardRuns(sections, new Set(), true), sections.map((_, index) => ({ kind: 'content', index })))
  const huge = Array.from({ length: 60 }, () => ({ height: 50000 }))
  const gaps = cardRuns(huge, new Set(), false)
  assert.equal(gaps.length, 3)
  assert.equal(gaps.reduce((sum, gap) => sum + gap.height, 0), 3000000)
})

test('a zoomed card opens the range at a scroll jump without rendering intervening paragraphs', () => {
  const sections = [123, 30, 40, 60, 50, 90].map(height => ({ height }))
  for (const zoom of [0.35, 1, 1.65, 2.4]) {
    const bounds = { top: -60, height: 270 * zoom }
    const visible = (start, end) => ({ top: bounds.top + start * zoom, bottom: bounds.top + end * zoom })
    assert.deepEqual(intersectingSections(sections, 1, 6, 270, bounds, visible(202, 260)), [5])
    assert.deepEqual(intersectingSections(sections, 1, 6, 270, bounds, visible(65, 145)), [2, 3, 4])
    assert.deepEqual(intersectingSections(sections, 1, 6, 270, { top: 0, height: 0 }, visible(0, 8)), [])
  }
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
