import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { intervalContains, intervalValid, validTimeZone, type PlanningDocument, type PlanningInterval, type TaskRecord } from '../domain'
import { planningDayHorizon, planningInstantToLocal, resolvePlanningLocal } from '../planningTime'
import { findTimes, type PreviewResult, type PreviewSolution } from './localPreview'
import './timeFinder.css'

type TimeFinderProps = {
  tasks: readonly TaskRecord[]
  planning: PlanningDocument
  taskId?: string
  durationMinutes?: number
  day?: string
  timeZone?: string
  disabled?: boolean
  onShare?: (solution: PreviewSolution) => void
}

function formatRange({ start, end }: PlanningInterval, timeZone: string) {
  const date = new Intl.DateTimeFormat('de-DE', { timeZone, day: '2-digit', month: '2-digit', year: '2-digit' })
  const clock = new Intl.DateTimeFormat('de-DE', { timeZone, hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
  const a = Date.parse(start), b = Date.parse(end)
  const zone = (instant: number) => clock.formatToParts(instant).find(part => part.type === 'timeZoneName')?.value
  const first = zone(a) === zone(b) ? planningInstantToLocal(start, timeZone).slice(11) : clock.format(a)
  const nextDate = date.format(a) === date.format(b) ? '' : date.format(b) + ' · '
  return `${date.format(a)} · ${first}–${nextDate}${clock.format(b)}`
}

function workingWindows({ planning, day, timeZone }: TimeFinderProps) {
  const availability = planning.availability
  if (availability?.coverage !== 'complete' || !availability.sourceIds?.length || !validTimeZone(availability.timeZone)) return []
  if (timeZone && timeZone !== availability.timeZone) return []
  try {
    const horizon = day === undefined ? availability.horizon : planningDayHorizon(day, availability.timeZone)
    return availability.windows.filter(window =>
      intervalValid(window) && intervalContains(availability.horizon, window) && intervalContains(horizon, window))
  } catch { return [] }
}

// Keep the original instants unless the user explicitly narrows the interval.
// A repeated or skipped wall time must never select an implicit DST occurrence.
function narrowedWindow(window: PlanningInterval, timeZone: string, from: string, until: string) {
  const localDay = (instant: string) => planningInstantToLocal(instant, timeZone).slice(0, 10)
  const start = from && resolvePlanningLocal(`${localDay(window.start)}T${from}`, timeZone)
  const lastDay = localDay(new Date(Date.parse(window.end) - 1).toISOString())
  const end = until && resolvePlanningLocal(`${lastDay}T${until}`, timeZone)
  if ((start && !start.ok) || (end && !end.ok)) return 'Wähle eine eindeutige Uhrzeit. Prüfe dabei die Zeitumstellung.'
  const selected = { start: start && start.ok ? start.instant : window.start, end: end && end.ok ? end.instant : window.end }
  if (!intervalValid(selected) || !intervalContains(window, selected)) return 'Wähle Beginn und Ende innerhalb des bestätigten Arbeitsfensters. Das Ende muss nach dem Beginn liegen.'
  return selected
}

export function TimeFinder(props: TimeFinderProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const chat = props.taskId === undefined
  return <section className="nx-time-finder" data-testid="cerebri-time-finder" aria-label="Cerebri-Zeitvorschau">
    {chat ? <strong>Passende Zeit finden</strong> :
      <button type="button" className="nx-tf-toggle" aria-expanded={open} aria-controls={id}
        disabled={props.disabled && !open} onClick={() => setOpen(!open)}>Passende Zeit finden</button>}
    <div key={props.planning.generation} id={id} hidden={!chat && !open}>
      {(chat || open) && (props.disabled
        ? <p role="status">Die lokalen Planungsdaten sind derzeit nicht verfügbar.</p>
        : <TimeSearch {...props} />)}
    </div>
  </section>
}

function TimeSearch(props: TimeFinderProps) {
  const { tasks, planning, onShare } = props
  const chat = props.taskId === undefined
  const [chosenTask, setChosenTask] = useState('')
  const [minutes, setMinutes] = useState<string>()
  const [chosenWindow, setChosenWindow] = useState('')
  const [narrow, setNarrow] = useState(false)
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const [result, setResult] = useState<PreviewResult | 'searching' | null>(null)
  const active = useRef<AbortController | null>(null)

  const taskId = props.taskId ?? chosenTask
  const task = tasks.find(item => item.id === taskId && item.status !== 'done')
  const duration = chat ? minutes ?? String(task?.durationMinutes ?? planning.durations[taskId] ?? '') : String(props.durationMinutes ?? '')
  const windows = workingWindows(props)
  const zone = planning.availability?.timeZone ?? ''
  const selected = windows.length === 1 ? windows[0] : windows.find(item => item.start + '/' + item.end === chosenWindow)
  const range = selected && narrowedWindow(selected, zone, narrow ? from : '', narrow ? until : '')

  // Abort before paint on changes. Retained chat drafts must also see isCurrent() become false.
  useLayoutEffect(() => {
    setResult(null)
    return () => active.current?.abort()
  }, [tasks, planning, planning.revision, taskId, task?.updated, task?.status, duration,
    props.day, props.timeZone, chosenWindow, selected?.start, selected?.end, narrow, from, until])

  function hint() {
    if (!tasks.some(item => item.status !== 'done')) return 'Lege zuerst in der Agenda eine offene Aufgabe an.'
    if (!task) return chat ? 'Wähle eine offene Aufgabe.' : 'Wähle oben eine offene Aufgabe für den Arbeitsblock.'
    if (!Number.isInteger(Number(duration)) || Number(duration) < 1 || Number(duration) > 10080)
      return chat ? 'Gib eine Dauer von 1 bis 10.080 ganzen Minuten ein.' : 'Gib oben die Arbeitsdauer in ganzen Minuten an (1 bis 10.080).'
    if (!windows.length) return 'Lege in der Agenda unter „Verfügbarkeit“ ein Arbeitsfenster fest und bestätige die Kalenderdaten für diesen Tag und diese Zeitzone.'
    if (!range) return 'Wähle ein bestätigtes Arbeitsfenster.'
    if (typeof range === 'string') return range
    return ''
  }
  const problem = hint()
  async function search() {
    if (problem || !range || typeof range === 'string') return
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const current = () => !controller.signal.aborted && active.current === controller
    setResult('searching')
    try {
      const response = await findTimes({ tasks, planning, taskId, durationMinutes: Number(duration), window: range, timeZone: zone, current }, controller.signal)
      if (current()) setResult(response)
    } catch {
      if (current()) setResult({ status: 'error', message: 'Die lokale Suche ist fehlgeschlagen. Versuche es erneut.' })
    }
  }

  return <div className="nx-tf-body">
    {!chat && <p>Cerebri sucht lokal. Es wird nichts eingetragen.</p>}
    {chat ? <>
      <label>Aufgabe für die Zeitsuche
        <select aria-label="Aufgabe für die Zeitsuche" value={task?.id ?? ''} onChange={event => { setChosenTask(event.target.value); setMinutes(undefined) }}>
          <option value="">Aufgabe wählen</option>
          {tasks.filter(item => item.status !== 'done').map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>
      <label>Dauer der Zeitsuche in Minuten
        <input aria-label="Dauer der Zeitsuche in Minuten" type="number" inputMode="numeric" min="1" max="10080" step="1" value={duration} onChange={event => setMinutes(event.target.value)} />
      </label>
    </> : task && <strong>{task.title}{duration && ` · ${duration} Min.`}</strong>}
    {windows.length > 0 && <>
      <label>Bestätigtes Arbeitsfenster
        <select aria-label="Bestätigtes Arbeitsfenster" value={selected ? selected.start + '/' + selected.end : ''}
          onChange={event => { setChosenWindow(event.target.value); setFrom(''); setUntil('') }}>
          {windows.length > 1 && <option value="">Arbeitsfenster wählen</option>}
          {windows.map(item => <option key={item.start + '/' + item.end} value={item.start + '/' + item.end}>{formatRange(item, zone)}</option>)}
        </select>
      </label>
      <div className="nx-tf-window">
        <span>{zone}</span>
        {selected && <button type="button" aria-expanded={narrow} onClick={() => setNarrow(!narrow)}>{narrow ? 'Ganzes Fenster nutzen' : 'Zeitraum eingrenzen'}</button>}
      </div>
      {selected && narrow && <div className="nx-tf-bounds">
        <label>Frühester Beginn<input type="time" aria-label="Frühester Beginn" value={from} onChange={event => setFrom(event.target.value)} /></label>
        <label>Spätestes Ende<input type="time" aria-label="Spätestes Ende" value={until} onChange={event => setUntil(event.target.value)} /></label>
      </div>}
    </>}
    {problem && <p role="status">{problem}</p>}
    {result === 'searching' ? <>
      <p role="status">Cerebri sucht passende Zeiten …</p>
      <button type="button" onClick={() => { active.current?.abort(); setResult({ status: 'cancelled', message: 'Suche abgebrochen.' }) }}>Abbrechen</button>
    </> : <button type="button" className="nx-tf-search" disabled={Boolean(problem)} onClick={() => void search()}>Vorschläge suchen</button>}
    {result && result !== 'searching' && (result.status === 'solution'
      ? <Suggestions solution={result} onShare={onShare} />
      : <p role={result.status === 'error' ? 'alert' : 'status'}>{result.message}</p>)}
  </div>
}

function Suggestions({ solution, onShare }: { solution: PreviewSolution; onShare?: TimeFinderProps['onShare'] }) {
  const [expired, setExpired] = useState(false)
  const { slots, timeZone, durationMinutes, bestFound } = solution
  const shown = slots.slice(0, 3)
  const expiresAt = Math.min(...slots.map(slot => Date.parse(slot.start)))
  useEffect(() => {
    let timer: number
    const check = () => {
      window.clearTimeout(timer)
      const delay = expiresAt - Date.now()
      if (!Number.isFinite(delay) || delay <= 0 || !solution.isCurrent()) setExpired(true)
      else timer = window.setTimeout(check, Math.min(delay, 2_147_483_647))
    }
    check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [solution, expiresAt])
  const isCurrent = () => Date.now() < expiresAt && solution.isCurrent()
  if (expired || !isCurrent()) return <p role="status">Die Vorschläge sind nicht mehr aktuell. Starte die Suche erneut.</p>
  return <div className="nx-tf-result">
    <strong role="status">{slots.length === 1 ? '1 Vorschlag' : slots.length > 3 ? `3 von ${slots.length} Vorschlägen` : `${slots.length} Vorschläge`} · {durationMinutes} Min.</strong>
    <ol data-testid="cerebri-time-slots">
      {shown.map(slot => <li key={slot.start}>{formatRange(slot, timeZone)}</li>)}
    </ol>
    {bestFound && <p>Suchlimit erreicht. Weitere passende Zeiten sind möglich.</p>}
    {onShare && <>
      <p>Der Entwurf enthält nur bis zu drei Zeiten, Zeitzone, Dauer und Suchstatus. Du entscheidest, ob du ihn sendest.</p>
      <button type="button" onClick={() => {
        if (isCurrent()) onShare({ ...solution, isCurrent, slots: shown })
        else setExpired(true)
      }}>Als Chat-Entwurf übernehmen</button>
    </>}
  </div>
}
