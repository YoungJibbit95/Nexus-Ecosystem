import test from 'node:test'
import assert from 'node:assert/strict'
import { conflictConsentScope } from '../src/planning/planningTime.ts'

test('changing a time, occurrence, task or planning revision invalidates the consent', () => {
  const original = {
    mode:'schedule', taskId:'one', blockId:'a', title:'Example', duration:'30',
    start:'2026-12-30T16:00', end:'', fold:'', endFold:'', zone:'Europe/Berlin',
    day:'2026-12-30', requestId:'r1', generation:'project-a', revision:1, taskVersion:'one',
  }
  const accepted = conflictConsentScope(original)
  assert.equal(accepted,conflictConsentScope({...original}))
  for (const change of [
    {start:'2026-12-30T14:15'}, {end:'2026-12-30T17:00'}, {duration:'60'}, {zone:'UTC'},
    {title:'Other'}, {blockId:'b'}, {mode:'event'}, {taskId:'two'}, {day:'2026-12-31'},
    {fold:'second'}, {endFold:'first'}, {generation:'project-b'}, {revision:2}, {requestId:'r2'}, {taskVersion:'two'},
  ]) assert.notEqual(accepted,conflictConsentScope({...original,...change}))
  assert.notEqual(conflictConsentScope({...original,taskId:'a|b',blockId:'c'}),
    conflictConsentScope({...original,taskId:'a',blockId:'b|c'}))
})
