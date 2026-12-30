import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarCheck, CalendarClock, CheckCircle, Info, Pencil, TriangleAlert } from 'lucide-react'
import { planningIssues, taskRevision, type PlanningDocument, type PlanningIssue, type TaskRecord } from '@nexus/core/planning/domain'
import { resolvePlanningLocal } from '@nexus/core/planning/planningTime'
import { planningCommands } from '../../store/planningStore'
import { dateLabel } from '../calendar/calendarModel'

type Inputs = {
  tasks: TaskRecord[], planning: PlanningDocument, taskId?: string, blockId?: string,
  start: string, zone: string, disabled: boolean, onReview(open: boolean): void, onSaved(date: string): void
}
type Span = { start: number, end: number, title: string }
const hints: Record<PlanningIssue['code'],string> = {
  'unknown-coverage': 'Kalender unvollständig. Ob diese Zeit frei ist, lässt sich nicht bestätigen.',
  'outside-availability': 'Die Zeit liegt außerhalb deiner Arbeitszeiten.',
  blocked: 'Diese Aufgabe ist blockiert.', dependency: 'Eine Voraussetzung ist noch offen oder fehlt.',
  deadline: 'Die Frist ist überschritten oder nicht eindeutig.', 'unresolved-task': 'Die zugehörige Aufgabe fehlt.',
  overlap: 'Diese Zeit überschneidet sich mit einem anderen Eintrag.',
}

function Collision({ current, other, label }: { current: Span, other: Span, label(value:number): string }) {
  const start = Math.max(other.start,current.start), end = Math.min(other.end,current.end)
  const left = Math.min(other.start,current.start), right = Math.max(other.end,current.end)
  const minutes = Math.ceil((end - start)/60000)
  const pos = (ms:number) => (ms - left) * 100 / (right - left) + '%'
  const box = (from:number,to:number) => ({ left:pos(from), width:(to - from) / (right - left) * 100 + '%' })
  return <section className="ny-overlap">
    <strong><TriangleAlert size={19}/>{minutes} {minutes === 1 ? 'Minute' : 'Minuten'} Überschneidung</strong>
    <p>„{other.title}“ ist bereits von {label(other.start)} bis {label(other.end)} eingeplant.</p>
    <div className="ny-track" aria-hidden>
      <div>{[...new Set([left,start,end,right])].filter((t,index,ticks) =>
        !index || t === right || (t - ticks[index-1] > (right-left)*.21 && right-t > (right-left)*.21)
      ).map(t => <time key={t} style={{left:pos(t)}}>{label(t)}</time>)}</div>
      <span style={box(other.start,other.end)}>{other.title}</span>
      <span style={box(current.start,current.end)}>{current.title}</span>
      <i style={box(start,end)}/>
    </div>
  </section>
}

