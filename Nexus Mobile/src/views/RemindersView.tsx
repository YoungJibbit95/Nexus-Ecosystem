import { useMemo, useRef, useState } from 'react'
import { AlarmClock, ArrowDownUp, ArrowUpRight, Bell, BellRing, Check, CheckCircle2, Link2, ChevronRight, Circle, Ellipsis, Plus, Search, Settings2, Trash2 } from 'lucide-react'
import { executeReminderCommand, type ReminderCommandResult } from '@nexus/core/reminders/reminderDomain'
import {
  createReminderFromTemplate, REMINDER_TEMPLATES, REMINDER_FILTERS, REMINDER_OVERDUE_SNOOZE_PRESETS, REMINDER_SNOOZE_PRESETS,
  type ReminderTemplateId, type ReminderFilter,
} from '@nexus/core/reminders/templates'
import { createReminderTimeEdit, resolveReminderTimeEdit } from '@nexus/core/time/reminderTimeEdit'
import { MobileSheet } from '../components/mobile/MobileViewContract'
import { NexusMarkdown } from '../components/NexusMarkdown'
import { useApp, type Reminder } from '../store/appStore'
import { openProductTarget, useProductNavigationTarget } from '../app/useProductNavigation'
import { NavigationNotice, type Navigate } from './product/MobileProductParts'
import { openMobileContext } from './product/MobileContext'
import { useOrganizer, useOrganizerClock, useSavedChoice, useShortcuts, ViewPicker } from './planning/organizer'
import { DeliverySettings } from './reminders/DeliverySettings'
import { deadlineMessage } from './tasks/taskDeadline'
import { filterLabels, groupReminders, indexReminders, reminderBuckets, repeatLabels } from './reminders/reminderModel'

const quickTimes = [[15,'+15m'],[60,'+1 h'],[180,'+3 h'],[1440,'+24 h'],[10080,'+7 T.']] as const
const labels = { standup:'Tägliche Besprechung', followup:'Nachfassen', break:'Pause', review:'Wochenrückblick' }
const examples = {
  standup:'Fortschritt, offene Fragen und nächste Schritte besprechen.',
  followup:'Rückmeldung prüfen und den nächsten Schritt planen.',
  break:'Kurz aufstehen, Wasser trinken und durchatmen.',
  review:'Offene Aufgaben und Notizen durchgehen.',
}
const time = (instant: string) => new Date(instant).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})
type ReminderEditorProps = {
  reminder?: Reminder
  template?: ReminderTemplateId
  onClose: () => void
  onSave?: (datetime:string) => void
  setView?: Navigate
  frozen?: boolean
}

