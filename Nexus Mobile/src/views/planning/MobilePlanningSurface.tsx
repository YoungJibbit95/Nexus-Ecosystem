import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, Ellipsis, Filter, Plus, Search, Upload } from 'lucide-react'
import { PlanningPanel } from '@nexus/core/planning/PlanningPanel'
import { PlanningIcsPanel } from '@nexus/core/planning/PlanningIcsPanel'
import { taskRevision, zonedDate, type TaskRecord } from '@nexus/core/planning/domain'
import { planningDayHorizon, planningInstantToLocal } from '@nexus/core/planning/planningTime'
import { selectPlanningToday } from '@nexus/core/planning/today'
import { consumePlanningNavigation, usePlanningNavigation } from '@nexus/core/planning/planningNavigation'
import type { PlanningCommand, PlanningCommandResult } from '@nexus/core/planning/commandService'
import { openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { useApp } from '../../store/appStore'
import { planningCommands, usePlanning, usePlanningError } from '../../store/planningStore'
import { openProductTarget, useProductNavigationTarget } from '../../app/useProductNavigation'
import { MobileSheet } from '../../components/mobile/MobileViewContract'
import { NavigationNotice, type Navigate } from '../product/MobileProductParts'
import { useOrganizer, useOrganizerClock, ViewPicker } from './organizer'
import {
  collectDates, dateLabel, defaultFilter, kindLabel, onDay, periodLabel, periods, shift, visibleDates,
  type CalendarEntry, type CalendarFilter, type Period,
} from '../calendar/calendarModel'
import '../calendar/calendar.css'

type Intent = {
  mode: 'task' | 'event' | 'schedule' | 'availability'
  taskId?: string
  localStart?: string
  initialTitle?: string
  blockId?: string
}
type Tool = 'options' | 'filter' | 'import' | 'editor' | 'date' | null
const toolTitle = { options: 'Kalenderoptionen', filter: 'Einträge filtern', import: 'Kalenderimport', editor: 'Planen', date: 'Datum wählen' }
const longDate = (day: string) => dateLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const zones = [...new Set([deviceZone, 'UTC', ...((Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') || ['Europe/Berlin','Europe/London','America/New_York','Asia/Tokyo'])])]

export function MobilePlanningSurface({ setView }: { setView?: Navigate }) {
  const { active, frozen } = useOrganizer()
  const clock = useOrganizerClock(active)
  const [zone, setZone] = useState(deviceZone)
  const today = zonedDate(clock.toISOString(), zone)
  const [day, changeDay] = useState(today)
  const [period, setPeriod] = useState<Period>('agenda')
  const [filter, setFilter] = useState(defaultFilter)
  const [tool, setTool] = useState<Tool>(null)
  const [intent, setIntent] = useState<Intent>({ mode: 'event' })
  const [message, setMessage] = useState('')
  const [taskSearch, setTaskSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const [taskScope, setShowOpen] = useState<boolean | null>(null)
  const [limit, setLimit] = useState(20)
  const [stopIds, setStopIds] = useState<string[]>([])
  const [retry, setRetry] = useState<PlanningCommand | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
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
  function edit(next: Intent) {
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
    changeDay(target.day)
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
  const heading = dateLabel(day, period === 'day' ? { weekday:'short',day:'numeric',month:'short',year:'numeric' } : { month:'long',year:'numeric' })
  const showOpen = taskScope ?? (day === today && projection?.tasks.length === 0)
  const time = (instant: string) => planningInstantToLocal(instant, zone).slice(11,16)
  const tasksForDay = useMemo(() => {
    const visible = showOpen ? records.filter(task => task.status !== 'done') : projection?.tasks.map(row => row.task) || []
    const query = taskSearch.trim().toLocaleLowerCase()
    return query ? visible.filter(task => task.title.toLocaleLowerCase().includes(query)) : visible
  }, [showOpen, taskSearch, projection, records])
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
  const openEntry = (item: CalendarEntry) => {
    if (item.kind === 'task' || item.kind === 'reminder') openProductTarget({ kind: item.kind, id: item.id }, setView)
    if (item.block && !item.done) edit({ mode: 'schedule', taskId: item.block.taskId, blockId: item.id, localStart: planningInstantToLocal(item.block.start, zone) })
  }
  return <div ref={scrollRef} tabIndex={-1} className="nx-organizer screen nx-mobile-agenda-view custom-scrollbar">
    <div className="calendar-tools">
    <header className="organizer-bar">
      <h1 className="fill"><button className="bare date-picker" onClick={() => setTool('date')} aria-label={'Datum wählen, ' + heading}>
        <span>{heading}{zone !== deviceZone && <small>{zone}</small>}</span><ChevronDown size={16}/>
      </button></h1>
      <button className="icon" aria-label="Einträge filtern" aria-pressed={filtered} onClick={() => setTool('filter')}><Filter size={19}/></button>
      <button className="icon" aria-label="Kalenderoptionen" onClick={() => setTool('options')}><Ellipsis size={22}/></button>
      <button className="icon primary" aria-label="Planen oder hinzufügen" disabled={frozen || !ready} onClick={() => edit({ mode:'event' })}><Plus size={22}/></button>
    </header>
    <div className="period">
      <button className="icon bare" aria-label="Vorheriger Zeitraum" onClick={() => changeDay(shift(day, -1, period))}><ChevronLeft size={22}/></button>
      <div className="segment fill" role="group" aria-label="Kalenderansicht">
        {periods.map(value => <button key={value} aria-pressed={period === value} onClick={() => setPeriod(value)}>{periodLabel[value]}</button>)}
      </div>
      <button className="icon bare" aria-label="Nächster Zeitraum" onClick={() => changeDay(shift(day, 1, period))}><ChevronRight size={22}/></button>
    </div>
    </div>
    <NavigationNotice message={navigationMessage || storageError || ''}/>
    {loadError ? <p role="alert">Planung konnte nicht geladen werden. <button onClick={initialize}>Erneut laden</button></p> : !ready && <p role="status">Planung wird geladen …</p>}
    {message && <div role="status" className="row wrap">{message}{retry && <button disabled={busy || frozen} onClick={() => void executeCompletion(retry)}>Stopp erneut versuchen</button>}<button onClick={() => { setMessage(''); setRetry(null) }}>OK</button></div>}
    {period !== 'day' && <div className="date-strip">
      {dateMap.map(({ value, items }, index) => <button key={value} aria-label={longDate(value) + ', ' + items.length + (items.length === 1 ? ' Eintrag' : ' Einträge')}
        aria-current={value === today ? 'date' : undefined} aria-pressed={value === day} data-outside={period === 'month' && value.slice(0,7) !== day.slice(0,7)}
        onClick={() => changeDay(value)}>
        {index < 7 && <small>{['Mo','Di','Mi','Do','Fr','Sa','So'][index]}</small>}
        {Number(value.slice(-2))}
        <span aria-hidden>{[...new Set(items.map(item => item.kind))].map(kind => <i key={kind} data-kind={kind}/>)}</span>
      </button>)}
    </div>}
    <section className="group">
      {(period !== 'day' || day !== today || filtered) && <header className="row spread wrap">
        {period !== 'day' && <h3 aria-live="polite">{longDate(day)}</h3>}
        {filtered && <button className="bare accent" onClick={() => setFilter(defaultFilter)}>Filter zurücksetzen</button>}
        {day !== today && <button className="bare accent" onClick={() => changeDay(today)}>Heute</button>}
      </header>}
      {ready && !selected.length && <div className="paper row spread">
        <span className="hint">{filtered ? 'Keine passenden Einträge' : 'Keine Einträge an diesem Tag'}</span>
        <button disabled={frozen} onClick={() => edit({mode:'event'})}>Planen</button>
      </div>}
      {selected.length > 0 && <div className="paper list timeline">
        {selected.map(item => {
          const content = <><strong className={item.done ? 'checked' : undefined}>{item.title}</strong>
            <span className="sub">{kindLabel[item.kind]}{item.done ? ' · Inaktiv' : item.block ? ' · Zeit ändern' : item.kind === 'event' ? ' · ' + zone : ''}</span></>
          return <article className="row" data-kind={item.kind} key={item.kind + item.id}>
            <time dateTime={item.start}>{item.allDay ? 'Ganztags' : <><b>{item.day < day ? '00:00' : time(item.start!)}</b>{item.end && (item.lastDay > day ? '24:00' : time(item.end))}</>}</time>
            <span className="marker"/>
            {item.kind === 'event' || item.block && item.done ? <div className="fill">{content}</div> :
              <button className="fill identity" disabled={frozen} onClick={() => openEntry(item)}>{content}</button>}
            {item.kind === 'task' && !item.done && <button className="icon" aria-label={'Zeit planen für ' + item.title} disabled={frozen} onClick={() => edit({mode:'schedule',taskId:item.id})}><Clock3 size={18}/></button>}
          </article>
        })}
      </div>}
      <div className="clock">{projection?.coverage === 'complete' ? 'Kalenderabdeckung bestätigt' : 'Kalender unvollständig · freie Zeit unbestätigt'}</div>
      {!projection && <p role="alert">Dieser Tag konnte nicht vollständig ausgewertet werden.</p>}
      {Boolean(projection?.unresolvedBlocks.length) && <p role="alert">{projection!.unresolvedBlocks.length} Arbeitsblöcke ohne zugehörige Aufgabe bleiben erhalten.</p>}
      {Boolean(projection?.issues.length) && <details><summary>Planungshinweise ({projection!.issues.length})</summary>{projection!.issues.map((issue,index) => <p className="planner-note" key={index}>{issue.message}</p>)}</details>}
    </section>
    {period === 'week' && <section className="group">
      <header><h3>Wochenübersicht</h3></header>
      <div className="paper list">{dateMap.map(({ value, items }) => <article key={value}>
        <button className="identity" style={{width:'100%'}} onClick={() => {changeDay(value); setPeriod('day'); scrollRef.current?.scrollTo(0,0)}}>
          {longDate(value)} · {items.length}
          {items.map(item => <span className="sub" key={item.kind + item.id}>{item.allDay ? 'Ganztags' : time(item.start!)} · {item.title}</span>)}
        </button>
      </article>)}</div>
    </section>}
    {period === 'agenda' && <section className="group">
      <header className="organizer-bar">
        <ViewPicker section title="Aufgaben" detail={showOpen ? 'Alle offenen' : 'Fällig und überfällig'}>
          <select aria-label="Aufgabenzeitraum" value={showOpen ? 'all' : 'day'} onChange={event => {setShowOpen(event.target.value === 'all'); setLimit(20)}}>
            <option value="day">Am gewählten Tag fällig oder überfällig</option>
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
          <span className="hint">{taskSearch ? 'Keine passenden Aufgaben.' : showOpen ? 'Keine offenen Aufgaben.' : 'Für diesen Tag ist nichts fällig.'}</span>
          {!showOpen && records.some(record => record.status !== 'done') && <button className="bare accent" onClick={() => setShowOpen(true)}>Alle offenen</button>}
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
              <button className="icon" aria-label={'Zeit planen für ' + task.title} disabled={frozen} onClick={() => edit({mode:'schedule',taskId:task.id})}><Clock3 size={19}/></button>
              <button className="icon primary" aria-label={'Abschließen ' + task.title} disabled={frozen || busy || !ready || Boolean(storageError)} onClick={() => void executeCompletion({
                kind:'complete-task', key: crypto.randomUUID(), taskId:task.id,
                expected:{generation:planning.generation,revision:planning.revision,taskRevision:taskRevision(task)},
                stopAttachedReminderIds:links.filter(reminder => stopIds.includes(reminder.id)).map(reminder => reminder.id),
              })}><Check size={19}/></button>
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
    <MobileSheet open={active && Boolean(tool)} title={tool ? toolTitle[tool] : ''} onClose={() => setTool(null)}>
      <div className="nx-organizer stack">
        {tool === 'date' && <>
          <label>Tag<input type="date" aria-label="Agenda-Tag" value={day} min="0001-01-01" max="9999-12-31" onChange={event => { if (event.target.value && event.target.validity.valid) changeDay(event.target.value) }}/></label>
          <div className="foot"><button onClick={() => {changeDay(today); setTool(null)}}>Heute</button><button className="primary" onClick={() => setTool(null)}>Anzeigen</button></div>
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
        {tool === 'editor' && <fieldset style={{border:0,padding:0,margin:0,minWidth:0}} disabled={!ready || frozen}>
          <div className="hint">{longDate(day)} · {zone}</div>
          <PlanningPanel editorOnly selectedDay={day} timeZone={zone} initialMode={intent.mode} initialTitle={intent.initialTitle}
            initialTaskId={intent.taskId} initialBlockId={intent.blockId} initialStart={intent.localStart || day + 'T09:00'}
            tasks={records} reminders={reminders} planning={planning} execute={planningCommands.execute}
            initialize={planningCommands.ready} storageError={storageError}/>
        </fieldset>}
      </div>
    </MobileSheet>
  </div>
}
