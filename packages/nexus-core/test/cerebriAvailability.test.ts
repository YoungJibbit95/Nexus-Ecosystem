import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlanningDocument, type PlanningBlock, type PlanningEvent, type TaskRecord } from '../src/planning/domain'
import { collectAvailability, availabilityMessage, type AvailabilityInput } from '../src/planning/cerebri/availability'
import { prepareSuggestion } from '../src/planning/cerebri/adapter'
import { intent } from './fixtures/cerebriSynthetic'

const utc = (time: string) => `2026-10-01T${time}:00Z`
const range = (start: string, end: string) => ({ start: utc(start), end: utc(end) })
const morning = range('09:00', '12:00')
const task = (patch: Partial<TaskRecord> = {}): TaskRecord => ({
  id: intent.taskId, title: 'private-title', desc: 'private-notes', status: 'todo', priority: 'mid',
  created: utc('06:00'), updated: utc('07:00'), ...patch,
})
const event = (patch: Partial<PlanningEvent> = {}): PlanningEvent => ({
  id: 'private-event', title: 'private-event-title', timeZone: 'UTC', allDay: false, revision: 4,
  source: { kind: 'manual' }, ...range('09:00', '10:00'), ...patch,
})
const block = (patch: Partial<PlanningBlock> = {}): PlanningBlock => ({
  id: 'private-block', taskId: intent.taskId, timeZone: 'Europe/Berlin', revision: 6, provenance: 'manual',
  locked: false, state: 'active', acceptedIssues: [], ...range('11:00', '11:30'), ...patch,
})
function input(): AvailabilityInput {
  const planning = emptyPlanningDocument('private-workspace')
  planning.revision = 8
  planning.availability = {
    horizon: range('08:00', '17:00'), windows: [{ ...morning }], coverage: 'complete',
    timeZone: 'UTC', sourceIds: ['private-source'], updatedAt: utc('07:30'),
  }
  return {
    planning, tasks: [task()], taskId: intent.taskId, durationMinutes: 30, window: { ...morning },
    timeZone: 'UTC', now: utc('08:00'), read: true, plan: true, workspaceGeneration: 2, permissionRevision: 7,
  }
}
function ready(source: AvailabilityInput) {
  const result = collectAvailability(source)
  assert.equal(result.status, 'ready')
  return result.snapshot
}

test('one complete working window must contain the entire request, without merging or clipping it', () => {
  const split = [range('09:00', '10:00'), range('11:00', '12:00')]
  for (const [window, windows, accepted] of [
    [range('08:00', '17:00'), [morning], false],
    [morning, [morning], true],
    [morning, split, false],
    [split[0], split, true],
    [range('09:45', '11:15'), split, false],
    [range('09:15', '09:45'), split, true],
  ] as const) {
    const source = input()
    source.window = window
    source.planning.availability!.windows = [...windows]
    if (accepted) assert.deepEqual(ready(source).window, window)
    else assert.deepEqual(collectAvailability(source), { status: 'clarification', code: 'outside_working_window' })
  }
})

test('today advances on the original grid only inside one prevalidated window', () => {
  const source = input()
  source.now = utc('09:21')
  source.remainingToday = true
  source.planning.events = [event(range('09:00','09:30'))]
  assert.deepEqual(ready(source).window, { start:'2026-10-01T09:30:00.000Z', end:utc('12:00') })
  assert.deepEqual(ready(source).busy, [])
  assert.deepEqual(source.window, morning)
  source.now = utc('09:00')
  assert.equal(ready(source).window.start, '2026-10-01T09:15:00.000Z')
  source.now = utc('11:58')
  assert.deepEqual(collectAvailability(source), {status:'clarification',code:'past_window'})
  source.now = utc('10:01')
  source.planning.availability!.windows = [range('09:00','09:30'),range('10:00','12:00')]
  assert.deepEqual(collectAvailability(source), {status:'clarification',code:'outside_working_window'})
})

test('only overlapping events and active blocks become busy, including overnight and fractional boundaries', () => {
  const source = input()
  source.planning.events = [
    event({ start: '2026-09-30T23:00:00Z' }),
    event({ id: 'ends-at-start', ...range('08:00', '09:00') }),
    event({ id: 'starts-at-end', ...range('12:00', '13:00') }),
    event({ id: 'one-ns', start: utc('08:00'), end: '2026-10-01T09:00:00.000000001Z' }),
  ]
  source.planning.blocks = [block(), block({ id: 'inactive', state: 'inactive' })]
  const snapshot = ready(source)
  assert.deepEqual(snapshot.busy.map(item => [item.range, item.timezone, item.revision]), [
    [{ start: '2026-09-30T23:00:00Z', end: utc('10:00') }, 'UTC', 4],
    [{ start: utc('08:00'), end: '2026-10-01T09:00:00.000000001Z' }, 'UTC', 4],
    [range('11:00', '11:30'), 'Europe/Berlin', 6],
  ])
  assert.equal(new Set(snapshot.busy.map(item => item.id)).size, 3)
})

