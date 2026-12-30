import { planningIssues, type PlanningDocument, type PlanningInterval, type TaskRecord } from '../domain'
import { collectAvailability, availabilityMessage } from './availability'
import { prepareSuggestion } from './adapter'
import { decodeManifest, decodeSuggestion } from './decoder'
import { candidateFits } from './inputContracts'
import { record } from './contracts'

declare const __NEXUS_PREVIEW_WORKER__: string
export const previewEnabled = typeof __NEXUS_PREVIEW_WORKER__ === 'string' && !!__NEXUS_PREVIEW_WORKER__

export type PreviewSolution = {
  status: 'solution'
  slots: readonly PlanningInterval[]
  timeZone: string
  durationMinutes: number
  bestFound: boolean
  isCurrent(): boolean
}
export type PreviewResult = PreviewSolution | { status: 'error' | 'clarification' | 'empty' | 'cancelled'; message: string }
type Input = {
  tasks: readonly TaskRecord[]
  planning: PlanningDocument
  taskId: string
  durationMinutes: number
  window: PlanningInterval
  timeZone: string
  current(): boolean
}

let running = false
let epoch = 0

// One disposable, local worker. Check the manifest before disclosing even the
// redacted snapshot. A failed or aborted request has no alternate transport.
async function suggest(request: string, signal: AbortSignal): Promise<unknown> {
  if (!previewEnabled || running || signal.aborted) throw Error('Preview unavailable')
  const url = new URL(__NEXUS_PREVIEW_WORKER__, document.baseURI)
  if (url.origin !== location.origin) throw Error('Unexpected origin')
  const worker = new Worker(url, { type: 'module', name: 'Cerebri' })
  running = true
  let timer: ReturnType<typeof setTimeout>
  let abort: () => void
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(Error('Preview cancelled'))
      timer = setTimeout(abort, 10000)
      signal.addEventListener('abort', abort, { once: true })
      worker.onerror = worker.onmessageerror = abort
      worker.onmessage = event => {
        try {
          decodeManifest(event.data)
          worker.onmessage = response => resolve(response.data)
          if (signal.aborted) return abort()
          worker.postMessage(request)
        } catch { abort() }
      }
    })
  } finally {
    clearTimeout(timer!)
    signal.removeEventListener('abort', abort!)
    worker.terminate()
    running = false
  }
}

const stale = { status: 'cancelled', message: 'Die Vorschau ist nicht mehr aktuell. Starte die Suche erneut.' } as const
const failed = { status: 'error', message: 'Cerebri konnte die Zeiten lokal nicht sicher prüfen. Versuche es erneut.' } as const

export async function findTimes(input: Input, signal: AbortSignal, run = suggest): Promise<PreviewResult> {
  try {
    const current = () => !signal.aborted && input.current()
    if (!current()) return stale
    const { taskId, planning, tasks, timeZone, durationMinutes } = input
    const generation = planning.generation
    // Each explicit local search grants access only to the already visible
    // projection for this invocation. These epochs carry no cloud privileges.
    const requestEpoch = ++epoch
    const capture = { ...input, read: true, plan: true, remainingToday: true,
      now: new Date().toISOString(), workspaceGeneration: requestEpoch, permissionRevision: requestEpoch }
    const source = collectAvailability(capture)
    if (source.status !== 'ready') return { status: source.status === 'clarification' ? 'clarification' : 'error', message: availabilityMessage(source.code) }
    const snapshot = source.snapshot
    const fingerprint = JSON.stringify(snapshot)
    function unchanged() {
      if (!current() || planning.generation !== generation) return false
      const next = collectAvailability(capture)
      return next.status === 'ready' && JSON.stringify(next.snapshot) === fingerprint
    }
    const prepared = prepareSuggestion({ taskId, requestId: crypto.randomUUID(), traceId: crypto.randomUUID() }, snapshot)
    if (prepared.status !== 'ready') return { status: 'clarification', message: availabilityMessage(prepared.code) }
    const raw = await run(JSON.stringify(prepared.value.envelope), signal)
    if (!unchanged()) return stale
    const decoded = decodeSuggestion(raw, prepared.value)
    if (decoded.status === 'rejected') return failed
    const bestFound = decoded.assessment === 'BestFound'
    if (decoded.outcome === 'InsufficientInformation') return { status: 'clarification', message: 'Cerebri fehlen gesicherte Planungsdaten. Prüfe die Verfügbarkeit.' }
    if (decoded.outcome === 'NeedsRelaxation') return { status: 'clarification', message: 'Prüfe Dauer, Frist und Arbeitsfenster. Es wurde keine Vorgabe geändert.' }
    if (decoded.outcome === 'NoSolution') return { status: 'empty', message: bestFound
      ? 'Bis zum Suchlimit wurde keine passende Zeit gefunden.' : 'In diesem Zeitfenster passt die Aufgabe unter den aktuellen Vorgaben nicht.' }
    const { validation, search_space } = decoded.evidence
    if (!record(validation) || validation.state !== 'Valid' || !record(search_space)
        || search_space.granularity !== snapshot.granularitySeconds || decoded.candidates.length > snapshot.maxCandidates) return failed
    const task = tasks.find(item => item.id === taskId)
    const local = { planning, tasks: [...tasks] }
    if (!task || decoded.candidates.some(candidate =>
      !candidateFits(candidate, { timeZone, durationMinutes, window: snapshot.window })
      || planningIssues(local, candidate.placement, timeZone, task).length)) return failed
    const slots = decoded.candidates.map(({ placement: { start, end } }) => ({ start, end }))
    const until = Math.min(...slots.map(slot => Date.parse(slot.start)))
    const isCurrent = () => Date.now() < until && unchanged()
    return isCurrent() ? { status: 'solution', slots, timeZone, durationMinutes, bestFound, isCurrent } : stale
  } catch {
    return signal.aborted ? stale : failed
  }
}