function ReminderModal({reminder, template, onClose, onSave, setView, frozen}: ReminderEditorProps) {
  const {addRem, updateReminder, tasks, notes} = useApp()
  const [seed] = useState(() => template ? createReminderFromTemplate(template,new Date()) : null)
  const [title,setTitle] = useState(reminder?.title ?? (template ? labels[template] : ''))
  const [msg,setMsg] = useState(reminder?.msg ?? (template ? examples[template] : ''))
  const [repeat,setRepeat] = useState(reminder?.repeat || seed?.repeat || 'none')
  const [linkedTaskId,setLinkedTaskId] = useState(reminder?.linkedTaskId || '')
  const [linkedNoteId,setLinkedNoteId] = useState(reminder?.linkedNoteId || '')
  const [extra,setExtra] = useState(reminder?.notes || '')
  const [edit,setEdit] = useState(() => createReminderTimeEdit(reminder?.datetime || seed?.datetime))
  const [local,setLocal] = useState(edit.initialLocal)
  const [occurrence,setOccurrence] = useState('')
  const [discard,setDiscard] = useState(false)
  const [dirty,setDirty] = useState(false)
  const resolution = useMemo(() => resolveReminderTimeEdit(edit,local,occurrence), [edit,local,occurrence])
  const task = tasks.find(item => item.id === linkedTaskId)
  const note = notes.find(item => item.id === linkedNoteId)

  function setQuick(minutes: number) {
    const next = createReminderTimeEdit(new Date(Date.now() + minutes * 60000).toISOString(), edit.timeZone)
    setEdit(next)
    setOccurrence('')
    setLocal(next.initialLocal)
    setDirty(true)
  }
  function save() {
    if (frozen || !title.trim() || resolution.ok === false) return
    const fields = {
      title:title.trim(), msg, datetime:resolution.instant, repeat, notes:extra,
      linkedTaskId:linkedTaskId || undefined, linkedNoteId:linkedNoteId || undefined,
    }
    if (reminder) {
      // Changing descriptive fields must not cancel an active snooze.
      updateReminder(reminder.id, { ...fields, ...(fields.datetime !== reminder.datetime ? {snoozeUntil:undefined} : {}) })
    } else addRem(fields)
    onSave?.(resolution.instant)
    onClose()
  }

  return <MobileSheet open title={reminder ? 'Erinnerung bearbeiten' : 'Neue Erinnerung'} onClose={() => dirty ? setDiscard(true) : onClose()}
    footer={<div className="nx-organizer">
      {discard ? <div className="stack"><strong>Ungespeicherte Eingaben verwerfen?</strong><div className="foot"><button onClick={() => setDiscard(false)}>Zurück</button><button className="danger" onClick={onClose}>Verwerfen</button></div></div> :
        <div className="foot"><button className="primary" aria-label={reminder ? 'Änderungen speichern' : 'Erinnerung erstellen'} disabled={frozen || !title.trim() || !resolution.ok} onClick={save}>
          {reminder ? 'Änderungen speichern' : 'Erinnerung erstellen'}
        </button></div>}
    </div>}>
    <div className="nx-organizer stack" onChange={() => setDirty(true)}>
      <label>Titel<input data-initial-focus required value={title} onChange={event => setTitle(event.target.value)} aria-label="Erinnerungstitel" placeholder="Titel der Erinnerung"/></label>
      <label>Datum und Uhrzeit<input type="datetime-local" required value={local} onChange={event => {setLocal(event.target.value); setOccurrence('')}}/></label>
      <small>Zeit in {edit.timeZone}{reminder?.snoozeUntil && ' · Verschoben bis ' + new Date(reminder.snoozeUntil).toLocaleString('de-DE')}</small>
      {resolution.choices.length > 1 && <label>Uhrzeit bei Zeitumstellung<select aria-label="Zeit bei der Umstellung" value={resolution.selectedOccurrence} onChange={event => setOccurrence(event.target.value)}>
        <option value="">Zeitpunkt wählen</option>
        {resolution.choices.map((choice,index) => <option key={choice.instant} value={choice.instant}>{index ? 'Später' : 'Früher'} ({choice.offsetLabel})</option>)}
      </select></label>}
      {resolution.ok === false && <p role="alert">{deadlineMessage(resolution)}</p>}
      <div className="row wrap">{quickTimes.map(([minutes,label]) => <button key={minutes} onClick={() => setQuick(minutes)}>{label}</button>)}</div>
      <label>Wiederholen<select value={repeat} onChange={event => setRepeat(event.target.value as Reminder['repeat'])}>
        {Object.entries(repeatLabels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {repeat !== 'none' && <p className="hint">Wiederholung nach Weltzeit (UTC). Bei Zeitumstellung kann sich die Ortszeit ändern. Kurze Monate verwenden den letzten verfügbaren Tag.</p>}
      <label>Nachricht<textarea value={msg} onChange={event => setMsg(event.target.value)} placeholder="Woran soll Nexus dich erinnern?"/></label>
      <details><summary>Verknüpfungen · {Number(!!linkedNoteId) + Number(!!linkedTaskId)}</summary>
        <div className="stack">
          <label>Aufgabe<select value={linkedTaskId} onChange={event => setLinkedTaskId(event.target.value)}>
            <option value="">Keine</option>
            {linkedTaskId && !task && <option value={linkedTaskId}>Aufgabe fehlt</option>}
            {tasks.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select></label>
          {task && <button onClick={() => openProductTarget({kind:'task',id:task.id},setView)}>Aufgabe öffnen<ChevronRight size={17}/></button>}
          <label>Notiz<select value={linkedNoteId} onChange={event => setLinkedNoteId(event.target.value)}>
            <option value="">Keine</option>
            {linkedNoteId && !note && <option value={linkedNoteId}>Notiz fehlt</option>}
            {notes.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select></label>
          {note && <button onClick={() => openMobileContext({kind:'note',id:note.id},setView)}>Notiz öffnen<ChevronRight size={17}/></button>}
        </div>
      </details>
      <details><summary>Notizen in Markdown</summary>
        <label>Notizen<textarea value={extra} onChange={event => setExtra(event.target.value)}/></label>
        {extra && <NexusMarkdown content={extra}/>}
      </details>
    </div>
  </MobileSheet>
}

type ReminderCardProps = {
  r: Reminder
  featured?: boolean
  now: Date
  onEdit: () => void
  setView?: Navigate
  frozen?: boolean
  onFeedback?: (value: string) => void
}

function ReminderCard({r,featured,now,onEdit,setView,frozen,onFeedback}: ReminderCardProps) {
  const [expanded,setExpanded] = useState(false)
  const [postpone,setPostpone] = useState(false)
  const task = useApp(state => featured && r.linkedTaskId ? state.tasks.find(item => item.id === r.linkedTaskId) : undefined)
  const [confirm,setConfirm] = useState(false)
  const [message,setMessage] = useState('')
  const [pending,setPending] = useState(false)
  const { doneRem, snoozeRem, delRem } = useApp.getState()
  const at = r.snoozeUntil || r.datetime
  const late = !r.done && Date.parse(at) < now.getTime()
  const series = r.repeat !== 'none'
  const locked = pending || frozen
  async function run(action: () => Promise<ReminderCommandResult>) {
    if (locked) return
    setPending(true)
    setMessage('')
    try {
      const result = await action()
      if (result.ok === false) setMessage(result.message)
      else {
        setExpanded(false)
        setPostpone(false)
        if (result.skipped) onFeedback?.(result.skipped + ' verpasste Wiederholungen übersprungen.')
      }
    } catch { setMessage('Änderung nicht bestätigt. Bitte prüfe die Zustellung.') }
    finally { setPending(false) }
  }
  return <article className={featured ? 'nn-next' : undefined}>
    {featured ? <>
      <svg className="nn-wave" viewBox="0 0 220 100" fill="none" stroke="currentColor" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => <path key={i} d={`M0 ${84-i*3} C100 ${98-i*5} 126 ${-25+i*5} 220 ${15+i*4}`}/>)}
      </svg>
      <button className="nn-next-title" onClick={onEdit} disabled={locked}>
        <span><BellRing size={19}/>{time(at)}{r.snoozeUntil && ' · Verschoben'}{series && ' · ' + repeatLabels[r.repeat] + ' (UTC)'}</span>
        <strong>{r.title}</strong>
        {r.msg && <span>{r.msg}</span>}
      </button>
      {task && <button className="nn-link" disabled={locked} onClick={() => openProductTarget({kind:'task',id:task.id},setView)}>
        <Link2 size={16}/><span>{task.title}</span><ArrowUpRight size={16}/>
      </button>}
      <div className="nn-next-actions">
        <button className="primary" disabled={locked} onClick={() => void run(() => doneRem(r.id))}><Check size={18}/>Erledigt</button>
        <button aria-expanded={postpone} disabled={locked} onClick={() => {setExpanded(false); setConfirm(false); setPostpone(!postpone)}}><AlarmClock size={17}/>Später</button>
        <button aria-label={'Aktionen für ' + r.title} aria-expanded={expanded} onClick={() => {setConfirm(false); setExpanded(!expanded); setPostpone(false)}}><Ellipsis size={20}/></button>
      </div>
    </> : <div className="row">
      {r.done ? <span className="accent" style={{width:44,display:'grid',placeItems:'center'}}><CheckCircle2 size={22}/></span> :
        <button className="icon bare check" aria-label="Erinnerung erledigen" title={'Erledigen · ' + r.title} disabled={locked} onClick={() => void run(() => doneRem(r.id))}><Circle size={23}/></button>}
      <button className="identity fill" onClick={onEdit} disabled={locked}>
        <span className={r.done ? 'checked' : undefined}>{r.title}</span>
        {r.msg && <span className="sub clip">{r.msg}</span>}
        <span className={'sub' + (late ? ' danger' : '')}>{r.snoozeUntil ? 'Verschoben · ' : ''}{time(at)}{late ? ' · Überfällig' : ''}{series && ' · ' + repeatLabels[r.repeat] + ' (UTC)'}</span>
      </button>
      <button className="icon bare" aria-expanded={expanded} aria-label={'Aktionen für ' + r.title} onClick={() => {setConfirm(false); setExpanded(!expanded)}}><Ellipsis size={21}/></button>
    </div>}
    {message && <p role="alert">{message}</p>}
    {(expanded || (featured && postpone)) && <div className="stack" style={{padding:8}}>
      {!r.done && (!featured || postpone) && <>
        <h3>Später erinnern</h3>
        <div className="row wrap">{REMINDER_SNOOZE_PRESETS.map(minutes => <button key={minutes} disabled={locked} onClick={() => void run(() => snoozeRem(r.id,minutes))}>
          {minutes === 60 ? '1 Std.' : minutes + ' Min.'}
        </button>)}</div>
      </>}
      {expanded && <>
        {r.notes && <NexusMarkdown content={r.notes}/>}
        {r.linkedTaskId && <button disabled={locked} onClick={() => openProductTarget({kind:'task',id:r.linkedTaskId!},setView)}>Aufgabe öffnen</button>}
        {r.linkedNoteId && <button disabled={locked} onClick={() => openMobileContext({kind:'note',id:r.linkedNoteId!},setView)}>Notiz öffnen</button>}
        {!confirm ? <button className="danger" disabled={locked} onClick={() => setConfirm(true)}><Trash2 size={17}/>Löschen</button> :
          <div className="foot"><button onClick={() => setConfirm(false)}>Abbrechen</button><button className="danger" disabled={locked} onClick={() => delRem(r.id)}>Jetzt löschen</button></div>}
        {series && !r.done && <details className="series-actions">
        <summary>Serie verwalten</summary>
        <button disabled={locked} className="danger" onClick={() => void run(() => executeReminderCommand('mobile',{kind:'stop',id:r.id}))}>Serie beenden</button>
        </details>}
      </>}
    </div>}
  </article>
}

type Edit = { id?:string; template?:ReminderTemplateId }
type Tool = 'options' | 'delivery' | null

export function RemindersView({setView}: {setView?: Navigate} = {}) {
  const {generation} = useOrganizer()
  return <ReminderList key={generation} setView={setView}/>
}

function ReminderList({setView}: {setView?: Navigate}) {
  const {active,frozen} = useOrganizer()
  const reminders = useApp(state => state.reminders)
  const now = useOrganizerClock(active)
  const [query,setQuery] = useState('')
  const [searchOpen,setSearchOpen] = useState(false)
  const [filter,setFilter] = useSavedChoice('nx-mobile-reminders-filter-v1',REMINDER_FILTERS,'upcoming')
  const [limit,setLimit] = useState(35)
  const [sort,setSort] = useState<'default' | 'first' | 'last'>('default')
  const [editing,setEditing] = useState<Edit | null>(null)
  const [tool,setTool] = useState<Tool>(null)
  const [busy,setBusy] = useState(false)
  const [confirm,setConfirm] = useState(false)
  const [message,setMessage] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const index = useMemo(() => indexReminders(reminders), [reminders])
  const buckets = useMemo(() => reminderBuckets(index,+now), [index,now])
  const rows = useMemo(() => {
    const value = query.trim().toLocaleLowerCase()
    const selected = value ? buckets[filter].filter(row => row.search.includes(value)) : buckets[filter]
    const reverse = sort !== 'default' && (sort === 'last') !== (filter === 'done')
    return reverse ? [...selected].reverse() : selected
  }, [query,buckets,filter,sort])
  const grouped = useMemo(() => groupReminders(rows.slice(0,limit),now), [rows,limit,now])
  const edited = editing?.id ? reminders.find(item => item.id === editing.id) : undefined
  const locked = frozen || busy
  const navigationMessage = useProductNavigationTarget('reminder', target => {
    if (useApp.getState().reminders.filter(item => item.id === target.id).length !== 1) return false
    setTool(null)
    setEditing({id:target.id})
    return true
  })
  function create(template?:ReminderTemplateId) {
    setTool(null)
    setEditing({template})
  }
  function choose(id:ReminderFilter) {
    setFilter(id)
    setLimit(35)
  }
  useShortcuts(active && !locked && !tool && !editing, key => {
    if (key === 'n') create()
    const value = REMINDER_FILTERS[Number(key) - 1]
    if (value) choose(value)
    if (key === 'f') {setSearchOpen(true); requestAnimationFrame(() => search.current?.focus())}
  })
  async function snoozeAll(minutes:number) {
    if (locked) return
    setBusy(true)
    try {
      for (const {reminder} of buckets.overdue) {
        const result = await useApp.getState().snoozeRem(reminder.id,minutes)
        if (result.ok === false) {setMessage(result.message); return}
      }
      setMessage(buckets.overdue.length + ' Erinnerungen verschoben.')
      choose('upcoming')
    } catch {setMessage('Nicht alle Erinnerungen konnten verschoben werden.')}
    finally {setBusy(false); setTool(null)}
  }
  return <div className="nx-organizer screen custom-scrollbar nn-reminders">
    <header className="organizer-bar">
      <ViewPicker title="Erinnerungen" detail={filterLabels[filter] + ' · ' + rows.length}>
        <select aria-label="Erinnerungen filtern" value={filter} onChange={event => choose(event.target.value as ReminderFilter)}>
          {REMINDER_FILTERS.map(id => <option key={id} value={id}>{filterLabels[id]} ({buckets[id].length})</option>)}
        </select>
      </ViewPicker>
      <button className="icon" aria-label="Erinnerungen durchsuchen" aria-expanded={searchOpen} onClick={() => {setQuery(''); setSearchOpen(!searchOpen); if (!searchOpen) requestAnimationFrame(() => search.current?.focus())}}><Search size={20}/></button>
      <button className="icon" aria-label="Erinnerungsmenü" onClick={() => {setConfirm(false); setTool('options')}}><Ellipsis size={22}/></button>
      <button className="icon primary" aria-label="Neue Erinnerung" disabled={locked} onClick={() => create()}><Plus size={22}/></button>
    </header>
    <div className="nn-tabs" role="group" aria-label="Erinnerungsstatus">
      {(['upcoming','done'] as const).map(id => <button key={id} aria-pressed={filter === id} onClick={() => choose(id)}>{filterLabels[id]}</button>)}
    </div>
    <NavigationNotice message={navigationMessage}/>
    {message && <div role="status" className="row wrap">{message}<button onClick={() => setMessage('')}>OK</button></div>}
    {searchOpen && <div className="toolbar"><input ref={search} type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Erinnerungen durchsuchen" placeholder="Titel, Nachricht oder Notiz"/></div>}
    {!query && filter === 'upcoming' && buckets.overdue.length > 0 && <button className="row spread more" onClick={() => choose('overdue')}>
      <AlarmClock className="danger" size={18}/>{buckets.overdue.length} überfällig<ChevronRight size={18}/>
    </button>}
    {grouped.map(([label,items], groupIndex) => {
      const first = groupIndex === 0 && (filter === 'upcoming' || filter === 'soon') && sort !== 'last'
      const rest = first ? items.slice(1) : items
      const card = (item: Reminder, featured = false) => <ReminderCard key={item.id} r={item} featured={featured} now={now} setView={setView} frozen={locked}
        onFeedback={setMessage} onEdit={() => setEditing({id:item.id})}/>
      return <section key={label} className="group">
        <header><h3>{label}</h3>
          {groupIndex === 0 && <label className="nn-sort"><ArrowDownUp size={16}/>{sort === 'default' ? 'Sortieren' : sort === 'first' ? 'Früheste' : 'Späteste'}
            <select aria-label="Erinnerungen sortieren" value={sort} onChange={event => {setLimit(35); setSort(event.target.value as typeof sort)}}>
              <option value="default">Standard</option><option value="first">Früheste zuerst</option><option value="last">Späteste zuerst</option>
            </select>
          </label>}
        </header>
        {first && card(items[0], true)}
        {!!rest.length && <div className="paper list">{rest.map(item => card(item))}</div>}
      </section>
    })}
    {rows.length > limit && <button className="more" onClick={() => setLimit(limit + 35)}>Weitere Erinnerungen</button>}
    {!rows.length && <div className="empty">
      <Bell size={34}/>
      <h3>{!reminders.length ? 'Noch keine Erinnerungen' : 'Keine Erinnerungen in dieser Ansicht'}</h3>
      {reminders.length > 0 && <button onClick={() => {choose('all'); setQuery('')}}>Alle anzeigen</button>}
      <button className="primary" onClick={() => create()} disabled={locked}><Plus size={18}/>Erinnerung erstellen</button>
    </div>}
    {editing && (!editing.id || edited) && <ReminderModal key={editing.id || 'new'} reminder={edited} template={editing.template} setView={setView} onClose={() => setEditing(null)} frozen={locked}
      onSave={datetime => {setQuery(''); choose(edited?.done ? 'done' : Date.parse(datetime) < Date.now() ? 'overdue' : 'upcoming')}}/>}
    <MobileSheet open={!!tool} title={tool === 'delivery' ? 'Zustellung & Ruhezeiten' : 'Erinnerungsmenü'} onClose={() => setTool(null)}>
      <div className="nx-organizer stack">
        {tool === 'delivery' && <DeliverySettings frozen={locked}/>}
        {tool === 'options' && <>
          <button onClick={() => setTool('delivery')}><Settings2 size={20}/>Zustellung und Ruhezeiten</button>
          <h3>Vorlagen</h3>
          <div className="pair">{REMINDER_TEMPLATES.map(template => <button key={template.id} disabled={locked} onClick={() => create(template.id)}>{labels[template.id]}</button>)}</div>
          {buckets.overdue.length > 0 && <>
            <h3>Alle überfälligen verschieben ({buckets.overdue.length})</h3>
            <div className="row wrap">{REMINDER_OVERDUE_SNOOZE_PRESETS.map(minutes => <button key={minutes} disabled={locked} onClick={() => void snoozeAll(minutes)}>{minutes < 60 ? minutes + ' Min.' : minutes / 60 + ' Std.'}</button>)}</div>
          </>}
          {buckets.done.length > 0 && (!confirm ? <button className="danger" disabled={locked} onClick={() => setConfirm(true)}><Trash2 size={17}/>Erledigte löschen</button> : <>
            <p>Alle {buckets.done.length} erledigten Erinnerungen löschen? Auch durch Filter ausgeblendete Einträge werden entfernt.</p>
            <div className="foot"><button onClick={() => setConfirm(false)}>Abbrechen</button><button className="danger" disabled={locked} onClick={() => {
              useApp.setState(state => ({reminders:state.reminders.filter(item => !item.done)}))
              setTool(null)
              choose('upcoming')
            }}>Jetzt löschen</button></div>
          </>)}
        </>}
      </div>
    </MobileSheet>
  </div>
}
