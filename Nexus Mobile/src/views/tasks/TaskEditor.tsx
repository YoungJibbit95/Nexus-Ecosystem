import { useMemo, useState } from 'react'
import { createReminderTimeEdit, resolveReminderTimeEdit } from '@nexus/core/time/reminderTimeEdit'
import { Bell, CalendarPlus, ListChecks, SlidersHorizontal, Notebook, ChevronRight, Plus, Trash2, X } from 'lucide-react'
import type { EntityRef } from '@nexus/core/planning/entityLinks'
import { MobileSheet } from '../../components/mobile/MobileViewContract'
import { openProductTarget } from '../../app/useProductNavigation'
import { genId } from '../../lib/utils'
import { useApp, type Task } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { MobileTaskContext, openMobileContext } from '../product/MobileContext'
import { planTask, type Navigate } from '../product/MobileProductParts'
import { normalizeTags, priorities, statuses, templates, type ScheduledTask } from './taskModel'
import { deadlineChange, deadlineMessage, reminderInstant } from './taskDeadline'

type Props = {
  prefill?: { title: string; desc: string }
  task?: ScheduledTask
  template?: keyof typeof templates
  onClose: () => void
  onSaved: (status: Task['status']) => void
  navigate?: Navigate
  initialStatus?: Task['status']
  frozen: boolean
}

