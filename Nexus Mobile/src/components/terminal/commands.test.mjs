import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, parseCommand, readMacros, resolveView, writeTarget } from './commands.ts'

test('Calculator respects precedence, decimal commas, signed operands and mobile symbols', () => {
  assert.equal(calculate('4 × (3 + 2)'), 20)
  assert.equal(calculate('-2,5 + 2 * 4'), 5.5)
  assert.equal(calculate('25 % 7 ÷ 2'), 2)
  for (const invalid of ['1/0', 'x', '2(1)', '...', '2 3', '2**5', '()', '((7)', '3-']) assert.equal(calculate(invalid), null)
})

test('Aliases and title arguments resolve only to available areas', () => {
  assert.equal(parseCommand('/FiNd    Über  Nacht').command, 'search')
  assert.equal(parseCommand('new task   Reise planen').title, 'Reise planen')
  assert.equal(parseCommand('canvas template roadmap Mein Team').detail, 'Mein Team')
  assert.equal(resolveView('plan', ['calendar']), 'calendar')
  assert.equal(resolveView('dev', ['notes','calendar']), undefined)
})

test('Macro restoration rejects malformed, nested and oversized command sequences', () => {
  const clean = readMacros({
    morgen: ['today', 'list tasks'], loop: ['/macro run loop'], replay: ['redo'],
    tooLong: Array(61).fill('today'), wrong: [null], constructor: ['today'],
  })
  assert.deepEqual(clean, { morgen: ['today', 'list tasks'] })
})

test('Direct, slash-prefixed and replayed writes require the corresponding access check', () => {
  const targets = ['new Aufgabe Wochenplan', '/new note Test', 'new rem Später', 'CaNvAs create Plan', 'canvas template roadmap'].map(writeTarget)
  assert.deepEqual(targets, ['tasks','notes','reminders','canvas','canvas'])
  assert.equal(writeTarget('canvas list'), undefined)
  assert.equal(writeTarget('calc 10%2'), undefined)
})
