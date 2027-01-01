import assert from 'node:assert/strict'
import test from 'node:test'
import { changeColumn, insertText, noteHistory, reminderInstant, toggleChecklist } from './noteEditing.ts'
import { asRange, documentBlocks, toggleMarkdownTask } from './documentBlocks.ts'
import { matchingNotes, noteTitleKey, previewLine } from './noteLibrary.ts'
import { moveDocumentBlock, readMagicFence, replaceSource } from '../../../../Nexus Main/src/views/notes/notesDocumentSource.ts'

test('typing groups undo to the pre-edit value and branch after redo', () => {
  const history = noteHistory('A')
  history.change('AB', true, 0)
  history.change('ABC', true, 80)
  assert.equal(history.undo(), 'A')
  assert.equal(history.redo(), 'ABC')
  history.change('**ABC**')
  assert.equal(history.undo(), 'ABC')
  history.change('ABCD')
  assert.equal(history.canRedo, false)
  assert.equal(history.undo(), 'ABC')
})

test('insertion restores UTF-16 selections, keeps edges and separates document blocks', () => {
  assert.deepEqual(insertText('😀Lorem!', { start: 2, end: 7 }, '**', '**'), { text: '😀**Lorem**!', start: 4, end: 9 })
  assert.equal(insertText('AB', { start: 1, end: 1 }, '\n# Text\n', '', '', true, true).text, 'A\n\n# Text\n\nB')
  assert.equal(insertText('Hello', { start: 0, end: 5 }, '📌', '', '', false, true).text, '📌')
})

test('checkbox updates only the selected entry, retaining extra columns and blank lines', () => {
  const body = 'Alpha | false\n\nBeta | false|id:4'
  assert.equal(toggleChecklist(body, 2, false), 'Alpha | false\n\nBeta | true|id:4')
  assert.equal(changeColumn('Title | todo | mid | | task:abc', 0, 'A|B'), 'A｜B| todo | mid | | task:abc')
  assert.equal(toggleMarkdownTask('One\n- [x] More', 4), 'One\n- [ ] More')
  assert.equal(toggleMarkdownTask('4. [ ] More', 0), '4. [x] More')
  assert.equal(toggleMarkdownTask('Read [ ] only', 0), 'Read [ ] only')
})

test('editor ranges preserve adjacent content and identify the correct duplicate Magic block', () => {
  const block = '~~~nexus-checklist\nAlpha | false\n~~~'
  const source = '😀\n\n' + block + '\n\n' + block
  const range = { start: source.lastIndexOf(block), end: source.length }
  const fence = readMagicFence(source, range)
  const next = replaceSource(source, range, fence.withBody(toggleChecklist(fence.body, 0, false)))
  assert.equal(next, '😀\n\n' + block + '\n\n' + block.replace('false', 'true'))
  assert.equal(moveDocumentBlock('A\n\nB\n\nC', { start: 3, end: 4 }, { start: 0, end: 1 }), 'B\n\nA\n\nC')
})

test('document decorations retain source offsets and leave code spans untouched', () => {
  const element = (tagName, start, end, value) => ({ type: 'element', tagName, properties: {},
    children: [{ type: 'text', value }], position: { start: { offset: start }, end: { offset: end } } })
  const paragraph = element('p', 0, 14, '[[Plan|Jetzt]]')
  const literal = element('pre', 16, 24, '[[Plan]]')
  const root = { type: 'root', children: [paragraph, literal] }
  documentBlocks()(root)
  assert.deepEqual(asRange(paragraph.properties['data-after']), { start: 16, end: 24 })
  assert.deepEqual(asRange(literal.properties['data-before']), { start: 0, end: 14 })
  assert.equal(paragraph.children[0].children[0].properties['data-wiki-title'], 'Plan')
  assert.equal(paragraph.children[0].children[0].children[0].value, 'Jetzt')
  assert.equal(literal.children[0].children[0].value, '[[Plan]]')
})

test('relative reminders resolve once and malformed values cannot silently schedule', () => {
  assert.equal(reminderInstant('+1h', 0), '1970-01-01T01:00:00.000Z')
  assert.equal(reminderInstant('2026-12-26T14:00:00+01:00'), '2026-12-26T13:00:00.000Z')
  assert.equal(reminderInstant('gestern'), null)
})

test('library only ranks actual matches in titles, tags or text, including edited drafts', () => {
  const pinned = { title: 'Reise', tags: ['Planung'], content: 'Flug', pinned: true }
  const other = { title: 'Café', tags: ['Verträge'], content: 'Termin\nvor Ort' }
  const notes = [pinned, other]
  for (const search of ['cafe', 'Vertrage', 'termin vor']) assert.deepEqual(matchingNotes(notes, search), [other])
  assert.deepEqual(matchingNotes(notes, 'Strand'), [])
  pinned.content = 'Strand'
  assert.deepEqual(matchingNotes(notes, 'Strand'), [pinned])
  assert.deepEqual(matchingNotes(notes, 'Flug'), [])
  assert.equal(noteTitleKey('  CAFÉ '), noteTitleKey('cafe'))
})

test('library previews hide repeated titles, formatting and checklist markers', () => {
  assert.equal(previewLine({ title: 'Reise', content: '# Reise\n- [x] **Ticket**\n- [ ] Hotel' }), 'Ticket · Hotel')
  assert.equal(previewLine({ title: 'Reise', content: '# Reise' }), '')
  assert.equal(previewLine({ title: 'Reise', content: '~~~nexus-checklist\nTicket | true\nHotel | false\n~~~' }), 'Ticket · Hotel')
})

test('file cards keep literal identifiers and skip only the matching Markdown heading', () => {
  const preview = (title, content) => previewLine({ title, content })
  assert.equal(preview('Projekt_A', '# Projekt_A ##\n> **Pfad** user_name'), 'Pfad user_name')
  assert.equal(preview('C#', '## C# ##\r\n_Neuer_ Stand'), 'Neuer Stand')
  assert.equal(preview('Projekt_A', '# ProjektA\nanderer Titel'), 'ProjektA · anderer Titel')
  assert.equal(preview('Projekt', '## Projekt ###'), '')
  assert.equal(preview('_start', '# _start\n_start bleibt\nauch end_ bleibt'), '_start bleibt · auch end_ bleibt')
  assert.equal(preview('Projekt', 'Text #\n**neu** __in__ api__v2'), 'Text # · neu in api__v2')
})

test('Main and Mobile analysis workers only estimate reading time for nonempty notes', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'self')
  try {
    for (const app of ['Main', 'Mobile']) {
      const responses = []
      const worker = { postMessage: value => responses.push(value) }
      Object.defineProperty(globalThis, 'self', { configurable: true, value: worker })
      await import(`../../../../Nexus ${app}/src/workers/notesAnalysisWorker.ts`)
      for (const [id, content] of ['', ' # **  ', 'Hallo', 'Zwei Wörter'].entries()) {
        worker.onmessage({ data: { id, content } })
      }
      assert.deepEqual(responses.map(({ id, result }) => [id, result.words, result.readMins]), [
        [0, 0, 0], [1, 0, 0], [2, 1, 1], [3, 2, 1],
      ], app)
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'self', previous)
    else delete globalThis.self
  }
})
