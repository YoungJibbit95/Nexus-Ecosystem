import { Fragment, useRef, type TouchEvent } from 'react'
import { ChevronRight, Clock3 } from 'lucide-react'
import { kindLabel, longDate, weekRange, type CalendarDate, type CalendarEntry, type Period } from './calendarModel'

type Times = { day: string; time: (value: string) => string }
type EntryListProps = Times & {
  items: CalendarEntry[]
  now?: Date
  frozen: boolean
  open: (item: CalendarEntry) => void
  schedule: (id: string) => void
}

export function timeLabel(item: CalendarEntry, {day, time}: Times) {
  if (item.allDay) return 'Ganztags'
  const start = item.day < day ? '00:00' : time(item.start!)
  if (!item.end) return start
  const end = item.lastDay > day || item.endsAtBoundary ? '24:00' : time(item.end)
  return start + ' – ' + end
}

export function EntryList({ items, day, time, open, schedule, frozen, now }: EntryListProps) {
  const next = now ? items.findIndex(row => !row.allDay && row.start && Date.parse(row.start) > +now) : -1
  const marker = now && !!items.length && <div className="ny-now"><time>{time(now.toISOString())}</time><i/></div>
  return <div className="cal-list">
    {items.map((item,index) => {
      const [start, end] = timeLabel(item, {day, time}).split(' – ')
      return <Fragment key={item.kind + item.id}>{index === next && marker}
      <article data-kind={item.kind} data-past={!!now && !item.allDay && Date.parse(item.end || item.start!) < +now}>
        <button disabled={frozen} className="cal-item" onClick={() => open(item)}>
          <time className={item.allDay ? 'cal-whole' : undefined} dateTime={item.start}><b>{start}</b>{end}</time>
          <span>
            <strong className={item.done ? 'checked' : undefined}>{item.title}</strong>
            <small>{kindLabel[item.kind]}{item.done ? ' · Inaktiv' : item.block ? ' · Zeit ändern' : item.source === 'ics' ? ' · ICS' : ''}</small>
          </span>
        </button>
        {item.kind === 'task' && !item.done
          ? <button className="icon bare" aria-label={'Zeit planen für ' + item.title} disabled={frozen} onClick={() => schedule(item.id)}><Clock3 size={18}/></button>
          : <ChevronRight className="cal-disclosure" size={16} aria-hidden/>}
      </article></Fragment>
    })}
    {next === -1 && marker}
  </div>
}

type DateGridProps = Times & {
  today: string
  period: Period
  dates: CalendarDate[]
  select: (day: string) => void
  page: (delta: number) => void
}

const weekdays = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const tickHours = [0, 6, 12, 18, 24]

function WeekTrack({ value, items, time }: CalendarDate & Pick<Times,'time'>) {
  return <span aria-hidden className="cal-track">
    {items.filter(item => !item.allDay).map(item => {
      const {start, end} = weekRange(item, value, time)
      return <i key={item.kind + item.id} data-kind={item.kind}
        style={{top:start / 14.4 + '%', height:(end - start) / 14.4 + '%'}}/>
    })}
    {items.some(item => item.allDay) && <i className="cal-allday-line"/>}
  </span>
}

export function useCalendarSwipe(page: (delta: number) => void) {
  const swipe = useRef<{x: number; y: number} | null>(null)
  function start(event: TouchEvent) {
    const point = event.touches[0]
    swipe.current = event.touches.length === 1 ? {x:point.clientX, y:point.clientY} : null
  }
  function finish(event: TouchEvent) {
    const origin = swipe.current
    swipe.current = null
    if (!origin || event.touches.length) return
    const point = event.changedTouches[0]
    const dx = point.clientX - origin.x, dy = point.clientY - origin.y
    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 2) page(dx < 0 ? 1 : -1)
  }
  return { onTouchStart:start, onTouchEnd:finish, onTouchCancel:() => { swipe.current = null } }
}

export function DateGrid({ dates, period, day, today, time, select, page }: DateGridProps) {
  const swipe = useCalendarSwipe(delta => page(period === 'agenda' ? delta * 7 : delta))
  return <section className="cal-grid" data-period={period} aria-label={period === 'month' ? 'Monatskalender' : 'Wochenkalender'}
    {...swipe}>
    {period === 'week' && <div className="cal-scale" aria-hidden>{tickHours.map(hour =>
      <span key={hour} style={{top:hour / 24 * 100 + '%'}}>{String(hour).padStart(2, '0')}</span>)}</div>}
    <div className="cal-days">
      {period !== 'agenda' && weekdays.map(name => <span aria-hidden key={name}>{name}</span>)}
      {dates.map(({ value, items },index) => <button key={value}
        aria-label={longDate(value) + ', ' + items.length + (items.length === 1 ? ' Eintrag' : ' Einträge')}
        aria-current={value === today ? 'date' : undefined}
        aria-pressed={value === day} data-outside={period === 'month' && value.slice(0,7) !== day.slice(0,7)}
        onClick={() => select(value)}>
        {period === 'agenda' && <span className="ny-weekday" aria-hidden>{weekdays[index]}</span>}
        <span className="cal-number">{Number(value.slice(-2))}</span>
        <span className="cal-dots" aria-hidden>{[...new Set(items.map(item => item.kind))].map(kind => <i key={kind} data-kind={kind}/>)}</span>
        {period === 'week' && <WeekTrack value={value} items={items} time={time}/>}
      </button>)}
    </div>
  </section>
}

export function WeekList({ dates, day, time, select }: Times & { dates: CalendarDate[]; select: (day: string) => void }) {
  return <section className="cal-week-list" aria-label="Wochenübersicht">
    {dates.map(date => date.value !== day && <button key={date.value} onClick={() => select(date.value)}>
      <span><strong>{longDate(date.value)}</strong>
        {date.items.map(item => <small key={item.kind + item.id} data-kind={item.kind}>
          {item.allDay ? 'Ganztags' : item.day < date.value ? '00:00' : time(item.start!)} · {item.title}
        </small>)}
      </span>
      <span>{date.items.length}</span><ChevronRight size={16} aria-hidden/>
    </button>)}
  </section>
}
