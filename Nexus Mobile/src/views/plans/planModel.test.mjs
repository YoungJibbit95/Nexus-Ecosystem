import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Use the same tracked core sources as Vite without compiling files into the checkout.
const core = new URL('../../../../packages/nexus-core/src/', import.meta.url)
const hooks = registerHooks({ resolve(name, context, next) {
  if (name.startsWith('@nexus/core/')) return next(new URL(name.slice('@nexus/core/'.length) + '.ts', core).href, context)
  if (name.startsWith('.') && !/\.\w+$/.test(name)) return next(name + '.ts', context)
  return next(name, context)
} })
const { planRequest } = await import('../dots/dotHandoff.ts')
const { readPlan } = await import('./planSchema.ts')
const { planIdentity, projectPlan } = await import('./planModel.ts')
const { emptyPlanningDocument } = await import('@nexus/core/planning/domain')
const { preparePlanningSnapshot } = await import('@nexus/core/planning/formats')
const { NOTES_MAGIC_DEFINITIONS } = await import('@nexus/core/notes/magicRegistry')
hooks.deregister()

const available = ['notes', 'tasks', 'calendar', 'reminders', 'canvas']
const draft = {
  format: 'nexus-assistant-draft', version: 1, bundleId: '835c36d2-b4b2-4cfd-8e02-b95f68e92733',
  title: 'Montagsplanung', timeZone: 'Europe/Berlin',
  notes: [{ key: 'start', title: 'Protokoll', markdown: 'Offene Fragen', magic: [{template: 'nexus-checklist', values: { rows: 'Abstimmen | false' }}] }],
  tasks: [{ key: 'prepare', title: 'Vorbereitung', deadline: '2032-03-29', durationMinutes: 30, noteKey: 'start', subtasks: ['Einladen'] }],
  reminders: [{ key: 'call', title: 'Anrufen', datetime: '2032-03-29T10:00:00+02:00', noteKey: 'start', taskKey: 'prepare', repeat: 'weekly' }],
  events: [{ key: 'meet', title: 'Besprechung', start: '2032-03-29T09:00:00+02:00', end: '2032-03-29T10:00:00+02:00' }],
  blocks: [{ key: 'write', taskKey: 'prepare', start: '2032-03-29T09:30:00+02:00', end: '2032-03-29T10:00:00+02:00' }],
  canvases: [{ key: 'overview', title: 'Themen', nodes: [{ key: 'item', type: 'task', title: 'Vorbereitung', ref: 'prepare' }, { key: 'goal', type: 'goal', title: 'Freigabe', progress: 31 }], connections: [{ from: 'item', to: 'goal' }] }],
}
const state = {
  activeWorkspaceId: 'one', workspaces: [{ id: 'one', name: 'Team', noteIds: [], taskIds: [], reminderIds: [], canvasIds: [] }],
  notes: [], tasks: [], reminders: [], canvases: [],
}
const now = '2030-03-29T08:30:00Z'
const planning = emptyPlanningDocument('generation')
const parse = change => readPlan(JSON.stringify({ ...draft, ...change }), available)

test('creates a consistent workspace without editing the input snapshot', async () => {
  const identity = await planIdentity(draft, 'one')
  const result = projectPlan(parse(), state, planning, identity, now)
  const { tasks: [task], reminders: [reminder], notes: [note], canvases: [board] } = result.state
  assert.equal(result.preview.count, 6)
  assert.equal(task.deadlineTimeZone, 'Europe/Berlin')
  assert.equal(result.planning.blocks[0].taskId, task.id)
  assert.equal(result.planning.durations[task.id], 30)
  assert.equal(reminder.linkedTaskId, task.id)
  assert.equal(reminder.linkedNoteId, note.id)
  assert.equal(board.nodes[0].linkedTaskId, task.id)
  assert.equal(board.connections[0].toId, board.nodes[1].id)
  assert.ok(note.content.includes('task:' + task.id))
  assert.ok(note.content.includes('reminder:' + reminder.id))
  assert.match(note.content, /nexus-checklist/)
  assert.deepEqual(result.state.workspaces[0].taskIds, [task.id])
  assert.equal(state.workspaces[0].taskIds.length, 0)
  assert.equal(planning.events.length, 0)
  const snapshot = { tasks: result.state.tasks, planning: result.planning }
  assert.deepEqual(preparePlanningSnapshot(snapshot), snapshot)
  assert.throws(() => projectPlan(draft, result.state, result.planning, identity, now), /bereits/)
  assert.throws(() => projectPlan(draft, result.state, planning, identity, now), /bereits/)
})

