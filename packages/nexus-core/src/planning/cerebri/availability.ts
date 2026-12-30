import { instantEpoch, type PlanningDocument, type PlanningInterval, type TaskRecord } from '../domain'
import { validatePlanningSnapshot } from '../formats'
import { identifier, instant, integer, zone, type BusyFact, type SuggestionSnapshot } from './contracts'
import { validPreviewInputs } from './inputContracts'

export type AvailabilityInput = {
  planning: PlanningDocument
  tasks: readonly TaskRecord[]
  taskId: string
  durationMinutes: number
  window: PlanningInterval
  timeZone: string
  now: string
  read: boolean
  plan: boolean
  workspaceGeneration: number
  permissionRevision: number
  remainingToday?: boolean
}

const messages = {
  permission_denied: 'Zum Anzeigen von Vorschlägen sind Lese- und Planungsrechte erforderlich.',
  invalid_snapshot: 'Die Planungsdaten sind unvollständig oder ungültig. Bitte aktualisiere sie.',
  missing_duration: 'Gib eine Dauer in ganzen Minuten zwischen 1 und 10.080 an.',
  unresolved_timezone: 'Wähle die gültige Zeitzone des Arbeitsfensters.',
  invalid_window: 'Wähle ein gültiges Zeitfenster von höchstens 31 Tagen.',
  past_window: 'Wähle ein Zeitfenster, das frühestens jetzt beginnt.',
  incomplete_coverage: 'Für diesen Zeitraum fehlt eine vollständige Kalenderabdeckung mit bestätigter Quelle.',
  outside_working_window: 'Wähle einen Zeitraum innerhalb eines einzelnen Arbeitsfensters.',
  incomplete_import: 'Ein Kalenderimport ist unvollständig. Prüfe den Import vor der Planung.',
  unsupported_recurrence: 'Serientermine und ihre Ausnahmen können noch nicht sicher berücksichtigt werden.',
  workflow_not_ready: 'Wähle eine offene Aufgabe ohne Blockierung oder unerledigte Voraussetzungen.',
  date_only_deadline: 'Ergänze die Uhrzeit der Frist, damit sie eindeutig geprüft werden kann.',
  unresolved_deadline: 'Die Frist benötigt einen eindeutig aufgelösten Zeitpunkt.',
  too_many_commitments: 'Das Zeitfenster enthält zu viele Belegungen. Wähle einen kürzeren Zeitraum.',
}
type Code = keyof typeof messages
type AvailabilityResult = { status: 'ready'; snapshot: SuggestionSnapshot }
  | { status: 'clarification'; code: Code } | { status: 'unavailable'; code: Code }

export function availabilityMessage(code: string): string {
  return Object.prototype.hasOwnProperty.call(messages, code)
    ? messages[code as Code] : 'Die Planungsvorschau ist momentan nicht verfügbar.'
}

const unavailable = (code: Code) => ({ status: 'unavailable' as const, code })
const clarify = (code: Code) => ({ status: 'clarification' as const, code })

// Nexus also stores resolved ISO offsets. Validate the civil fields before
// converting the whole second and retain the original fraction losslessly.
function sourceUtc(value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (instant(value) !== null) return value
  const epoch = instantEpoch(value)
  if (!Number.isFinite(epoch)) return null
  const fraction = value.match(/\.\d+/)?.[0] ?? ''
  const converted = new Date(epoch).toISOString().split('.')[0] + fraction + 'Z'
  return instant(converted) === null ? null : converted
}

function sourceRange(interval: PlanningInterval): PlanningInterval | null {
  const start = sourceUtc(interval.start), end = sourceUtc(interval.end)
  return start && end && instant(start)! < instant(end)! ? { start, end } : null
}

// validatePlanningSnapshot checks the archive schema. An omitted row can still
// occupy time even when none of the imported base events overlap the request.
function checkImports(planning: PlanningDocument, captured: bigint) {
  const imported = new Map<string, string>()
  for (const event of planning.events) {
    const source = event.source
    if (source.rule !== undefined || (source.recurrenceStatus !== undefined && source.recurrenceStatus !== 'none')) {
      return clarify('unsupported_recurrence')
    }
    if (source.kind === 'ics') {
      if (typeof source.archiveId !== 'string') return unavailable('incomplete_import')
      imported.set(event.id, source.archiveId)
    }
  }
  if (Array.isArray(planning.icsImports)) {
    for (const archive of planning.icsImports) {
      const importedAt = instant(sourceUtc(archive.importedAt))
      for (const row of archive.rows) {
        if (row.recurring) return clarify('unsupported_recurrence')
        if (!row.imported) return unavailable('incomplete_import')
      }
      if (!zone(archive.timeZone) || importedAt === null || importedAt > captured
        || archive.warnings.length || archive.rows.length !== archive.eventIds.length) {
        return unavailable('incomplete_import')
      }
      for (const id of archive.eventIds) {
        if (imported.get(id) !== archive.id) return unavailable('incomplete_import')
        imported.delete(id)
      }
    }
  }
  return imported.size ? unavailable('incomplete_import') : null
}

