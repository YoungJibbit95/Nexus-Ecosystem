import { displayTitle } from '../lib/displayTitle'
import React, { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, Circle, CircleDashed, Flag, Notebook, Zap, Columns2, Eye, EyeOff, Pin, Redo2, SlidersHorizontal, Undo2 } from 'lucide-react'
import { useApp, type DashboardWidgetId } from '../store/appStore'
import { useActiveViewCommandScope } from '../app/ViewCommandScope'
import { openProductTarget } from '../app/useProductNavigation'
import { MobileSheet } from '../components/mobile/MobileViewContract'
import { useMobileDashboardLayoutEditing } from './dashboard/useMobileDashboardLayoutEditing'
import { MobileDashboardOrientation } from './product/MobileDashboardOrientation'
import { CaptureActions, type Navigate } from './product/MobileProductParts'
import { openMobileContext } from './product/MobileContext'
import { useProductOverview } from './product/useProductOverview'
import { ProgressWidget, ScheduleWidget } from './dashboard/PulseWidgets'
import { formatDeadline } from './tasks/taskDeadline'
import { localDay } from './dashboard/mobilePulse'
import './dashboard/today.css'

const labels: Record<DashboardWidgetId, string> = {
  stats: 'Übersicht', quick: 'Schnellzugriff', notes: 'Zuletzt bearbeitet', tasks: 'Offene Aufgaben',
  activity: 'Verlauf', calendar: 'Heute & morgen', reminders: 'Erinnerungen', chart: 'Fortschritt',
}

function WidgetEditor({ layout }: { layout: ReturnType<typeof useMobileDashboardLayoutEditing> }) {
  return <div className="nx-widget-editor">
    <div>
      <select aria-label="Layout wählen" value="" onChange={event => layout.applyLayoutPreset(event.target.value as 'balanced' | 'planning' | 'focus')}>
        <option value="" disabled>Vorlagen</option><option value="balanced">Standard</option>
        <option value="focus">Fokus</option><option value="planning">Planung</option>
      </select>
      <button disabled={!layout.layoutHistory.length} aria-label="Rückgängig" onClick={layout.undoLayoutChange}><Undo2 size={18}/></button>
      <button disabled={!layout.layoutFuture.length} aria-label="Wiederholen" onClick={layout.redoLayoutChange}><Redo2 size={18}/></button>
    </div>
    {layout.ordered.map(({ id, visible, span }, index) => <div key={id}>
      <button aria-pressed={visible} onClick={() => layout.toggleWidget(id)}>
        {visible ? <Eye size={18}/> : <EyeOff size={18}/>}{labels[id]}
      </button>
      <button className="nx-widget-width" aria-pressed={span === 2} aria-label={labels[id] + ' volle Breite'} onClick={() => layout.setSpan(id, span === 1 ? 2 : 1)}><Columns2 size={17}/></button>
      <button disabled={!index} aria-label={labels[id] + ' nach oben'} onClick={() => layout.move(id, -1)}><ArrowUp size={18}/></button>
      <button disabled={index === layout.ordered.length - 1} aria-label={labels[id] + ' nach unten'} onClick={() => layout.move(id, 1)}><ArrowDown size={18}/></button>
    </div>)}
  </div>
}

