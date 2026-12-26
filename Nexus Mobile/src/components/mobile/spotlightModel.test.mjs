import assert from 'node:assert/strict'
import test from 'node:test'
import { spotlightInput, searchText, prioritized } from './spotlightModel.ts'

test('Spotlight supports Main and German prefixes without modifying the requested title', () => {
  for (const [prefix, kind] of Object.entries({ note:'note', task:'task', aufgabe:'task', rem:'reminder', termin:'event', goto:'view', cmd:'terminal', canvas:'canvas' })) {
    assert.deepEqual(spotlightInput(prefix + ': Große Straße'), { kind, title:'Große Straße' })
  }
  assert.equal(spotlightInput('> help').kind, 'terminal')
  assert.equal(spotlightInput('constructor: Test').kind, 'search')
  assert.equal(spotlightInput('site: intern').kind, 'search')
  assert.equal(searchText('Öffne Straße'),'offne strasse')
})

test('pins then recent actions lead without reordering content or touching data', () => {
  const hits = [{ title: 'note' }, { id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(prioritized(hits, ['b'], ['c','b']), [hits[2], hits[3], hits[0], hits[1]])
  assert.equal(hits[0].title, 'note')
})
