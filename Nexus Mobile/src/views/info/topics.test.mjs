import test from 'node:test'
import assert from 'node:assert/strict'
import { topics, matchesHelp } from './topics.ts'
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
