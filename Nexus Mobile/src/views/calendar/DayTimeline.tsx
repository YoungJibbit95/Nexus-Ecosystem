import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { planningDayHorizon } from '@nexus/core/planning/planningTime'
import { hourPixels, kindLabel, layoutDay, longDate, type CalendarEntry } from './calendarModel'
import { timeLabel, useCalendarSwipe } from './CalendarOverview'

type Props = {
  day: string
  zone: string
  time: (value: string) => string
  clock: Date
  jump: { instant?: string }
  page: (delta: number) => void
  items: CalendarEntry[]
  ready: boolean
  disabled: boolean
  open: (item: CalendarEntry) => void
  overview: (items: CalendarEntry[]) => void
  create: (start: string) => void
  children: ReactNode
}

const top = (minute: number) => minute * hourPixels / 60

export function DayTimeline({ day, zone, time, clock, jump, page, items, ready, disabled, open, overview, create, children }: Props) {
  const swipe = useCalendarSwipe(page)
  const scroller = useRef<HTMLDivElement>(null)
  const layout = useMemo(() => {
    try { return layoutDay(items, planningDayHorizon(day, zone)) }
    catch { return null }
  }, [items, day, zone])
  const minute = layout ? (clock.getTime() - layout.start) / 60000 : -1
  const isToday = !!layout && minute >= 0 && minute < layout.minutes
  const allDay = items.filter(item => item.allDay)
  const hours = useMemo(() => layout ? Array.from({length:Math.ceil(layout.minutes / 60)}, (_, index) =>
    time(new Date(layout.start + index * 3600000).toISOString())) : [], [layout, time])
  // A clock refresh or an edit must not pull the user away from a manually scrolled hour.
  useLayoutEffect(() => {
    const node = scroller.current
    if (!node || !layout || !ready) return
    const focus = jump.instant ? (Date.parse(jump.instant) - layout.start) / 60000
      : isToday ? minute : (layout.groups[0]?.start ?? 9 * 60)
    node.scrollTop = Math.max(0, top(focus) - node.clientHeight * .3)
  }, [day, zone, jump, ready])
  if (!layout) return <p role="alert">Dieser Tag ist in der gewählten Zeitzone nicht verfügbar.</p>
  return <section className="cal-day" aria-label="Tagesverlauf">
    <header>
      <h3 aria-live="polite">{longDate(day)}</h3>
      {items.length > 0 && <button className="bare" onClick={() => overview(items)}>
        {items.length} {items.length === 1 ? 'Eintrag' : 'Einträge'}<ChevronRight size={15}/>
      </button>}
    </header>
    {allDay.length > 0 && <button className="cal-all-day" onClick={() => overview(allDay)}>
      <small>Ganztags</small><span data-kind={allDay[0].kind}>{allDay[0].title}</span>
      {allDay.length > 1 && <b>+{allDay.length - 1}</b>}<ChevronRight size={15}/>
    </button>}
    <div className="cal-time-scroll custom-scrollbar" ref={scroller} {...swipe}>
      <div className="cal-time-board" style={{height:top(layout.minutes)}}>
        {hours.map((label, index) => {
          const repeated = hours.indexOf(label) !== hours.lastIndexOf(label)
          const suffix = repeated ? hours.indexOf(label) === index ? 'a' : 'b' : ''
          return <button className="nx-motion-managed cal-hour" key={index} aria-label={'Termin um ' + label + suffix + ' planen'}
            style={{top:index * hourPixels, height:hourPixels}} disabled={disabled}
            onClick={() => create(day + 'T' + label)}>
            <span>{label}{suffix}</span>
          </button>
        })}
        <div className="cal-lanes">
          {layout.groups.map(group => group.columns > 2
            ? <button className="nx-motion-managed cal-slot cal-overlap" key={group.start}
                style={{top:top(group.start), height:top(group.end - group.start) - 2}}
                onClick={() => overview(group.slots.map(slot => slot.entry))}>
                <strong>{group.slots.length} Einträge anzeigen</strong>
                <span>{group.slots.map(slot => slot.entry.title).join(' · ')}</span>
              </button>
            : group.slots.map(({entry, minute, height, lane}) => {
              const label = timeLabel(entry, {day, time})
              return <button key={entry.kind + entry.id} className="nx-motion-managed cal-slot" data-kind={entry.kind}
                disabled={disabled} onClick={() => open(entry)}
                aria-label={kindLabel[entry.kind] + ' · ' + entry.title + ', ' + label}
                style={{top:top(minute), height:height - 2, left:100 * lane / group.columns + '%', width:'calc(' + 100 / group.columns + '% - 3px)'}}>
                <strong className={entry.done ? 'checked' : undefined}>{entry.title}</strong>
                <span>{label}{group.columns === 1 && ' · ' + kindLabel[entry.kind]}</span>
              </button>
            }))}
        </div>
        {isToday && <div className="cal-now" style={{top:top(minute)}}><time dateTime={clock.toISOString()}>{time(clock.toISOString())}</time></div>}
      </div>
      {children}
    </div>
  </section>
}