test('N1 receives an immutable, minimal projection, an explicit duration and a latest end', () => {
  const source = input()
  source.tasks = [task({ status: 'doing', deadline: utc('11:00'), durationMinutes: 45 })]
  source.planning.events = [event()]
  source.planning.blocks = [block()]
  source.planning.durations[intent.taskId] = 60
  const before = structuredClone(source)
  const snapshot = ready(source)
  assert.deepEqual(source, before)
  assert.deepEqual(snapshot, ready(source))
  assert.equal(snapshot.task.id, intent.taskId)
  assert.equal(snapshot.task.revision, Date.parse(utc('07:00')))
  assert.equal(snapshot.contextRevision, 8)
  assert.equal(snapshot.workspaceGeneration, 2)
  assert.equal(snapshot.permissionRevision, 7)
  assert.equal(snapshot.coverage, 'Complete')
  assert.equal(JSON.stringify(snapshot).includes('private-'), false)
  const prepared = prepareSuggestion(intent, snapshot)
  assert.equal(prepared.status, 'ready')
  const request = prepared.value.envelope.request as any
  assert.equal(JSON.stringify(request).includes(intent.taskId), false)
  assert.equal(request.operation, 'FIND_SLOT')
  assert.deepEqual(request.planning_capability, { read: true, plan: true, mutations: [] })
  assert.equal(request.scope.max_mutations, 0)
  assert.equal(request.duration.value.knowledge.data, 1800)
  assert.deepEqual(request.context.temporal.horizon, morning)
  assert.deepEqual(request.constraints, [{ object_id: prepared.value.targetId, rule: { kind: 'LATEST_END', value: utc('11:00') }, evidence: [] }])
  source.window.start = utc('09:30')
  source.planning.events[0].end = utc('11:00')
  assert.deepEqual(snapshot.window, morning)
  assert.equal(snapshot.busy[0].range.end, utc('10:00'))
})

test('permission is required before collection and an empty calendar never certifies coverage', () => {
  for (const denied of [{ read: false }, { plan: false }]) {
    const source = { ...input(), ...denied, get planning(): never { throw new Error('must not read') } }
    assert.deepEqual(collectAvailability(source), { status: 'unavailable', code: 'permission_denied' })
  }
  for (const patch of [
    { coverage: 'unknown' as const }, { sourceIds: [] }, { sourceIds: [' '] }, { updatedAt: 'bad' },
    { updatedAt: utc('10:00') }, { horizon: range('09:15', '12:00') }, { horizon: range('09:00', '11:59') },
  ]) {
    const source = input()
    Object.assign(source.planning.availability!, patch)
    assert.equal(collectAvailability(source).status, 'unavailable')
  }
  const source = input()
  source.planning.availability = null
  assert.equal(collectAvailability(source).status, 'unavailable')
  assert.deepEqual(ready(input()).busy, [])
})

test('do not infer duration, resolve wall clocks, round dates or silently drop a past prefix', () => {
  const source = input()
  source.planning.durations[intent.taskId] = 60
  for (const durationMinutes of [0, -1, 0.5, 10081, NaN]) {
    assert.deepEqual(collectAvailability({ ...source, durationMinutes }), { status: 'clarification', code: 'missing_duration' })
  }
  for (const timeZone of ['Bad/Zone', '+02:00', 'Europe/Berlin']) {
    assert.deepEqual(collectAvailability({ ...source, timeZone }), { status: 'clarification', code: 'unresolved_timezone' })
  }
  for (const start of ['2026-02-30T09:00:00Z', '2026-10-01T09:00:00', utc('12:00'), '2026-10-01T09:00:00.000000001Z']) {
    assert.equal(collectAvailability({ ...source, window: { ...morning, start } }).status, 'clarification')
  }
  assert.deepEqual(collectAvailability({ ...source, now: '2026-10-01T09:00:00.000000001Z' }), { status: 'clarification', code: 'past_window' })
  assert.deepEqual(ready({ ...source, now: morning.start }).window, morning)
  for (const deadline of ['2026-10-01', '2026-10-01T09:00', '2026-02-30T09:00:00Z']) {
    assert.deepEqual(collectAvailability({ ...source, tasks: [task({ deadline, deadlineTimeZone: 'UTC' })] }),
      { status: 'clarification', code: deadline === '2026-10-01' ? 'date_only_deadline' : 'unresolved_deadline' })
  }
})

test('missing, closed, blocked and unresolved tasks cannot produce a ready snapshot', () => {
  const dependent = task({ dependsOnTaskIds: ['other'] })
  for (const tasks of [[], [task({ status: 'done' })], [task({ blocked: true })], [dependent], [dependent, task({ id: 'other' })]]) {
    assert.deepEqual(collectAvailability({ ...input(), tasks }), { status: 'clarification', code: 'workflow_not_ready' })
  }
  assert.equal(ready({ ...input(), tasks: [dependent, task({ id: 'other', status: 'done' })] }).task.workflowReady, true)
})

