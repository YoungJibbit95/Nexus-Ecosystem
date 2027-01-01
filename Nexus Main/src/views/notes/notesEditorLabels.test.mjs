import assert from 'node:assert/strict'
import test from 'node:test'
import { notesMatchLabel, notesShortcuts, wordCountLabel } from './notesEditorLabels.ts'

test('editor and note info share singular and plural labels', () => {
  assert.deepEqual([0, 1, 2, 20000].map(wordCountLabel), ['0 Wörter', '1 Wort', '2 Wörter', '20000 Wörter'])
})

test('save and note switcher show platform-specific shortcuts and expose valid key names', () => {
  const apple = notesShortcuts('MacIntel')
  assert.equal(apple.save, 'Speichern (⌘S)')
  assert.equal(apple.saveKeys, 'Meta+S')
  assert.equal(apple.searchKeys, 'Meta+F')
  assert.equal(apple.redo, '⇧⌘Z')
  assert.equal(apple.shortcut('P'), '⌘P')
  const win = notesShortcuts('Win32')
  assert.equal(win.save, 'Speichern (Strg+S)')
  assert.equal(win.saveKeys, 'Control+S')
  assert.equal(win.searchKeys, 'Control+F')
  assert.equal(win.redo, 'Strg+Y')
  assert.equal(win.shortcut('P'), 'Strg+P')
})

test('note switcher shows localized match reasons even for new kinds', () => {
  assert.deepEqual(['recent', 'exact-title', 'title-prefix', 'title', 'tag', 'wikilink', 'content', 'other']
    .map(notesMatchLabel), ['Zuletzt bearbeitet', 'Genauer Titel', 'Titelanfang', 'Titel',
      'Schlagwort', 'Verweis', 'Inhalt', 'Treffer'])
})