/** Pure N1 mapping for one local principal. The caller owns permission checks
 * and must rotate workspaceGeneration on workspace or principal changes. */
export function collectAvailability(input: AvailabilityInput): AvailabilityResult {
  if (input?.read !== true || input.plan !== true) return unavailable('permission_denied')
  const { planning, tasks, taskId, timeZone, durationMinutes, now, workspaceGeneration, permissionRevision } = input
  const capturedAt = sourceUtc(now), captured = instant(capturedAt)
  if (!capturedAt || captured === null || !integer(workspaceGeneration) || !integer(permissionRevision) || !identifier(taskId)) {
    return unavailable('invalid_snapshot')
  }
  if (!integer(durationMinutes, 1, 10080)) return clarify('missing_duration')
  if (!zone(timeZone)) return clarify('unresolved_timezone')
  const window = input.window && sourceRange(input.window)
  if (!window || !validPreviewInputs({ durationMinutes, timeZone, window })) return clarify('invalid_window')
  const start = instant(window.start)!, end = instant(window.end)!
  if (end <= captured || (start < captured && !input.remainingToday)) return clarify('past_window')
  try { validatePlanningSnapshot({ planning, tasks }) } catch { return unavailable('invalid_snapshot') }
  if (!planning.generation.trim()) return unavailable('invalid_snapshot')

  const task = tasks.find(item => item.id === taskId)
  if (!task || task.status === 'done' || task.blocked
    || task.dependsOnTaskIds?.some(id => !tasks.some(other => other.id === id && other.status === 'done'))) {
    return clarify('workflow_not_ready')
  }
  // Nexus writes task.updated with toISOString(). Do not truncate finer revisions.
  const updated = instant(sourceUtc(task.updated))
  if (updated === null || updated > captured || updated % 1_000_000n !== 0n) return unavailable('invalid_snapshot')
  if (task.deadline && /^\d{4}-\d{2}-\d{2}$/.test(task.deadline)) return clarify('date_only_deadline')
  const deadline = sourceUtc(task.deadline)
  if (task.deadline !== undefined && !deadline) return clarify('unresolved_deadline')

  const availability = planning.availability
  const confirmed = instant(sourceUtc(availability?.updatedAt))
  const horizon = availability && sourceRange(availability.horizon)
  const contains = (interval: PlanningInterval) => instant(interval.start)! <= start && instant(interval.end)! >= end
  if (!availability || availability.coverage !== 'complete' || !availability.sourceIds.length
    || !availability.sourceIds.every(id => id.trim()) || confirmed === null || confirmed > captured
    || !horizon || !contains(horizon)) return unavailable('incomplete_coverage')
  if (availability.timeZone !== timeZone) return clarify('unresolved_timezone')
  const windows = availability.windows.map(sourceRange)
  if (windows.some(item => !item)) return unavailable('invalid_snapshot')
  if (!windows.some(item => item && contains(item))) return clarify('outside_working_window')
  // Only after validating the entire original range, advance on its own grid.
  const granularitySeconds = 900
  if (input.remainingToday && start <= captured) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone })
    if (date.format(Date.parse(window.start)) !== date.format(Date.parse(capturedAt))) return clarify('past_window')
    const step = BigInt(granularitySeconds) * 1_000_000_000n
    const next = start + ((captured - start) / step + 1n) * step
    if (next >= end) return clarify('past_window')
    window.start = new Date(Number(next / 1_000_000n)).toISOString()
  }
  const importError = checkImports(planning, captured)
  if (importError) return importError

  // Snapshot-local aliases only. Never copy titles, notes, raw imports or source IDs.
  const calendarId = 'local-calendar', integrationId = 'nexus'
  const busy: BusyFact[] = []
  const checkedZones = new Set([timeZone])
  for (const record of [...planning.events, ...planning.blocks.filter(item => item.state === 'active')]) {
    const range = sourceRange(record)
    if (!range || (!checkedZones.has(record.timeZone) && !zone(record.timeZone))) return unavailable('invalid_snapshot')
    checkedZones.add(record.timeZone)
    if (instant(range.end)! <= instant(window.start)! || instant(range.start)! >= end) continue
    if (busy.length >= 255) return unavailable('too_many_commitments')
    busy.push({
      id: `busy-${busy.length}`, revision: record.revision, timezone: record.timeZone, calendarId, integrationId,
      range,
    })
  }
  return { status: 'ready', snapshot: {
    principalId: 'local-user', workspaceGeneration, permissionRevision, contextRevision: planning.revision,
    capturedAt, read: true, plan: true, calendarId, integrationId, coverage: 'Complete',
    window, timezone: { state: 'KNOWN', data: timeZone },
    busy, granularitySeconds, maxCandidates: 64,
    task: {
      id: taskId, revision: Number(updated / 1_000_000n), workflowReady: true,
      durationSeconds: { state: 'KNOWN', data: durationMinutes * 60 },
      deadline: deadline ? { state: 'KNOWN', data: deadline } : { state: 'MISSING' },
    },
  } }
}