export function TaskEditor({task,prefill,template,onClose,onSaved,navigate,initialStatus,frozen}: Props) {
  const initial = template ? templates[template] : undefined
  const [title, setTitle] = useState(task?.title ?? prefill?.title ?? initial?.title ?? '')
  const [desc, setDesc] = useState(task?.desc ?? prefill?.desc ?? initial?.desc ?? '')
  const [status, setStatus] = useState(task?.status || initial?.status || initialStatus || 'todo')
  const [priority, setPriority] = useState(task?.priority || initial?.priority || 'mid')
  const [edit] = useState(() => createReminderTimeEdit(task?.deadline || ''))
  const [deadline, setDeadline] = useState(edit.initialLocal.slice(0,10) || (task?.deadline?.length === 10 ? task.deadline : ''))
  const [timed, setTimed] = useState(Boolean(edit.initialLocal))
  const [time, setTime] = useState(edit.initialLocal.slice(11))
  const [occurrence, setOccurrence] = useState('')
  const [addReminder, setAddReminder] = useState(false)
  const [duration, setDuration] = useState(String(task?.durationMinutes ?? (template === 'focus' ? templates.focus.durationMinutes : '')))
  const [notes, setNotes] = useState(task?.notes ?? '')
  const [tags, setTags] = useState((task?.tags || initial?.tags || []).join(', '))
  const [blocked, setBlocked] = useState(Boolean(task?.blocked))
  const [reason, setReason] = useState(task?.blockedReason || '')
  const [depends, setDepends] = useState(task?.dependsOnTaskIds || [])
  const [subtasks, setSubtasks] = useState(task?.subtasks || [])
  const [nextSubtask, setNextSubtask] = useState('')
  const [dependencySearch, setDependencySearch] = useState('')
  const [linkedNoteId, setLinkedNoteId] = useState('')
  const [nodeSelection, setNodeSelection] = useState('')
  const [message, setMessage] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [dirty, setDirty] = useState(false)
  const tasks = useApp(state => state.tasks)
  const reminders = useApp(state => state.reminders)
  const noteList = useApp(state => state.notes)
  const canvases = useCanvas(state => state.canvases)
  const linked = task ? reminders.filter(item => item.linkedTaskId === task.id) : []
  const zone = !timed && deadline === task?.deadline && task.deadlineTimeZone || edit.timeZone
  const point = useMemo(() => {
    if (timed) return resolveReminderTimeEdit(edit, deadline + 'T' + time, occurrence)
    if (!deadline) return null
    // A date-only deadline lasts the entire day. Only the optional reminder is at 09:00.
    return resolveReminderTimeEdit(createReminderTimeEdit('', zone), deadline + 'T09:00')
  }, [edit,deadline,time,occurrence,timed,zone])
  const change = deadlineChange(task,deadline,zone,timed ? point : null)
  const reminderAllowed = !point || point.ok
  const canSave = !frozen && !!title.trim() && change !== null && (!addReminder || reminderAllowed)
  const reminderLabel = !deadline ? 'In einer Stunde' : timed ? 'Zur Fälligkeit' : 'Am Fristtag um 09:00 Uhr · ' + zone
  const candidates = tasks.filter(item => item.id !== task?.id && item.title.toLocaleLowerCase().includes(dependencySearch.trim().toLocaleLowerCase()))
  const linkedNote = task?.linkedNoteId ? noteList.find(note => note.id === task.linkedNoteId) : undefined
  function save(schedule: boolean) {
    if (!canSave) return
    const store = useApp.getState()
    const entityLinks: EntityRef[] = []
    if (linkedNoteId) entityLinks.push({kind:'note',id:linkedNoteId})
    if (nodeSelection) {
      const [canvasId,id] = JSON.parse(nodeSelection) as [string,string]
      entityLinks.push({kind:'canvas-node',canvasId,id})
    }
    const patch: Partial<ScheduledTask> & { entityLinks?: EntityRef[] } = {
      title:title.trim(), desc, priority, status, tags: normalizeTags(tags), notes,
      blocked, blockedReason:blocked ? reason.trim() : undefined, dependsOnTaskIds:depends,
      subtasks:nextSubtask.trim() ? [...subtasks, {id:genId(),title:nextSubtask.trim(),done:false}] : subtasks,
      durationMinutes:duration ? Number(duration) : undefined,
      ...change,
      ...(!task ? { linkedNoteId:linkedNoteId || undefined, linkedCanvasNodeId:entityLinks.find(ref => ref.kind === 'canvas-node')?.id, entityLinks } : {}),
    }
    let id = task?.id
    if (task) store.updateTask(task.id, patch)
    else {
      store.addTask(title.trim(), status, desc, priority)
      const created = useApp.getState().tasks[0]
      id = created.id
      store.updateTask(created.id, patch)
      if (addReminder) followUp({ ...created, ...patch })
    }
    onSaved(status)
    if (schedule && id && status !== 'done') planTask(id, navigate)
  }
  function addSubtask() {
    if (!nextSubtask.trim()) return
    setSubtasks([...subtasks,{ id:genId(), title:nextSubtask.trim(), done:false }])
    setNextSubtask('')
    setDirty(true)
  }
  function followUp(source: Task) {
    const instant = reminderInstant(point)
    if (frozen || !instant) return
    useApp.getState().addRem({ title:source.title, msg:source.desc || 'Aufgabe prüfen', linkedTaskId:source.id, linkedNoteId:source.linkedNoteId, repeat:'none', datetime:instant })
    setMessage('Erinnerung angelegt für ' + new Date(instant).toLocaleString('de-DE'))
  }
  return <MobileSheet open title={task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'} onClose={() => dirty ? setDiscard(true) : onClose()}
    footer={<div className="nx-organizer">
      {discard ? <div className="stack"><strong>Ungespeicherte Eingaben verwerfen?</strong><div className="foot"><button onClick={() => setDiscard(false)}>Zurück</button><button className="danger" onClick={onClose}>Verwerfen</button></div></div> :
      <div className="foot">
        <button form="nx-task-editor" disabled={!canSave}>{task ? 'Speichern' : 'Erstellen'}</button>
        {navigate && status !== 'done' && <button className="primary ny-save-plan" value="schedule" form="nx-task-editor" disabled={!canSave}>
          <CalendarPlus size={17}/>Speichern &amp; planen
        </button>}
      </div>}
      {confirmDelete && !discard && <div className="stack"><p>Aufgabe und Teilaufgaben löschen? Verknüpfte Inhalte bleiben erhalten.</p><div className="foot"><button onClick={() => setConfirmDelete(false)}>Abbrechen</button><button className="danger" disabled={frozen} onClick={() => {if (task) useApp.getState().delTask(task.id); onClose()}}>Löschen</button></div></div>}
    </div>}>
    <div className="nx-organizer stack">
      <form className="stack" id="nx-task-editor" onChange={() => setDirty(true)} onSubmit={event => {event.preventDefault(); save((event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'schedule')}}>
        <label>Titel<input data-initial-focus aria-label="Aufgabentitel" placeholder="Titel der Aufgabe" required value={title} onChange={event => setTitle(event.target.value)} /></label>
        <div className="pair">
          <label>Status<select value={status} onChange={event => setStatus(event.target.value as Task['status'])}>
            {Object.entries(statuses).filter(([id]) => id !== 'done' || task?.status === 'done').map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Priorität<select value={priority} onChange={event => setPriority(event.target.value as Task['priority'])}>
            {Object.entries(priorities).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Dauer in Minuten<input type="number" min={1} max={10080} step={1} inputMode="numeric" placeholder="Offen" value={duration} onChange={event => setDuration(event.target.value)}/></label>
          <label>Frist<input type="date" min="0001-01-01" max="9999-12-31" value={deadline} onChange={event => {
            setDeadline(event.target.value)
            setOccurrence('')
            if (!event.target.value) { setTimed(false); setTime('') }
          }}/></label>
        </div>
        {deadline && <>
          <div className="pair">
            <label><input type="checkbox" checked={timed} onChange={event => {setTimed(event.target.checked); setOccurrence('')}}/>Mit Uhrzeit</label>
            {!timed && <small>Bis Tagesende · {zone}</small>}
            {timed && <label>Fällig um<input type="time" required step={60} value={time} onChange={event => {setTime(event.target.value); setOccurrence('')}}/></label>}
          </div>
          {timed && point.choices.length > 1 && <label>Zeit bei der Umstellung
            <select value={point.selectedOccurrence} onChange={event => setOccurrence(event.target.value)}>
              <option value="">Zeitpunkt wählen</option>
              {point.choices.map((choice,index) => <option key={choice.instant} value={choice.instant}>{index ? 'Später' : 'Früher'} ({choice.offsetLabel})</option>)}
            </select>
          </label>}
          {timed && <small>Ortszeit · {zone}</small>}
          {timed && point.ok === false && <p role="alert">{deadlineMessage(point)}</p>}
          {!timed && !reminderAllowed && <p role="alert">An diesem Tag lässt sich um 09:00 Uhr keine eindeutige Erinnerung anlegen.</p>}
        </>}
        {!task && <label><input type="checkbox" checked={addReminder} onChange={event => setAddReminder(event.target.checked)}/>Erinnerung anlegen · {reminderLabel}</label>}
        <label>Beschreibung<textarea rows={1} value={desc} onChange={event => setDesc(event.target.value)} placeholder="Was ist zu tun?"/></label>
        {linkedNote && <button className="ny-linked-note" type="button" disabled={!navigate || dirty}
          onClick={() => { onClose(); openMobileContext({kind:'note',id:linkedNote.id},navigate) }}>
          <Notebook size={19}/><span>{linkedNote.title || 'Ohne Titel'}<small>{dirty ? 'Zuerst Änderungen speichern' : 'Verknüpfte Notiz'}</small></span><ChevronRight size={17}/>
        </button>}
        <details><summary><ListChecks size={17}/> Teilaufgaben · {subtasks.filter(item => item.done).length}/{subtasks.length}</summary>
          {subtasks.map(item => <div key={item.id} className="row">
            <label className="fill"><input type="checkbox" checked={item.done} onChange={() => setSubtasks(subtasks.map(row => row === item ? {...row,done:!row.done} : row))}/>{item.title}</label>
            <button type="button" className="icon bare" aria-label={'Entfernen ' + item.title} onClick={() => {setSubtasks(subtasks.filter(row => row !== item)); setDirty(true)}}><X size={18}/></button>
          </div>)}
          <div className="row"><input aria-label="Neue Teilaufgabe" placeholder="Neue Teilaufgabe" value={nextSubtask} onChange={event => setNextSubtask(event.target.value)} onKeyDown={event => {if (event.key === 'Enter' && !event.nativeEvent.isComposing) {event.preventDefault(); addSubtask()}}}/>
            <button className="icon" type="button" aria-label="Teilaufgabe hinzufügen" onClick={addSubtask}><Plus size={19}/></button>
          </div>
        </details>
        <details><summary><SlidersHorizontal size={17}/> Weitere Optionen</summary>
        <details><summary>Abhängigkeiten · {depends.length}{blocked ? ' · Blockiert' : ''}</summary>
          <div className="stack">
            <label><input type="checkbox" checked={blocked} onChange={event => setBlocked(event.target.checked)}/>Manuell blockieren</label>
            {blocked && <label>Grund<input value={reason} onChange={event => setReason(event.target.value)}/></label>}
            <label>Voraussetzungen<input type="search" value={dependencySearch} onChange={event => setDependencySearch(event.target.value)} placeholder="Aufgabe suchen"/></label>
            <div style={{maxHeight:'30dvh',overflowY:'auto'}}>
              {depends.filter(id => !tasks.some(item => item.id === id)).map(id => <label key={id}><input type="checkbox" checked onChange={() => setDepends(depends.filter(value => value !== id))}/>Fehlende Aufgabe · {id}</label>)}
              {candidates.map(item => <label key={item.id}><input type="checkbox" checked={depends.includes(item.id)} onChange={event => setDepends(event.target.checked ? [...depends,item.id] : depends.filter(id => id !== item.id))}/>{item.title}</label>)}
            </div>
          </div>
        </details>
        <details><summary>Tags & Notizen</summary>
          <div className="stack"><label>Tags, mit Komma trennen<input value={tags} onChange={event => setTags(event.target.value)}/></label>
            <label>Notizen in Markdown<textarea value={notes} onChange={event => setNotes(event.target.value)}/></label></div>
        </details>
        {!task && <details><summary>Notiz oder Canvas verknüpfen</summary><div className="stack">
          <label>Notiz<select value={linkedNoteId} onChange={event => setLinkedNoteId(event.target.value)}><option value="">Keine</option>
            {noteList.map(note => <option key={note.id} value={note.id}>{note.title}</option>)}
          </select></label>
          <label>Canvas-Knoten<select value={nodeSelection} onChange={event => setNodeSelection(event.target.value)}><option value="">Keiner</option>
            {canvases.map(canvas => <optgroup key={canvas.id} label={canvas.name}>{canvas.nodes.map(node => <option key={node.id} value={JSON.stringify([canvas.id,node.id])}>{node.title || node.type}</option>)}</optgroup>)}
          </select></label>
        </div></details>}
        {task && <button className="danger" type="button" aria-label="Aufgabe löschen" disabled={frozen} onClick={() => setConfirmDelete(!confirmDelete)}><Trash2 size={18}/>Aufgabe löschen</button>}
        </details>
      </form>
      {task && <>
        <details><summary>Erinnerungen · {linked.length}</summary>
          <p className="hint">{reminderLabel} · Mit gespeichertem Titel und Beschreibung</p>
          <button className="more" disabled={frozen || !reminderAllowed} onClick={() => followUp(task)}><Bell size={17}/>Erinnerung anlegen</button>
          {message && <p role="status">{message}</p>}
          {linked.map(item => <button key={item.id} className="bare more spread" onClick={() => openProductTarget({kind:'reminder',id:item.id},navigate)}>{item.title}<ChevronRight size={17}/></button>)}
        </details>
        <MobileTaskContext taskId={task.id} navigate={navigate}/>
      </>}
    </div>
  </MobileSheet>
}
