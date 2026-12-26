import React, { useMemo, useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { openProductTarget } from '../../app/useProductNavigation'
import { useApp, type Reminder } from '../../store/appStore'
import { usePlanning } from '../../store/planningStore'
import { localDay, relativeDay, weekPulse } from './mobilePulse'
import type { Navigate } from '../product/MobileProductParts'

const weekday = new Intl.DateTimeFormat('de-DE', { weekday: 'short' })
const clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })

export function ProgressWidget({ day }: { day: string }) {
  const tasks = useApp(state => state.tasks)
  const notes = useApp(state => state.notes)
  const [field, select] = useState<'notes' | 'done'>('notes')
  const week = useMemo(() => weekPulse(day, notes, tasks), [day, notes, tasks])
  const max = Math.max(1, ...week.map(entry => entry[field]))
  const done = tasks.filter(task => task.status === 'done').length
  return <>
    <p><Check size={16}/> {done} von {tasks.length} Aufgaben erledigt</p>
    <progress aria-label="Erledigte Aufgaben" value={done} max={tasks.length || 1}/>
    <div className="nx-pulse-type" role="group" aria-label="Letzte sieben Tage">
      <button aria-pressed={field === 'notes'} onClick={() => select('notes')}>Notizen</button>
      <button aria-pressed={field === 'done'} onClick={() => select('done')}>Erledigt</button>
    </div>
    <ol className="nx-pulse-bars" aria-label="Letzte Änderung pro Tag">
      {week.map(entry => <li key={entry.day}>
        <strong>{entry[field]}</strong>
        <span style={{ height: Math.max(2, 48 * entry[field] / max) }} aria-hidden/>
        <time dateTime={entry.day}>{weekday.format(new Date(entry.day + 'T12:00:00')).replace('.', '')}</time>
      </li>)}
    </ol>
    <p>Letzte Änderung pro {field === 'notes' ? 'Notiz' : 'erledigter Aufgabe'} in den letzten sieben Tagen.</p>
  </>
}

export function ScheduleWidget({ day, pending, navigate }: { day: string; pending: Reminder[]; navigate: Navigate }) {
  const { events, blocks } = usePlanning()
  const tasks = useApp(state => state.tasks)
  const groups = useMemo(() => {
    const names = new Map(tasks.map(task => [task.id, task.title]))
    const items = [
      ...events.map(event => ({ title: event.title, start: event.start, allDay: event.allDay })),
      ...blocks.filter(block => block.state === 'active').map(block => ({
        title: names.get(block.taskId) || 'Arbeitsblock', start: block.start, allDay: false,
      })),
      ...pending.map(reminder => ({ title: reminder.title, start: reminder.snoozeUntil || reminder.datetime, allDay: false })),
    ]
    return [day, relativeDay(day, 1)].map(date => ({
      date, entries: items.filter(item => localDay(new Date(item.start)) === date)
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
    }))
  }, [day, tasks, pending, events, blocks])
  return <>{groups.map(({ date, entries }, index) => (
    <button className="nx-pulse-date" key={date} onClick={() => openProductTarget({ kind: 'agenda', day: date }, navigate)}>
      <span>
        <strong>{index ? 'Morgen' : 'Heute'} · {entries.length}</strong>
        {entries.slice(0, 3).map((entry, idx) => <span key={idx}>
          <time>{entry.allDay ? 'Ganztags' : clock.format(new Date(entry.start))}</time> {entry.title}
        </span>)}
        {entries.length > 3 && <span>+ {entries.length - 3} weitere</span>}
      </span>
      <ChevronRight size={16}/>
    </button>
  ))}</>
}
