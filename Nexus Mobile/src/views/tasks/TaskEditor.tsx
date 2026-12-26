import { useState } from 'react'
import { Bell, ChevronRight, Plus, Trash2, X } from 'lucide-react'
import type { EntityRef } from '@nexus/core/planning/entityLinks'
import { MobileSheet } from '../../components/mobile/MobileViewContract'
import { openProductTarget } from '../../app/useProductNavigation'
import { genId } from '../../lib/utils'
import { useApp, type Task } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { MobileTaskContext } from '../product/MobileContext'
import type { Navigate } from '../product/MobileProductParts'
import { deadlineChange, localDeadline, normalizeTags, priorities, statuses, templates, type ScheduledTask } from './taskModel'

type Props = {
  task?: ScheduledTask
  template?: keyof typeof templates
  onClose: () => void
  onSaved: (status: Task['status']) => void
  navigate?: Navigate
  initialStatus?: Task['status']
  frozen: boolean
}

export function TaskEditor({task,template,onClose,onSaved,navigate,initialStatus,frozen}: Props) {
  const initial = template ? templates[template] : undefined
  const [title, setTitle] = useState(task?.title ?? initial?.title ?? '')
  const [desc, setDesc] = useState(task?.desc ?? initial?.desc ?? '')
  const [status, setStatus] = useState(task?.status || initial?.status || initialStatus || 'todo')
  const [priority, setPriority] = useState(task?.priority || initial?.priority || 'mid')
  const [deadline, setDeadline] = useState(localDeadline(task?.deadline))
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
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const candidates = tasks.filter(item => item.id !== task?.id && item.title.toLocaleLowerCase().includes(dependencySearch.trim().toLocaleLowerCase()))
  function save() {
    if (frozen || !title.trim()) return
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
      ...deadlineChange(task,deadline,zone),
      ...(!task ? { linkedNoteId:linkedNoteId || undefined, linkedCanvasNodeId:entityLinks.find(ref => ref.kind === 'canvas-node')?.id, entityLinks } : {}),
    }
    if (task) store.updateTask(task.id, patch)
    else {
      store.addTask(title.trim(), status, desc, priority)
      store.updateTask(useApp.getState().tasks[0].id, patch)
    }
    onSaved(status)
  }
  function addSubtask() {
    if (!nextSubtask.trim()) return
    setSubtasks([...subtasks,{ id:genId(), title:nextSubtask.trim(), done:false }])
    setNextSubtask('')
    setDirty(true)
  }
  function followUp() {
    if (!task || frozen) return
    const at = deadline ? new Date(deadline + 'T09:00') : new Date(Date.now() + 3600000)
    useApp.getState().addRem({ title:task.title, msg:task.desc || 'Aufgabe prüfen', linkedTaskId:task.id, linkedNoteId:task.linkedNoteId, repeat:'none', datetime:at.toISOString() })
    setMessage('Erinnerung angelegt für ' + at.toLocaleString('de-DE'))
  }
  return <MobileSheet open title={task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'} onClose={() => dirty ? setDiscard(true) : onClose()}
    footer={<div className="nx-organizer">
      {discard ? <div className="stack"><strong>Ungespeicherte Eingaben verwerfen?</strong><div className="foot"><button onClick={() => setDiscard(false)}>Zurück</button><button className="danger" onClick={onClose}>Verwerfen</button></div></div> :
      <div className="foot">
        {task && <button className="danger" aria-label="Aufgabe löschen" style={{flex:'0 0 44px'}} disabled={frozen} onClick={() => setConfirmDelete(!confirmDelete)}><Trash2 size={19}/></button>}
        <button className="primary" form="nx-task-editor" disabled={frozen || !title.trim()}>{task ? 'Speichern' : 'Aufgabe erstellen'}</button>
      </div>}
      {confirmDelete && !discard && <div className="stack"><p>Aufgabe und Teilaufgaben löschen? Verknüpfte Inhalte bleiben erhalten.</p><div className="foot"><button onClick={() => setConfirmDelete(false)}>Abbrechen</button><button className="danger" disabled={frozen} onClick={() => {if (task) useApp.getState().delTask(task.id); onClose()}}>Löschen</button></div></div>}
    </div>}>
    <div className="nx-organizer stack">
      <form className="stack" id="nx-task-editor" onChange={() => setDirty(true)} onSubmit={event => {event.preventDefault(); save()}}>
        <label>Titel<input data-initial-focus aria-label="Aufgabentitel" placeholder="Task title…" required value={title} onChange={event => setTitle(event.target.value)} /></label>
        <div className="pair">
          <label>Status<select value={status} onChange={event => setStatus(event.target.value as Task['status'])}>
            {Object.entries(statuses).filter(([id]) => id !== 'done' || task?.status === 'done').map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Priorität<select value={priority} onChange={event => setPriority(event.target.value as Task['priority'])}>
            {Object.entries(priorities).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>Frist<input type="date" min="0001-01-01" max="9999-12-31" value={deadline} onChange={event => setDeadline(event.target.value)}/></label>
          <label>Dauer in Minuten<input type="number" min={1} max={10080} step={1} inputMode="numeric" placeholder="Offen" value={duration} onChange={event => setDuration(event.target.value)}/></label>
        </div>
        {deadline && <small>{task?.deadline?.includes('T') && deadline === localDeadline(task.deadline) ? 'Frist mit Uhrzeit · ' + new Date(task.deadline).toLocaleString('de-DE') : 'Bis Tagesende · ' + (task?.deadline === deadline && task.deadlineTimeZone || zone)}</small>}
        <label>Beschreibung<textarea value={desc} onChange={event => setDesc(event.target.value)} placeholder="Was ist zu tun?"/></label>
        <details><summary>Teilaufgaben · {subtasks.filter(item => item.done).length}/{subtasks.length}</summary>
          {subtasks.map(item => <div key={item.id} className="row">
            <label className="fill"><input type="checkbox" checked={item.done} onChange={() => setSubtasks(subtasks.map(row => row === item ? {...row,done:!row.done} : row))}/>{item.title}</label>
            <button type="button" className="icon bare" aria-label={'Entfernen ' + item.title} onClick={() => {setSubtasks(subtasks.filter(row => row !== item)); setDirty(true)}}><X size={18}/></button>
          </div>)}
          <div className="row"><input aria-label="Neue Teilaufgabe" placeholder="Neue Teilaufgabe" value={nextSubtask} onChange={event => setNextSubtask(event.target.value)} onKeyDown={event => {if (event.key === 'Enter' && !event.nativeEvent.isComposing) {event.preventDefault(); addSubtask()}}}/>
            <button className="icon" type="button" aria-label="Teilaufgabe hinzufügen" onClick={addSubtask}><Plus size={19}/></button>
          </div>
        </details>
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
      </form>
      {task && <>
        <details><summary>Erinnerungen · {linked.length}</summary>
          <p className="hint">Neue Erinnerung mit dem gespeicherten Titel und der Beschreibung, {deadline ? 'am Fristtag um 09:00 Uhr' : 'in einer Stunde'}.</p>
          <button className="more" disabled={frozen} onClick={followUp}><Bell size={17}/>Erinnerung anlegen</button>
          {message && <p role="status">{message}</p>}
          {linked.map(item => <button key={item.id} className="bare more spread" onClick={() => openProductTarget({kind:'reminder',id:item.id},navigate)}>{item.title}<ChevronRight size={17}/></button>)}
        </details>
        <MobileTaskContext taskId={task.id} navigate={navigate}/>
      </>}
    </div>
  </MobileSheet>
}
