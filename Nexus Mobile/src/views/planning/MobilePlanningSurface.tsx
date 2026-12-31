import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, Circle, CalendarPlus, SlidersHorizontal, Info, ChevronDown, ChevronLeft, ChevronRight, Clock3, Ellipsis, Filter, Plus, Search, Upload } from 'lucide-react'
import { PlanningPanel } from '@nexus/core/planning/PlanningPanel'
import { PlanningIcsPanel } from '@nexus/core/planning/PlanningIcsPanel'
import { taskRevision, zonedDate, type TaskRecord } from '@nexus/core/planning/domain'
import { planningDayHorizon, planningInstantToLocal } from '@nexus/core/planning/planningTime'
import { selectPlanningToday } from '@nexus/core/planning/today'
import { consumePlanningNavigation, usePlanningNavigation } from '@nexus/core/planning/planningNavigation'
import type { PlanningCommand } from '@nexus/core/planning/commandService'
import { openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { useApp } from '../../store/appStore'
import { planningCommands, usePlanning, usePlanningError } from '../../store/planningStore'
import { openProductTarget, useProductNavigationTarget } from '../../app/useProductNavigation'
import { MobileSheet } from '../../components/mobile/MobileViewContract'
import { NavigationNotice, type Navigate } from '../product/MobileProductParts'
import { useOrganizer, useOrganizerClock, useSavedChoice, ViewPicker } from './organizer'
import {
  collectDates, dateLabel, defaultFilter, kindLabel, longDate, onDay, periodLabel, periods, shift, visibleDates,
  type CalendarEntry, type CalendarFilter, type Period,
} from '../calendar/calendarModel'
import { DateGrid, EntryList, WeekList } from '../calendar/CalendarOverview'
import { FocusEditor } from './FocusEditor'
import { DayTimeline } from '../calendar/DayTimeline'
import '../calendar/calendar.css'

type Intent = {
  requestId?: string
  mode: 'task' | 'event' | 'schedule' | 'availability'
  taskId?: string
  localStart?: string
  initialTitle?: string
  blockId?: string
}
type Tool = 'options' | 'filter' | 'import' | 'editor' | 'date' | 'entries' | 'detail' | null
const toolTitle = { options: 'Kalenderoptionen', filter: 'Einträge filtern', import: 'Kalenderimport', editor: 'Planen', date: 'Datum wählen', entries: 'Einträge', detail: 'Details' }
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const zones = [...new Set([deviceZone, 'UTC', ...((Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') || ['Europe/Berlin','Europe/London','America/New_York','Asia/Tokyo'])])]

export function MobilePlanningSurface({ setView }: { setView?: Navigate }) {
  const { active, frozen } = useOrganizer()
  const clock = useOrganizerClock(active)
  const [zone, setZone] = useState(deviceZone)
  const today = zonedDate(clock.toISOString(), zone)
  const [day, changeDay] = useState(today)
  const [period, setPeriod] = useSavedChoice('nx-calendar-view', periods, 'agenda')
  const [filter, setFilter] = useState(defaultFilter)
  const [tool, setTool] = useState<Tool>(null)
  const [draftState, setDraftState] = useState<'clean' | 'edited' | 'saving'>('clean')
  const [discard, setDiscard] = useState(false)
  const [intent, setIntent] = useState<Intent>({ mode: 'event' })
  const [conflict, setConflict] = useState(false)
  const [selection, setSelection] = useState<CalendarEntry[]>([])
  const [jump, setJump] = useState<{instant?:string}>({})
  const [message, setMessage] = useState('')
  const [taskSearch, setTaskSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const [taskScope, setTaskScope] = useState<'unplanned'|'day'|'all'>('unplanned')
  const [limit, setLimit] = useState(20)
  const [stopIds, setStopIds] = useState<string[]>([])
  const [retry, setRetry] = useState<PlanningCommand | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const tasks = useApp(state => state.tasks)
  const records = tasks as unknown as TaskRecord[]
  const reminders = useApp(state => state.reminders)
  const planning = usePlanning()
  const storageError = usePlanningError()
  const request = usePlanningNavigation('mobile')

  function initialize() {
    setLoadError(false)
    void planningCommands.ready().then(() => setReady(true)).catch(() => setLoadError(true))
  }
  useEffect(() => { initialize() }, [])
  function closeTool() {
    if (tool === 'editor' && intent.mode !== 'schedule') {
      if (draftState === 'saving') return
      if (draftState === 'edited') { setDiscard(true); return }
    }
    setTool(null)
  }
  function edit(next: Intent) {
    setDiscard(false)
    setConflict(false)
    setIntent(next)
    setTool('editor')
  }
  useEffect(() => {
    if (!active || frozen || !ready || !request) return
    const result = consumePlanningNavigation('mobile', request, true)
    if (result === 'pending') return
    if (result === 'stale') { setMessage('Der Workspace hat sich geändert. Bitte öffne die Planung erneut.'); return }
    if (request.taskId && tasks.filter(task => task.id === request.taskId).length !== 1) {
      setMessage('Diese Aufgabe ist nicht mehr eindeutig verfügbar.')
      return
    }
    setMessage('')
    edit(request)
  }, [request, active, ready, frozen, tasks])
  const navigationMessage = useProductNavigationTarget('agenda', target => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(target.day)) return false
    selectDate(target.day)
    setTool(null)
    setPeriod('agenda')
    setFilter(defaultFilter)
    requestAnimationFrame(() => { scrollRef.current?.scrollTo(0,0); scrollRef.current?.focus() })
    return true
  })

  const projection = useMemo(() => {
    try {
      return selectPlanningToday({ tasks: records, reminders, planning, day, timeZone: zone, horizon: planningDayHorizon(day,zone), now: clock.toISOString() })
    } catch { return null }
  }, [records, reminders, planning, day, zone, clock])
  const dates = useMemo(() => visibleDates(day, period), [day, period])
  const entries = useMemo(() => collectDates(tasks, reminders, planning, zone, filter), [tasks, reminders, planning, zone, filter])
  const selected = useMemo(() => onDay(entries, day), [entries, day])
  const filtered = filter.done || filter.priority !== 'all' || filter.kind !== 'all' || Boolean(filter.query)
  const dateMap = useMemo(() => dates.map(value => ({ value, items: onDay(entries, value) })), [entries, dates])
  const heading = dateLabel(day, { month:'long', year:'numeric' })
  const shortHeading = dateLabel(day, { month:'short', year:'numeric' })
  const taskLabels = { unplanned:'Noch einzuplanen', all:'Alle offenen Aufgaben', day:'Fällig & überfällig' }
  const time = useMemo(() => {
    const format = new Intl.DateTimeFormat('de-DE', { timeZone:zone, hourCycle:'h23', hour:'2-digit', minute:'2-digit' })
    return (instant: string) => format.format(new Date(instant))
  }, [zone])
  const tasksForDay = useMemo(() => {
    const planned = new Set(planning.blocks.filter(block => block.state === 'active' && Date.parse(block.end) > +clock).map(block => block.taskId))
    const visible = taskScope === 'day' ? projection?.tasks.map(row => row.task) || [] :
      records.filter(task => task.status !== 'done' && (taskScope === 'all' || !planned.has(task.id)))
    const query = taskSearch.trim().toLocaleLowerCase()
    return query ? visible.filter(task => task.title.toLocaleLowerCase().includes(query)) : visible
  }, [taskScope, taskSearch, projection, records, planning.blocks, clock])
  const facts = useMemo(() => new Map(projection?.tasks.map(row => [row.task.id,row])), [projection])
  const executeCompletion = async (command: PlanningCommand) => {
    setBusy(true)
    setRetry(null)
    try {
      const result = await planningCommands.execute(command)
      if (result.ok === false) { setMessage(result.message); return }
      const failed = result.reminderStops?.filter(stop => !stop.result.ok)
      if (failed?.length) {
        setMessage('Aufgabe abgeschlossen. Einzelne Erinnerungen konnten nicht gestoppt werden.')
        setRetry(command)
      } else setMessage('Aufgabe abgeschlossen.')
      if (command.kind === 'complete-task') setStopIds(ids => ids.filter(id => !command.stopAttachedReminderIds?.includes(id)))
    } catch { setMessage('Der Abschluss konnte nicht bestätigt werden. Bitte prüfe den Speicher.') }
    finally { setBusy(false) }
  }
  function selectDate(value: string, instant?: string) {
    changeDay(value)
    setJump({instant})
    setLimit(20)
    previewRef.current?.scrollTo(0, 0)
    scrollRef.current?.scrollTo(0, 0)
  }
  // The agenda strip spans one week. Taps and swipes page the same strip.
  const step = period === 'agenda' ? 'week' : period
  function page(delta: number) {
    selectDate(shift(day, delta, step))
  }
  function switchPeriod(next: Period) {
    setPeriod(next)
    selectDate(day)
  }
  function openEntry(item: CalendarEntry) {
    if (item.kind === 'task' || item.kind === 'reminder') {
      setTool(null)
      openProductTarget({ kind: item.kind, id: item.id }, setView)
    } else if (item.block && !item.done) {
      edit({ mode:'schedule', taskId:item.block.taskId, blockId:item.id, localStart:planningInstantToLocal(item.block.start, zone) })
    } else {
      setSelection([item])
      setTool('detail')
    }
  }
  const schedule = (taskId: string) => edit({ mode:'schedule', taskId })
  const listProps = { day, time, open:openEntry, schedule, frozen }
  const coverage = <>
      <div className="clock"><Info size={16}/>{projection?.coverage === 'complete' ? 'Kalenderabdeckung bestätigt' : 'Kalender unvollständig. Freie Zeiten sind unbestätigt.'}</div>
      {!projection && <p role="alert">Dieser Tag konnte nicht vollständig ausgewertet werden.</p>}
      {Boolean(projection?.unresolvedBlocks.length) && <p role="alert">{projection!.unresolvedBlocks.length} Arbeitsblöcke ohne zugehörige Aufgabe bleiben erhalten.</p>}
      {Boolean(projection?.issues.length) && <details><summary>Planungshinweise ({projection!.issues.length})</summary>{projection!.issues.map((issue,index) => <p className="planner-note" key={index}>{issue.message}</p>)}</details>}
  </>
  const detail = selection[0]
  return <div tabIndex={-1} className="nx-organizer screen nx-mobile-agenda-view" data-period={period}>
    <div className="calendar-tools">
      <header className="organizer-bar">
        <h1 className="fill"><button className="bare date-picker" onClick={() => setTool('date')} aria-label={'Datum wählen, ' + heading}>
          <span><span className="cal-long">{heading}</span><span className="cal-short">{shortHeading}</span>
            {zone !== deviceZone && <small>{zone}</small>}</span><ChevronDown size={16}/>
        </button></h1>
        <button className="bare cal-today" onClick={() => selectDate(today)}>Heute</button>
        <button className="icon" aria-label="Einträge filtern" aria-pressed={filtered} onClick={() => setTool('filter')}><Filter size={19}/></button>
        {period === 'day' && <button className="icon" aria-label="Kalenderoptionen" onClick={() => setTool('options')}><Ellipsis size={22}/></button>}
        <button className="icon primary" aria-label="Planen oder hinzufügen" disabled={frozen || !ready} onClick={() => edit({ mode:'event' })}><Plus size={22}/></button>
      </header>
      <div className="period">
        <button className="icon bare" aria-label={step === 'week' ? 'Vorherige Woche' : step === 'month' ? 'Vorheriger Monat' : 'Vorheriger Tag'} onClick={() => page(-1)}><ChevronLeft size={22}/></button>
        <div className="segment fill" role="group" aria-label="Kalenderansicht">
          {periods.map(value => <button className="nx-motion-managed" key={value} aria-pressed={period === value} onClick={() => switchPeriod(value)}>{periodLabel[value]}</button>)}
        </div>
        <button className="icon bare" aria-label={step === 'week' ? 'Nächste Woche' : step === 'month' ? 'Nächster Monat' : 'Nächster Tag'} onClick={() => page(1)}><ChevronRight size={22}/></button>
      </div>
    </div>
    <div ref={scrollRef} tabIndex={-1} className="cal-body custom-scrollbar">
      <NavigationNotice message={navigationMessage || storageError || ''}/>
      {loadError ? <p role="alert">Planung konnte nicht geladen werden. <button onClick={initialize}>Erneut laden</button></p> : !ready && <p role="status">Planung wird geladen …</p>}
      {message && <div role="status" className="row wrap">{message}{retry && <button disabled={busy || frozen} onClick={() => void executeCompletion(retry)}>Stopp erneut versuchen</button>}<button onClick={() => { setMessage(''); setRetry(null) }}>OK</button></div>}
      {filtered && <button className="cal-reset" onClick={() => setFilter(defaultFilter)}>Filter zurücksetzen</button>}
      {period === 'day'
        ? <DayTimeline day={day} zone={zone} time={time} clock={clock} jump={jump} page={page} ready={ready} items={selected}
            disabled={frozen || !ready} create={localStart => edit({mode:'event', localStart})} open={openEntry}
            overview={items => {setSelection(items); setTool('entries')}}>{coverage}</DayTimeline>
        : <div className="cal-layout">
          <DateGrid dates={dateMap} period={period} day={day} today={today} time={time} select={selectDate} page={page}/>
          <div className="cal-preview custom-scrollbar" ref={previewRef}>
            <section className="cal-selection">
              <header>
                <h3 aria-live="polite">{longDate(day)}</h3>
                <button className="bare" aria-label="Kalenderoptionen" onClick={() => setTool('options')}><SlidersHorizontal size={16}/>Optionen</button>
              </header>
              {ready && !selected.length && <div className="cal-empty">
                <span>{filtered ? 'Keine passenden Einträge' : 'Keine Einträge'}</span>
                <button className="bare" disabled={frozen} onClick={() => edit({mode:'event'})}>Planen</button>
              </div>}
              <EntryList {...listProps} items={selected} now={day === today ? clock : undefined}/>
              {coverage}
            </section>
            {period === 'week' && <WeekList dates={dateMap} day={day} time={time} select={selectDate}/>}
            {period === 'agenda' && <section className="group">
              <header className="organizer-bar">
                <ViewPicker section title={taskLabels[taskScope]}>
                  <select aria-label="Aufgabenzeitraum" value={taskScope} onChange={event => {setTaskScope(event.target.value as typeof taskScope); setLimit(20)}}>
                    <option value="day">Am gewählten Tag fällig oder überfällig</option>
                    <option value="unplanned">Noch einzuplanen</option>
                    <option value="all">Alle offenen Aufgaben</option>
                  </select>
                </ViewPicker>
                <button className="icon" aria-label="Aufgaben durchsuchen" aria-expanded={searchOpen} onClick={() => {
                  setSearchOpen(!searchOpen); setTaskSearch('')
                  if (!searchOpen) requestAnimationFrame(() => search.current?.focus())
                }}><Search size={19}/></button>
                <button className="icon" aria-label="Aufgabe erstellen" onClick={() => edit({mode:'task'})} disabled={frozen || !ready}><Plus size={21}/></button>
              </header>
              {searchOpen && <div className="toolbar"><input ref={search} type="search" aria-label="Aufgaben durchsuchen" placeholder="Aufgaben durchsuchen" value={taskSearch} onChange={event => setTaskSearch(event.target.value)} /></div>}
              <div className="paper list">
                {ready && !tasksForDay.length && <div className="row spread wrap">
                  <span className="hint">{taskSearch ? 'Keine passenden Aufgaben.' : taskScope === 'day' ? 'Für diesen Tag ist nichts fällig.' : 'Keine weiteren Aufgaben.'}</span>
                  {taskScope !== 'all' && records.some(record => record.status !== 'done') && <button className="bare accent" onClick={() => setTaskScope('all')}>Alle offenen</button>}
                </div>}
                {tasksForDay.slice(0,limit).map(task => {
                  const meta = facts.get(task.id)
                  const links = reminders.filter(reminder => !reminder.done && reminder.linkedTaskId === task.id)
                  const minutes = meta?.durationMinutes ?? task.durationMinutes ?? planning.durations[task.id]
                  return <article key={task.id}>
                    <div className="row">
                      <button className="fill identity" disabled={frozen} onClick={() => openProductTarget({kind:'task',id:task.id}, setView)}>
                        {task.title}
                        <span className="sub">{[meta?.blocked || task.blocked ? 'Blockiert' : '', ...(meta?.reasons || []), minutes ? minutes + ' Min.' : 'Dauer offen'].filter(Boolean).join(' · ')}</span>
                      </button>
                      <button className="icon" aria-label={'Zeit planen für ' + task.title} disabled={frozen} onClick={() => edit({mode:'schedule',taskId:task.id})}><CalendarPlus size={19}/></button>
                      <button className="icon bare ny-complete" aria-label={'Abschließen ' + task.title} disabled={frozen || busy || !ready || Boolean(storageError)} onClick={() => void executeCompletion({
                        kind:'complete-task', key: crypto.randomUUID(), taskId:task.id,
                        expected:{generation:planning.generation,revision:planning.revision,taskRevision:taskRevision(task)},
                        stopAttachedReminderIds:links.filter(reminder => stopIds.includes(reminder.id)).map(reminder => reminder.id),
                      })}><Circle size={20}/></button>
                    </div>
                    {links.length > 0 && <details><summary>Erinnerungen beim Abschluss ({links.length})</summary>
                      {links.map(reminder => <label key={reminder.id}><input type="checkbox" checked={stopIds.includes(reminder.id)}
                        onChange={event => setStopIds(event.target.checked ? [...stopIds,reminder.id] : stopIds.filter(id => id !== reminder.id))}/>
                        Ebenfalls stoppen · {reminder.title}</label>)}
                    </details>}
                  </article>
                })}
              </div>
              {tasksForDay.length > limit && <button className="more" onClick={() => setLimit(limit + 20)}>Weitere Aufgaben</button>}
            </section>}
          </div>
        </div>}
    </div>
    <MobileSheet open={active && Boolean(tool)} title={tool === 'editor' && intent.mode === 'schedule' ? conflict ? 'Fokuszeit prüfen' : 'Fokuszeit planen' : tool ? toolTitle[tool] : ''} onClose={closeTool}>
      <div className="nx-organizer stack">
        {tool === 'entries' && <>
          <h3>{longDate(day)}</h3>
          <EntryList {...listProps} items={selection}/>
        </>}
        {tool === 'detail' && detail && <div className="cal-detail stack" data-kind={detail.kind}>
          <small>{kindLabel[detail.kind]}{detail.source === 'ics' ? ' · ICS' : detail.done ? ' · Inaktiv' : ''}</small>
          <h3>{detail.title}</h3>
          <p>{dateLabel(detail.day, {dateStyle:'long'})}{detail.lastDay !== detail.day && ' – ' + dateLabel(detail.lastDay, {dateStyle:'long'})}</p>
          {!detail.allDay && <p>{time(detail.start!)} – {detail.endsAtBoundary ? '24:00' : time(detail.end!)} · {zone}</p>}
          {detail.allDay && <p>Ganztags</p>}
          {detail.timeZone && detail.timeZone !== zone && <small>Ursprüngliche Zeitzone · {detail.timeZone}</small>}
          <button onClick={() => {setTool(null); selectDate(detail.day, detail.allDay ? undefined : detail.start); setPeriod('day')}}>Im Tagesverlauf anzeigen</button>
        </div>}
        {tool === 'date' && <>
          <label>Tag<input type="date" aria-label="Agenda-Tag" value={day} min="0001-01-01" max="9999-12-31" onChange={event => { if (event.target.value && event.target.validity.valid) selectDate(event.target.value) }}/></label>
          <div className="foot"><button onClick={() => {selectDate(today); setTool(null)}}>Heute</button><button className="primary" onClick={() => setTool(null)}>Anzeigen</button></div>
        </>}
        {tool === 'options' && <>
          <label>Zeitzone<select value={zone} onChange={event => setZone(event.target.value)}>{zones.map(value => <option key={value}>{value}</option>)}</select></label>
          <button onClick={() => edit({mode:'availability'})} disabled={!ready || frozen}><Clock3 size={18}/> Verfügbarkeit festlegen</button>
          <button onClick={() => {setTool(null); if (setView) openApplicationCapture('mobile','reminder',setView)}} disabled={!setView || frozen}><Bell size={18}/> Erinnerung erstellen</button>
          <button onClick={() => setTool('import')} disabled={!ready || frozen}><Upload size={18}/> ICS importieren & Archiv</button>
          <p className="hint">Über die Aufgaben in der Agenda erreichst du Notizen und Canvas-Verknüpfungen. Die Option „Erledigte anzeigen“ im Filter zeigt auch frühere Fokuszeiten.</p>
        </>}
        {tool === 'filter' && <>
          <label>Einträge durchsuchen<input type="search" value={filter.query} onChange={event => setFilter({...filter, query:event.target.value})}/></label>
          <label>Art<select value={filter.kind} onChange={event => setFilter({...filter,kind:event.target.value as CalendarFilter['kind']})}><option value="all">Alle Einträge</option>{Object.entries(kindLabel).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label>Aufgabenpriorität<select value={filter.priority} onChange={event => setFilter({...filter,priority:event.target.value as CalendarFilter['priority']})}>
            <option value="all">Alle Prioritäten</option><option value="high">Hoch</option><option value="mid">Mittel</option><option value="low">Niedrig</option>
          </select></label>
          <label><input type="checkbox" checked={filter.done} onChange={event => setFilter({...filter,done:event.target.checked})}/>Erledigte anzeigen</label>
          <div className="foot"><button onClick={() => setFilter(defaultFilter)}>Zurücksetzen</button><button className="primary" onClick={() => setTool(null)}>Anzeigen</button></div>
        </>}
        {tool === 'import' && <PlanningIcsPanel embedded planning={planning} timeZone={zone} ready={ready && !storageError && !frozen} execute={planningCommands.execute}/>}
        {tool === 'editor' && intent.mode === 'schedule' && <FocusEditor tasks={records} planning={planning}
          taskId={intent.taskId} blockId={intent.blockId} start={intent.localStart || day + 'T09:00'} zone={zone}
          disabled={!ready || frozen || Boolean(storageError)} onReview={setConflict} onSaved={date => {
            selectDate(date); setMessage('Fokuszeit gespeichert.'); setTool(null)
          }}/>}
        {tool === 'editor' && intent.mode !== 'schedule' && <fieldset style={{border:0,padding:0,margin:0,minWidth:0}} disabled={!ready || frozen}>
          <div className="hint">{longDate(day)} · {zone}</div>
          <PlanningPanel editorOnly key={intent.requestId} onDraftState={setDraftState} requestId={intent.requestId} selectedDay={day} timeZone={zone} initialMode={intent.mode} initialTitle={intent.initialTitle}
            initialTaskId={intent.taskId} initialBlockId={intent.blockId} initialStart={intent.localStart || day + 'T09:00'}
            tasks={records} reminders={reminders} planning={planning} execute={planningCommands.execute}
            initialize={planningCommands.ready} storageError={storageError}/>
        </fieldset>}
      </div>
    </MobileSheet>
    <MobileSheet open={active && tool === 'editor' && discard} title="Entwurf verwerfen?" onClose={() => setDiscard(false)}>
      <div className="nx-organizer stack">
        <p>Deine Änderungen sind noch nicht gespeichert.</p>
        <div className="pair">
          <button type="button" className="primary" data-initial-focus onClick={() => setDiscard(false)}>Weiter bearbeiten</button>
          <button type="button" className="danger" onClick={() => { setDiscard(false); setTool(null) }}>Entwurf verwerfen</button>
        </div>
      </div>
    </MobileSheet>
  </div>
}
