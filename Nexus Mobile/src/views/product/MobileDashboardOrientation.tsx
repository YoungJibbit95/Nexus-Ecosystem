import React, { useMemo } from 'react'
import { useCloudControl } from '@nexus/core/cloud/cloudControl'
import { WalkthroughInvite } from '../../components/MobileWalkthrough'
import { workspace, localWorkspace } from '../../app/mobileWorkspace'
import { Layers, Plus, Sparkles, ChevronRight, Clock3, Focus, Notebook, CalendarClock } from 'lucide-react'
import { openProductTarget } from '../../app/useProductNavigation'
import { useApp } from '../../store/appStore'
import { usePlanning } from '../../store/planningStore'
import { MobileProductFrame, ProductStatus, planTask, type Navigate } from './MobileProductParts'
import { openMobileContext } from './MobileContext'
import type { useProductOverview } from './useProductOverview'
import { collectDates, dateLabel, defaultFilter, onDay, kindLabel } from '../calendar/calendarModel'
import { timeLabel } from '../calendar/CalendarOverview'
import { formatDeadline } from '../tasks/taskDeadline'

const clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })
const time = (instant: string) => clock.format(new Date(instant))

export function MobileDashboardOrientation({ state, navigate }: { state: ReturnType<typeof useProductOverview>; navigate: Navigate }) {
  const { overview } = state
  const control = useCloudControl()
  const connected = control?.connected && control.chooseWorkspace
  const usable = state.ready && !state.error && overview !== null
  const tasks = useApp(state => state.tasks)
  const reminders = useApp(state => state.reminders)
  const planning = usePlanning()
  const day = overview?.day
  const zone = overview?.timeZone
  const schedule = useMemo(() => day && zone
    ? onDay(collectDates(tasks, reminders, planning, zone, defaultFilter), day).filter(row => row.kind !== 'task')
    : [], [tasks, reminders, planning, zone, day])
  const upcoming = schedule.filter(row => row.allDay || Date.parse(row.end || row.start!) > Date.now())
  const focus = overview?.current[0] ?? overview?.next.find(item => item.taskId && upcoming.some(row => row.block?.taskId === item.taskId))
  const task = tasks.find(item => item.id === (focus ? focus.taskId : overview?.suggestion?.task?.id))
  const note = useApp(state => task?.linkedNoteId && state.notes.find(item => item.id === task.linkedNoteId))
  const deadline = task && formatDeadline(task)
  const date = day ? dateLabel(day, { weekday: 'long', day: 'numeric', month: 'long' }) : ''
  return <MobileProductFrame><div data-product-overview="dashboard" data-today-tasks={usable ? overview.todayTaskCount : undefined}>
    <header className="nx-date">
      <div className="nx-today-title">
        <h1>Heute<small>{date}</small></h1>
        <WalkthroughInvite />
      </div>
      <div className="nx-today-actions">
        {!connected && <button aria-label="Workspace wechseln" title={localWorkspace ? 'Lokaler Workspace' : workspace.name} aria-haspopup="dialog"
          onClick={() => window.dispatchEvent(new Event('nx-open-workspace'))}><Layers size={21}/></button>}
        <button aria-label="ChatGPT Dots" aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event('nx-open-dots'))}><Sparkles size={21}/></button>
        <button className="nx-create" aria-label="Neu erstellen" aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event('nx-open-create'))}><Plus/></button>
      </div>
    </header>
    {connected && <button type="button" className="nx-today-switch" onClick={control.chooseWorkspace}>
      <Layers size={17} aria-hidden/><span>{control.name}</span><strong>Workspace wechseln</strong><ChevronRight size={16} aria-hidden/>
    </button>}
    <ProductStatus state={state}/>
    <fieldset disabled={!usable || state.operation.kind !== 'idle'}>{usable && <>
      <section className="nx-focus" aria-label="Jetzt">
        <svg className="ny-wave" aria-hidden="true" viewBox="0 0 170 80">
          {Array.from({ length: 14 }, (_, i) => <path key={i} d={'M0 ' + (40 + 3*i) + ' C78 ' + (17 + 3*i) + ' 84 ' + (40 - 4*i) + ' 180 ' + (80 - 6*i)}/>)}
        </svg>
        <p className="nx-kicker"><Focus size={17}/>Im Fokus</p>
        <h2>{focus?.title || task?.title || 'Dein Tag ist noch frei.'}</h2>
        {overview.overlappingNow && <p>Mehrere Planzeiten überschneiden sich.</p>}
        {(focus || task) && <p className="ny-time"><Clock3 size={15}/>
          {[focus && 'Heute, ' + time(focus.start) + '–' + time(focus.end), deadline && 'Frist ' + deadline,
            !focus && !deadline && 'Noch nicht eingeplant'].filter(Boolean).join(' · ')}</p>}
        <div className="ny-cta">
          {task && <button onClick={() => openProductTarget({ kind:'task', id:task.id }, navigate)}>Aufgabe öffnen</button>}
          {note ? <button onClick={() => openMobileContext({kind:'note', id:note.id}, navigate)}><Notebook size={17}/>Zur Notiz</button>
            : task && !focus ? <button onClick={() => planTask(task.id,navigate)}><CalendarClock size={17}/>Zeit planen</button>
            : <button onClick={() => openProductTarget({kind:'agenda',day:overview.day},navigate)}>{focus ? 'Zur Agenda' : 'Zeit einplanen'}</button>}
        </div>
      </section>
      <section className="ny-plan">
        <div className="ny-heading"><h2>Tagesplan</h2>
          <button onClick={() => openProductTarget({kind:'agenda',day:overview.day},navigate)}>Zur Agenda <ChevronRight size={16}/></button></div>
        <div className="ny-group">
          {upcoming.slice(0,3).map(row => {
            const [start,end] = timeLabel(row,{ day:overview.day,time }).split(' – ')
            return <button key={row.kind + row.id} className="ny-row" data-kind={row.kind} onClick={() =>
              openProductTarget(row.kind === 'reminder' ? {kind:'reminder',id:row.id} : row.block ? {kind:'task',id:row.block.taskId} : {kind:'agenda',day:overview.day},navigate)}>
              <time>{start}<small>{end}</small></time><span>{row.title}<small>{kindLabel[row.kind]}
                {row.block && ' · ' + Math.round((Date.parse(row.block.end) - Date.parse(row.block.start)) / 60000) + ' Min.'}</small></span><ChevronRight size={17}/>
            </button>
          })}
          {!upcoming.length && <p>Keine weiteren Planzeiten für heute.</p>}
        </div>
      </section>
    </>}</fieldset>
  </div></MobileProductFrame>
}