function HomeWidgets({ navigate, state }: { navigate: Navigate; state: ReturnType<typeof useProductOverview> }) {
  const [editing, setEditing] = useState(false)
  const dashboardWidgets = useApp(s => s.dashboardWidgets)
  const setWidgets = useApp(s => s.setDashboardWidgets)
  const layout = useMobileDashboardLayoutEditing({ editLayout: editing, dashboardWidgets, setWidgets })
  const tasks = useApp(s => s.tasks)
  const notes = useApp(s => s.notes)
  const reminders = useApp(s => s.reminders)
  const activities = useApp(s => s.activities)
  const recent = useMemo(() => [...notes].sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated.localeCompare(a.updated)).slice(0, 4), [notes])
  const open = useMemo(() => tasks.filter(t => t.status !== 'done'), [tasks])
  const pending = useMemo(() => reminders.filter(r => !r.done).sort((a,b) => Date.parse(a.snoozeUntil || a.datetime) - Date.parse(b.snoozeUntil || b.datetime)), [reminders])
  const { overview } = state
  const focused = overview?.current[0]?.taskId ?? overview?.next.find(item => item.taskId && localDay(new Date(item.start)) === overview.day)?.taskId ?? overview?.suggestion?.task?.id
  const otherTasks = open.filter(task => task.id !== focused)
  const busy = !state.ready || !!state.error || state.operation.kind !== 'idle'
  function render(id: DashboardWidgetId) {
    switch (id) {
      case 'stats': return <div className="nx-totals">
        {([['tasks', open.length, 'Offen'], ['notes', notes.length, 'Notizen'], ['reminders', pending.length, 'Erinnerungen']] as const).map(([view, count, label]) =>
          <button key={view} onClick={() => navigate?.(view)}><strong>{count}</strong>{label}</button>)}
      </div>
      case 'quick': return <div className="nx-shortcuts">
        <CaptureActions navigate={navigate} disabled={busy}/>
        <button onClick={() => navigate?.('canvas')}>Canvas</button><button onClick={() => navigate?.('files')}>Dateien</button>
      </div>
      case 'tasks': return (otherTasks.length ? otherTasks : open).slice(0, 2).map(task => <button key={task.id} onClick={() => openProductTarget({ kind: 'task', id: task.id }, navigate)}>
        {task.status === 'doing' ? <CircleDashed size={21}/> : <Circle size={21}/>}
        <span>{task.title}<small>{formatDeadline(task) || (task.status === 'doing' ? 'In Arbeit' : 'Offen')}</small></span>
        {task.priority === 'high' ? <Flag size={17} aria-label="Hohe Priorität"/> : <ChevronRight size={16}/>}</button>)
      case 'notes': return recent.slice(0, 2).map(note => <button key={note.id} onClick={() => openMobileContext({kind: 'note', id: note.id}, navigate)}>
        <Notebook size={18}/><span>{displayTitle(note.title)}<small>Notiz · {new Date(note.updated).toLocaleString('de-DE',{ day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}</small></span>
        {note.pinned ? <Pin size={15}/> : <ChevronRight size={16}/>}</button>)
      case 'reminders': return pending.slice(0, 4).map(item => <button key={item.id} onClick={() => openProductTarget({ kind: 'reminder', id: item.id }, navigate)}>
        <span>{item.title}</span><time>{new Date(item.snoozeUntil || item.datetime).toLocaleString('de-DE',{ day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}</time></button>)
      case 'chart': return <ProgressWidget day={overview?.day || localDay(new Date())}/>
      case 'activity': return activities.slice(0, 4).map(entry => <p key={entry.id}>{entry.action} · {entry.targetName}</p>)
      case 'calendar': return overview && !busy
        ? <ScheduleWidget day={overview.day} pending={pending} navigate={navigate}/>
        : <p>Tagesplan nicht verfügbar</p>
    }
  }
  return <>
    <div className="nx-widgets ny-widgets">
      {layout.visible.map(({ id, span }) => {
        const content = render(id)
        return <section key={id} data-mobile-dashboard-widget-id={id} data-span={span}>
          {id !== 'stats' && id !== 'quick' && <div className="ny-heading">
            <h2>{labels[id]}</h2>
            {id === 'tasks' && <button onClick={() => navigate?.('tasks')}>Alle {open.length}<ChevronRight size={16}/></button>}
            {id === 'notes' && <button aria-haspopup="dialog" onClick={() => setEditing(true)}><SlidersHorizontal size={16}/>Anpassen</button>}
            {id === 'reminders' && <button onClick={() => navigate?.('reminders')}>Alle {pending.length}<ChevronRight size={16}/></button>}
          </div>}
          <div className="ny-group">{Array.isArray(content) && !content.length ? <p>Keine Einträge</p> : content}</div>
        </section>
      })}
    </div>
    <div className="ny-heading">
      <button onClick={() => navigate?.('flux')}><Zap size={18}/>Aufmerksamkeit in Flux · {overview?.attention.length ?? '–'}</button>
      {!layout.visible.some(widget => widget.id === 'notes') && <button aria-haspopup="dialog" onClick={() => setEditing(true)}><SlidersHorizontal size={16}/>Anpassen</button>}
    </div>
    <MobileSheet open={editing} onClose={() => setEditing(false)} title="Widgets anpassen"
      footer={<button className="nx-text-button" onClick={() => setEditing(false)}>Fertig</button>}>
      <WidgetEditor layout={layout}/>
    </MobileSheet>
  </>
}

export function DashboardView({ setView }: { setView?: Navigate }) {
  const state = useProductOverview()
  const active = useActiveViewCommandScope()
  return <div className="nx-today nx-mobile-scroll-root">
    <div className="nx-today-inner">
      <MobileDashboardOrientation state={state} navigate={setView}/>
      {active && <HomeWidgets state={state} navigate={setView}/>}
    </div>
  </div>
}
