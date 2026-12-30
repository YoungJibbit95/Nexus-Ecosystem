import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NotesListRows } from './NotesListRows.tsx'

test('note row exposes visible pin and delete buttons outside the selection target', () => {
  const note = { id: 'one', title: 'Probe', content: '<!-- nexus-guide-version:2 -->Inhalt', tags: [], updated: '2026-12-30T12:00:00Z' }
  const html = renderToStaticMarkup(createElement(NotesListRows, {
    notes: [note], activeId: note.id, onSelect: assert.fail, updateNote: assert.fail, delNote: assert.fail,
    rgb: '1,2,3', accent: '#abc',
  }))
  assert.match(html, /role="group"/)
  assert.match(html, /title="Probe"/)
  assert.match(html, /class="nx-note-entry-title">Probe</)
  assert.match(html, /<time /)
  assert.match(html, /Inhalt/)
  assert.doesNotMatch(html, /nexus-guide-version/)
  assert.match(html, /role="button"[^>]+aria-label="Probe"/)
  assert.match(html, /<button [^>]+aria-label="Notiz anheften: Probe"/)
  assert.match(html, /<button [^>]+aria-label="Notiz löschen: Probe"/)
  assert.doesNotMatch(html, /opacity:0(?:;|")|group-hover:opacity|visibility:hidden/)
})
