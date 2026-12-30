import test from 'node:test'
import assert from 'node:assert/strict'
import { taskExcerpt, taskTag } from '../src/planning/taskExcerpt.ts'

test('task excerpts simplify Markdown, preserve issue numbers and keep asset URLs off the board', () => {
  const raw = '### **Release** #79\n- [x] [Plan](https://example.invalid/plan) lesen\n> `foo_1` testen\n![Bild](https://example.invalid/img)'
  assert.equal(taskExcerpt(raw), 'Release #79 Plan lesen foo_1 testen Bild')
  assert.equal(taskExcerpt('1. _Testen_\n2. [[Agenda]] prüfen'), 'Testen Agenda prüfen')
  assert.equal(taskExcerpt(''), '')
})

test('card excerpts handle long identifiers and tags without changing the source', () => {
  const hash = 'ed3a64aa'.repeat(5)
  const text = 'API ' + hash + ' bestätigen'
  assert.equal(taskExcerpt(text), 'API ed3a64aa… bestätigen')
  assert.ok(text.includes(hash))
  assert.equal(taskExcerpt('abc🟢def', 4), 'abc…')
  assert.ok(taskExcerpt('Langer Text '.repeat(4000)).length <= 176)
  assert.equal(taskTag(' ###iOS '), '#iOS')
  assert.equal(taskTag('plan'), '#plan')
})

test('technical descriptions preserve angle brackets as literal text', () => {
  assert.equal(taskExcerpt('Map<Key, Value> lesen und x < y prüfen'), 'Map<Key, Value> lesen und x < y prüfen')
  assert.equal(taskExcerpt('Nutze `<button>` und `</button>`'), 'Nutze <button> und </button>')
})
