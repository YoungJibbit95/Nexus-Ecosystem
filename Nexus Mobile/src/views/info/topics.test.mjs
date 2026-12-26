import test from 'node:test'
import { markdownSamples, templateNotes } from './samples.ts'
import { NEXUS_TEMPLATE_PACKS } from '../../../../Nexus Main/src/app/nexusTemplatePacks.ts'
import assert from 'node:assert/strict'
import { topics, matchesHelp } from './topics.ts'
import { chapters, initialProgress, readProgress, toggleExercise, visit } from './guide.ts'
import { buildCodeArchive, codeDownloadName } from '../codeArchive.ts'

test('Help topics are unique and support mixed-case, unordered search across fields', () => {
  assert.equal(new Set(topics.map(topic => topic.id)).size, topics.length)
  for (const topic of topics) {
    assert.ok(topic.title && topic.hint && topic.steps.length)
    assert.equal(matchesHelp('', topic.steps), true)
  }
  assert.equal(matchesHelp('  task  FALLIG ', ['Fällig', 'Task']), true)
  assert.equal(matchesHelp('Plan 2026', ['Plan für morgen']), false)
  const calendar = topics.find(topic => topic.id === 'calendar')
  assert.ok(matchesHelp('ics  Monat', [calendar.hint, ...calendar.steps]))
})

test('a tour can skip chapters, resume and mark exercises without workspace data', () => {
  assert.equal(new Set(chapters.map(item => item.id)).size, chapters.length)
  let state = visit(initialProgress(), 'notes')
  state = toggleExercise(state, 'notes')
  state = visit(visit(state, 'tasks'), 'notes')
  assert.deepEqual(state.seen, ['welcome', 'notes', 'tasks'])
  assert.deepEqual(readProgress(JSON.stringify(state)), state)
  assert.deepEqual(toggleExercise(state, 'notes').tried, [])
  assert.deepEqual(readProgress('not json'), initialProgress())
  assert.deepEqual(readProgress('{"current":"old","tried":["old","notes","notes"]}'), {
    ...initialProgress(), tried: ['notes'],
  })
})

test('help finds the new mobile entry points by their action and destination', () => {
  for (const [id, text] of [['start', 'Spotlight Lupe'], ['dots', 'Dotmail Auftrag'], ['apple', 'Kalender Apple'],
    ['calendar', 'Woche Stunde'], ['notes', 'Magic Kanban'], ['files', 'Ordner Sammlungen'],
    ['files', 'runtime.json exportieren'], ['notes', 'Rückverweise'], ['settings', 'Design Einstellungen']]) {
    const item = topics.find(topic => topic.id === id)
    assert.ok(matchesHelp(text, [item.title, item.hint, ...item.steps]), id)
  }
})

test('Archive export preserves folder structure and code content while sanitizing download names', () => {
  const files = [{ id: 'one', name: '../CON.js', folderId: 'root', content: 'console.log("Ö")' }]
  const folders = [{ id: 'root', name: 'Root' }]
  const data = JSON.parse(buildCodeArchive(files, folders))
  assert.equal(data.format, 'nexus-code-archive')
  assert.deepEqual(data.codes, files)
  assert.deepEqual(data.folders, folders)
  assert.equal(codeDownloadName(files[0].name), '_CON.js')
  assert.equal(codeDownloadName('..'), 'untitled.txt')
})

test('phone examples use real line breaks and map to the shared template catalog', () => {
  const keys = new Set(NEXUS_TEMPLATE_PACKS.map(pack => pack.id))
  assert.equal(markdownSamples.length, 10)
  assert.ok(markdownSamples[0].syntax.split('\n').length >= 3)
  for (const [id, sample] of Object.entries(templateNotes)) {
    assert.ok(keys.has(id), id)
    assert.ok(sample.code.startsWith('# ' + sample.title + '\n\n'))
  }
})