test('Main task IDs and resolved ISO offsets preserve the exact instant, including submillisecond deadlines', () => {
  const source = input()
  source.taskId = 'l79v4b3b0orm5ojuzcu'
  source.tasks = [task({ id: source.taskId, updated: '2026-10-01T07:00:00.001Z', deadline: '2026-10-01T13:00:00.123456789+02:00' })]
  source.planning.events = [event({ start: '2026-10-01T04:30-05:00', end: '2026-10-01T05:30:00.000000001-05:00' })]
  source.planning.blocks = [block({ start: '2026-10-01T13:00:00+02:00', end: '2026-10-01T13:30:00+02:00' })]
  source.planning.availability!.updatedAt = '2026-10-01T08:30:00+01:00'
  source.planning.availability!.horizon = { start: '2026-10-01T10:00+02:00', end: '2026-10-01T19:00+02:00' }
  source.planning.availability!.windows = [{ start: '2026-10-01T11:00:00+02:00', end: '2026-10-01T14:00:00+02:00' }]
  source.window = source.planning.availability!.windows[0]
  const snapshot = ready(source)
  assert.deepEqual(snapshot.window, morning)
  assert.equal(snapshot.task.revision, Date.parse(utc('07:00')) + 1)
  assert.deepEqual(snapshot.task.deadline, { state: 'KNOWN', data: '2026-10-01T11:00:00.123456789Z' })
  assert.deepEqual(snapshot.busy.map(item => item.range), [
    { start: utc('09:30'), end: '2026-10-01T10:30:00.000000001Z' }, range('11:00', '11:30'),
  ])
  assert.equal(prepareSuggestion({ ...intent, taskId: source.taskId }, snapshot).status, 'ready')
  for (const deadline of ['', '2026-02-30T12:00:00+02:00', '2026-10-01T09:00:00+24:00', '2026-10-01T11:00:00.1234567890Z']) {
    source.tasks = [task({ id: source.taskId, deadline })]
    assert.deepEqual(collectAvailability(source), { status: 'clarification', code: 'unresolved_deadline' })
  }
})

test('malformed snapshots and excess busy facts fail closed, never omitting a blocker', () => {
  for (const patch of [
    { now: 'not-an-instant' }, { permissionRevision: -1 }, { workspaceGeneration: Number.MAX_SAFE_INTEGER + 1 },
    { tasks: [task(), task()] }, { tasks: [task({ updated: 'unresolved' })] },
  ]) assert.equal(collectAvailability({ ...input(), ...patch }).status, 'unavailable')
  for (const patch of [
    { revision: NaN }, { events: [event({ timeZone: 'Unknown/Zone' })] }, { events: [event({ revision: -1 })] },
    { blocks: [block({ start: '2026-10-01T11:00' })] }, { blocks: [block({ end: utc('10:00') })] },
  ]) {
    const source = input()
    Object.assign(source.planning, patch)
    assert.equal(collectAvailability(source).status, 'unavailable')
  }
  const source = input()
  source.planning.events = Array.from({ length: 255 }, (_, index) => event({ id: String(index) }))
  assert.equal(ready(source).busy.length, 255)
  source.planning.blocks = [block()]
  assert.deepEqual(collectAvailability(source), { status: 'unavailable', code: 'too_many_commitments' })
})

test('partial ICS archives and recurrence outside the base occurrence cannot certify free time', () => {
  const source = input()
  const imported = event({ source: { kind: 'ics', archiveId: 'private-archive', recurrenceStatus: 'none' } })
  const row = { title: 'private-title', raw: 'private-data', imported: true, recurring: false, warnings: [] }
  const archive = {
    id: 'private-archive', format: 'nexus-ics-archive', version: 1, importedAt: utc('06:00'),
    fileName: 'private-file', raw: 'private-data', timeZone: 'UTC', warnings: [], rows: [row], eventIds: [imported.id],
  }
  source.planning.events = [imported]
  source.planning.icsImports = [archive]
  assert.equal(JSON.stringify(ready(source)).includes('private-'), false)
  for (const patch of [{ rows: [row, { ...row, imported: false }] }, { eventIds: ['missing'] }, { warnings: ['omitted component'] }]) {
    source.planning.icsImports = [{ ...archive, ...patch }]
    assert.deepEqual(collectAvailability(source), { status: 'unavailable', code: 'incomplete_import' })
  }
  source.planning.icsImports = [archive]
  source.planning.events = [{ ...imported, ...range('02:00', '03:00') }]
  for (const patch of [{ rule: 'FREQ=DAILY' }, { recurrenceStatus: 'unsupported-base-only' }]) {
    source.planning.events[0].source = { ...imported.source, ...patch }
    assert.deepEqual(collectAvailability(source), { status: 'clarification', code: 'unsupported_recurrence' })
  }
  assert.equal(availabilityMessage('incomplete_import').includes('Kalenderimport'), true)
  assert.equal(availabilityMessage('private-text'), availabilityMessage('__proto__'))
  assert.equal(availabilityMessage('private-text').includes('private-text'), false)
})