test('preview accounts for overlaps, incomplete coverage, elapsed reminders and a changed destination', () => {
  const start = projectPlan(draft, state, planning, 'draft', now)
  assert.deepEqual(start.planning.blocks[0].acceptedIssues.map(item => item.code), ['overlap', 'unknown-coverage'])
  assert.match(start.preview.warnings.join(' '), /Zeitüberschneidung/)
  const later = projectPlan(draft, state, planning, 'draft', '2035-03-29T08:30:00Z')
  assert.notEqual(start.preview.binding, later.preview.binding)
  assert.notEqual(start.preview.binding, projectPlan(draft, state, { ...planning, revision: 1 }, 'draft', now).preview.binding)
  assert.notEqual(start.preview.binding, projectPlan(draft, { ...state, activeWorkspaceId: null }, planning, 'draft', now).preview.binding)
})

test('invalid input, out-of-scope targets and untrusted links cannot produce a plan', () => {
  assert.throws(() => readPlan(JSON.stringify(draft), ['notes']), /freigeschaltet/)
  assert.throws(() => readPlan('bad', available), /JSON/)
  for (const change of [
    { execute: 'no' }, { bundleId: '123' }, { timeZone: 'Unknown' },
    { tasks: [{ ...draft.tasks[0], noteKey: 'unknown' }] },
    { tasks: [{ ...draft.tasks[0], dependsOn: ['prepare'] }] },
    { tasks: [{ ...draft.tasks[0], status: 'done' }] },
    { tasks: [{ ...draft.tasks[0], key: 'start' }] },
    { canvases: [{ ...draft.canvases[0], connections: [{ from: 'item', to: 'start' }] }] },
    { events: [{ ...draft.events[0], end: draft.events[0].start }] },
    { events: [{ ...draft.events[0], allDay: true }] },
    { reminders: [{ ...draft.reminders[0], datetime: '2032-03-28T02:30:00+01:00' }] },
    { notes: [{ ...draft.notes[0], markdown: '```nexus-task\nExisting | task:abc\n```' }] },
    { notes: [{ ...draft.notes[0], magic: [{ template:'nexus-card', values:{ url:'javascript:bad', title:'x', desc:'x' } }] }] },
  ]) assert.throws(() => parse(change))
})
test('all supported Magic templates are accepted with their registry fields', () => {
  for (const definition of NOTES_MAGIC_DEFINITIONS) {
    const values = Object.fromEntries(definition.fields.map(field => [field.key, field.placeholder]))
    parse({ notes: [{ ...draft.notes[0], magic: [{ template: definition.id, values }] }] })
  }
})
test('all-day events use exclusive local midnight boundaries even over a DST transition', () => {
  const event = { ...draft.events[0], start: '2032-03-28T00:00:00+01:00', end: '2032-03-29T00:00:00+02:00', allDay: true }
  assert.deepEqual(parse({ events: [event] }).events, [event])
})

test('the mobile Dot template validates with all or only some views and never references a missing collection', () => {
  for (const views of [available, ['notes'], ['tasks'], ['calendar'], ['canvas', 'reminders']]) {
    const text = planRequest(views, draft.bundleId, draft.timeZone).split('\n').at(-1)
    const result = readPlan(text, views)
    assert.equal(result.bundleId, draft.bundleId)
    assert.equal(result.timeZone, draft.timeZone)
    assert.equal(Boolean(result.blocks), views.includes('tasks') && views.includes('calendar'))
    assert.equal(Boolean(result.tasks?.[0].noteKey), views.includes('notes') && views.includes('tasks'))
  }
})
