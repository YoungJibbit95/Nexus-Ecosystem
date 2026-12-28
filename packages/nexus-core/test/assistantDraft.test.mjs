import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAssistantDraft, renderAssistantNote } from '../src/assistant-planning/draft.ts'
import { NOTES_MAGIC_DEFINITIONS } from '../src/notes/magicRegistry.ts'

const draft = {
  format: 'nexus-assistant-draft', version: 1, bundleId: '01234567-89ab-4cde-8f01-23456789abcd',
  title: 'Release', timeZone: 'Europe/Berlin',
  notes: [{ key: 'briefing', title: 'Briefing', markdown: '    keep the indentation' }],
}
const parse = extra => parseAssistantDraft(JSON.stringify({ ...draft, ...extra }))

test('all Notes Magic registry templates validate and render with their native fields', () => {
  for (const template of NOTES_MAGIC_DEFINITIONS) {
    const note = { ...draft.notes[0], magic: [{
      template: template.id,
      values: Object.fromEntries(template.fields.map(field => [field.key, field.placeholder])),
    }] }
    const [parsed] = parse({ notes: [note] }).notes
    const markdown = renderAssistantNote(parsed)
    assert.ok(markdown.startsWith(note.markdown))
    assert.ok(markdown.length > note.markdown.length)
    assert.doesNotMatch(markdown, /\{\{\w+\}\}/)
  }
})

test('draft rejects unknown fields, wrong links, cycles and invalid intervals', () => {
  assert.throws(() => parse({ workspaceId: 'some-workspace' }), /additionalProperties/)
  assert.throws(() => parse({ notes: [{ ...draft.notes[0], magic: [{ template: 'nexus-list', values: { rows: 'x', extra: 'y' } }] }] }), /oneOf/)
  assert.throws(() => parse({ tasks: [{ key: 'briefing', title: 'Task' }] }), /eindeutigen/)
  assert.throws(() => parse({ tasks: [{ key: 'a', title: 'A', dependsOn: ['b'] }, { key: 'b', title: 'B', dependsOn: ['a'] }] }), /Kreis/)
  assert.throws(() => parse({ reminders: [{ key: 'r', title: 'Follow-up', datetime: '2031-02-08T10:00:00+01:00', taskKey: 'missing' }] }), /Aufgabe fehlt/)
  assert.throws(() => parse({ canvases: [{ key: 'a', title: 'A', nodes: [{ key: 'n', title: 'B', type: 'task', ref: 'briefing' }] }] }), /Knotenreferenz/)
  assert.throws(() => parse({ events: [{ key: 'e', title: 'Termin', start: '2031-02-08T10:00:00+01:00', end: '2031-02-08T09:00:00+01:00' }] }), /Ende/)
})

test('Berlin spring DST gap, exclusive all-day boundaries and civil deadlines are validated', () => {
  const event = { key: 'e', title: 'Sonntag', start: '2027-03-28T00:00:00+01:00', end: '2027-03-29T00:00:00+02:00', allDay: true }
  assert.deepEqual(parse({ events: [event] }).events, [event])
  assert.throws(() => parse({ events: [{ ...event, start: '2027-03-28T02:30:00+01:00' }] }), /Zeitoffset/)
  assert.throws(() => parse({ events: [{ ...event, end: '2027-03-29T01:00:00+02:00' }] }), /Tagesgrenzen/)
  assert.throws(() => parse({ tasks: [{ key: 't', title: 'Deadline', deadline: '2027-02-29' }] }), /oneOf/)
})