export function FocusEditor({tasks,planning,taskId,blockId,start,zone,disabled,onReview,onSaved}: Inputs) {
  const block = blockId ? planning.blocks.find(row => row.id === blockId && row.state === 'active') : undefined
  const [selected, select] = useState(taskId || '')
  const task = tasks.find(item => item.id === selected && item.status !== 'done')
  const [day, changeDay] = useState(start.slice(0,10))
  const [clock, changeClock] = useState(start.slice(11,16))
  const [fold, chooseFold] = useState('')
  const [duration, changeDuration] = useState(() => String(block ? (Date.parse(block.end)-Date.parse(block.start))/60000 :
    task?.durationMinutes ?? planning.durations[selected] ?? ''))
  const [accepted, accept] = useState('')
  const [review, showReview] = useState('')
  const [error,setError] = useState('')
  const [pending,setPending] = useState(false)
  const saving = useRef(false)
  const resolution = useMemo(() => resolvePlanningLocal(day + 'T' + clock,zone,fold), [day,clock,zone,fold])
  const minutes = Number(duration)
  const valid = resolution.ok && Number.isInteger(minutes) && minutes > 0 && minutes <= 10080
  const from = resolution.ok ? Date.parse(resolution.instant) : NaN
  const to = from + minutes * 60000
  const range = useMemo(() => valid && task ? planningIssues({ tasks, planning },
    { start:new Date(from).toISOString(), end:new Date(to).toISOString() },zone,task,blockId) : [],
    [valid,task,tasks,planning,from,to,zone,blockId])
  const conflicts = range.filter(issue => issue.code === 'overlap')
  const expected = { generation:planning.generation, revision:planning.revision, taskRevision:task && taskRevision(task) }
  const signature = JSON.stringify([selected,blockId,expected,zone,day,clock,fold,duration,range])
  const key = useMemo(() => crypto.randomUUID(), [signature])
  const reviewing = review === signature && conflicts.length > 0
  useEffect(() => { onReview(reviewing) }, [reviewing,onReview])
  const format = useMemo(() => new Intl.DateTimeFormat('de-DE',{ timeZone:zone, hour:'2-digit', minute:'2-digit' }), [zone])
  const label = (value:number) => format.format(value)
  const endDate = useMemo(() => new Intl.DateTimeFormat('sv-SE',{ timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit' }), [zone])
  const period = valid ? label(from) + '–' + (endDate.format(to) !== day ? dateLabel(endDate.format(to), {day:'numeric',month:'short'}) + ' ' : '') + label(to) + ' Uhr' : ''
  const canSave = !disabled && !pending && task && valid && (!blockId || block?.taskId === selected)
  const confirmed = accepted === signature
  const requiresReview = conflicts.length > 0 && !reviewing
  function back() { showReview(''); accept(''); setError('') }
  async function submit() {
    if (!canSave || !resolution.ok || saving.current) return
    if (requiresReview) { showReview(signature); return }
    if (reviewing && !confirmed) { back(); return }
    if (range.length && !confirmed) return
    saving.current = true
    setPending(true)
    setError('')
    try {
      const base = { key, expected, start:resolution.instant, timeZone:zone, keepConflict:confirmed }
      const result = await planningCommands.execute(blockId ? { ...base, kind:'move-block', blockId } :
        { ...base, kind:'schedule-task', taskId:selected, durationMinutes:minutes })
      if (result.ok) onSaved(day)
      else { back(); setError('Die Planung hat sich geändert oder konnte nicht gespeichert werden. Prüfe Zeit und Aufgabe erneut.') }
    } catch { setError('Speichern nicht bestätigt. Bitte prüfe die Agenda.') }
    finally { setPending(false); saving.current = false }
  }
  return <form className="ny-planner stack" onSubmit={event => {event.preventDefault(); void submit()}}>
    <fieldset className="stack" disabled={pending || disabled}>
      {reviewing && task ? <button className="ny-target" type="button" onClick={back}>
        <Pencil size={19}/><span>{task.title}<small>{dateLabel(day,{day:'numeric',month:'short'})} · {period} · {zone}</small></span>
      </button> : <>
        <label className="ny-target"><CheckCircle size={21}/><span>{task?.title || 'Aufgabe wählen'}
          <small>{blockId ? 'Fokuszeit verschieben' : 'Aufgabe'}{task?.deadline && Number.isFinite(Date.parse(task.deadline)) &&
            ' · Frist ' + (task.deadline.length === 10 ? dateLabel(task.deadline,{day:'numeric',month:'long'}) :
              new Date(task.deadline).toLocaleString('de-DE',{ timeZone:zone, day:'numeric', month:'short',hour:'2-digit',minute:'2-digit' }))}</small></span>
          <select aria-label="Aufgabe" disabled={!!blockId} value={selected} onChange={event => {
            const id = event.target.value
            select(id); changeDuration(String(tasks.find(item => item.id === id)?.durationMinutes ?? planning.durations[id] ?? '')); back()
          }}>
            <option value="">Aufgabe wählen</option>
            {tasks.filter(item => item.status !== 'done').map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <label>Tag<input type="date" min="0001-01-01" max="9999-12-31" required value={day}
          onChange={event => { changeDay(event.target.value); chooseFold(''); back() }}/></label>
        <div className="pair">
          <label>Beginn<input type="time" required value={clock} onChange={event => {changeClock(event.target.value); chooseFold(''); back()}}/></label>
          <label>Dauer in Minuten<input type="number" inputMode="numeric" min={1} max={10080} required value={duration} readOnly={!!blockId}
            onChange={event => {changeDuration(event.target.value); back()}}/></label>
        </div>
        {resolution.choices.length > 1 && <label>Zeit bei der Umstellung<select required value={fold} onChange={event => { chooseFold(event.target.value); back() }}>
          <option value="">Zeitpunkt wählen</option>
          {resolution.choices.map(choice => <option key={choice.instant} value={choice.instant}>{choice.offsetLabel}</option>)}
        </select></label>}
        {resolution.ok === false && <p role="alert">{resolution.message}</p>}
        <div className="row spread"><strong>{period}</strong><small>{zone}</small></div>
      </>}
      {reviewing && task && conflicts.map((issue,index) => {
        const busy = planning.events.find(row => row.id === issue.entityId) || planning.blocks.find(row => row.id === issue.entityId)
        if (!busy) return <p key={index}>{issue.message}</p>
        const title = 'taskId' in busy ? tasks.find(item => item.id === busy.taskId)?.title || 'Fokuszeit' : busy.title
        return <Collision key={index} label={label} current={{title:task.title,start:from,end:to}}
          other={{title,start:Date.parse(busy.start),end:Date.parse(busy.end)}}/>
      })}
      {range.filter(issue => issue.code !== 'overlap').map((issue,index) =>
        <div className="ny-hint" key={index}><Info size={17}/><span>{hints[issue.code]}</span></div>)}
      {!!range.length && !requiresReview && <label className="ny-confirm">
        <input type="checkbox" checked={confirmed} onChange={event => accept(event.target.checked ? signature : '')}/>
        {reviewing ? 'Trotz Überschneidung einplanen' : 'Trotzdem einplanen'} · {period}
      </label>}
      {(!task || blockId && !block) && <p role="alert">Diese Aufgabe oder Fokuszeit ist nicht mehr verfügbar.</p>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" type="submit" disabled={!canSave || (!!range.length && !conflicts.length && !confirmed)}>
        {reviewing && !confirmed ? <><CalendarClock size={18}/>Andere Zeit wählen</> : <><CalendarCheck size={18}/>{pending ? 'Speichern …' : requiresReview ? 'Überschneidung prüfen' : 'Fokuszeit speichern'}</>}
      </button>
    </fieldset>
  </form>
}
