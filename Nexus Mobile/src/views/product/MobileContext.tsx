import React, { useMemo, useState, useSyncExternalStore } from 'react'
import { AlarmClock, ArrowUpRight, CheckCircle2, FileText, Network } from 'lucide-react'
import { activeContextUsage, readContextRelations, type ContextLink, type ContextUsage } from '@nexus/core/planning/contextRelations'
import { entityIdentity, type EntityCatalog } from '@nexus/core/planning/entityLinks'
import type { TaskRecord } from '@nexus/core/planning/domain'
import { requestEntityNavigation, type EntityNavigationTarget } from '@nexus/core/planning/entityNavigation'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { usePlanning } from '../../store/planningStore'
import { useApp } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { openProductTarget } from '../../app/useProductNavigation'
import { TaskLinkPicker } from '../context/TaskLinkPicker'
import { contextTargets, noteReminders } from '../context/contextTargets'
import { MobileProductFrame, planTask, type Navigate } from './MobileProductParts'
import '../context/mobileContext.css'

let cached: { tasks: unknown; notes: unknown; canvases: unknown; result: ReturnType<typeof readContextRelations> } | undefined
export function selectMobileContext(tasks: unknown, notes: unknown, canvases: unknown) {
  if (!cached || cached.tasks !== tasks || cached.notes !== notes || cached.canvases !== canvases) {
    cached = { tasks, notes, canvases, result: readContextRelations(tasks as TaskRecord[], { notes, canvases } as EntityCatalog) }
  }
  return cached.result
}
function useContext() {
  const tasks = useApp(state => state.tasks)
  const notes = useApp(state => state.notes)
  const canvases = useCanvas(state => state.canvases)
  return useMemo(() => selectMobileContext(tasks, notes, canvases), [tasks, notes, canvases])
}

export function openMobileContext(ref: EntityNavigationTarget, navigate: Navigate) {
  if (!navigate || workspaceOperation.isActive()) return
  requestEntityNavigation('mobile', ref)
  navigate(ref.kind === 'note' ? 'notes' : 'canvas')
}

function LinkRow({ link, navigate }: { link: ContextLink; navigate: Navigate }) {
  const Icon = link.kind === 'note' ? FileText : Network
  const label = link.kind === 'note' ? 'Notiz' : link.canvasTitle ? 'Canvas · ' + link.canvasTitle : 'Canvas-Karte'
  return <li data-context-state={link.state}>
    {link.state === 'resolved' && link.ref ?
      <button type="button" className="nc-target" disabled={!navigate} aria-label={'Kontext öffnen: ' + link.title}
        onClick={() => openMobileContext(link.ref!, navigate)}>
        <Icon size={18}/><span><small>{label}</small><strong>{link.title}</strong>
          {link.summary && <small className="nc-excerpt">{link.summary}</small>}</span><ArrowUpRight size={17}/>
      </button> :
      <p><strong>{link.title}</strong><br/>{link.state === 'ambiguous'
        ? 'Mehrdeutige Verknüpfung. Wähle das passende Ziel unter „Verknüpfungen verwalten“.'
        : 'Das verknüpfte Ziel fehlt. Die Referenz bleibt erhalten.'}</p>}
  </li>
}

export function MobileTaskContext({ taskId, navigate }: { taskId: string; navigate: Navigate }) {
  const { model, error } = useContext()
  const [manage, setManage] = useState(false)
  const operation = useSyncExternalStore(workspaceOperation.subscribe, workspaceOperation.getSnapshot)
  const links = model?.byTask.get(taskId)
  const done = useApp(state => state.tasks.find(item => item.id === taskId)?.status === 'done')
  return <MobileProductFrame className="nc-links">
    <fieldset disabled={operation.kind !== 'idle'}>
      <h3>Kontext & Zeit</h3>
      {error ? <p role="alert">{error}</p> : !links ? <p role="status">Die Aufgabe ist nicht mehr verfügbar.</p> : <>
        {!done && <button type="button" onClick={() => planTask(taskId, navigate)} disabled={!navigate}>Zeit für diese Aufgabe planen</button>}
        {!links.length ? <p>Noch kein Kontext verknüpft.</p> : <ul>
          {links.map(link => <LinkRow key={link.key} link={link} navigate={navigate} />)}
        </ul>}
        <details onToggle={event => setManage(event.currentTarget.open)}>
          <summary>Verknüpfungen verwalten</summary>
          {manage && <TaskLinkPicker key={taskId} taskId={taskId} links={links} />}
        </details>
      </>}
    </fieldset>
  </MobileProductFrame>
}

function UsageList({ tasks, navigate }: { tasks: ContextUsage[]; navigate: Navigate }) {
  const { blocks } = usePlanning()
  const labels = useMemo(() => {
    const next = new Map<string,typeof blocks[number]>()
    for (const block of blocks) {
      if (block.state !== 'active' || Date.parse(block.end) <= Date.now()) continue
      const first = next.get(block.taskId)
      if (!first || Date.parse(first.start) > Date.parse(block.start)) next.set(block.taskId,block)
    }
    const time = new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit'})
    const date = new Intl.DateTimeFormat('de-DE',{day:'numeric',month:'short'})
    const today = date.format(new Date())
    return new Map(tasks.map(task => {
      const row = next.get(task.id)
      if (!row || task.status === 'done') return [task.id,task.status === 'done' ? 'Erledigt' : task.status === 'doing' ? 'In Arbeit' : 'Offen']
      const day = date.format(new Date(row.start))
      return [task.id,'Aufgabe · ' + (day === today ? 'Heute' : day) + ', ' + time.format(new Date(row.start)) + '–' + time.format(new Date(row.end))]
    }))
  }, [tasks,blocks])
  return <ul>{tasks.map(task => <li key={task.id}>
    <button className="nc-target" type="button" disabled={!navigate} aria-label={'Aufgabe öffnen: ' + task.title}
      onClick={() => openProductTarget({ kind: 'task', id: task.id }, navigate)}>
      <CheckCircle2 size={18}/><span>{task.title}<small>{labels.get(task.id)}</small></span><ArrowUpRight size={17}/>
    </button>
  </li>)}</ul>
}

export function MobileContextUsage({ target, navigate, inline = false, hideEmpty = false }: {
  target: EntityNavigationTarget; navigate: Navigate; inline?: boolean; hideEmpty?: boolean
}) {
  const { model, error } = useContext()
  const [open, setOpen] = useState(false)
  const operation = useSyncExternalStore(workspaceOperation.subscribe, workspaceOperation.getSnapshot)
  const all = (target.kind === 'canvas' ? model?.byCanvas.get(target.id) : model?.byEntity.get(entityIdentity(target))) || []
  const usage = activeContextUsage(all)
  const completed = all.length - usage.length
  const title = 'Verwendet von ' + usage.length + (usage.length === 1 ? ' offener Aufgabe' : ' offenen Aufgaben')
  const content = error ? <p role="alert">{error}</p> : <fieldset disabled={operation.kind !== 'idle'}>
    {!all.length && <p>Derzeit mit keiner Aufgabe verknüpft.</p>}
    <UsageList tasks={usage} navigate={navigate} />
    {completed > 0 && <details>
      <summary>{completed === 1 ? '1 erledigte Aufgabe' : completed + ' erledigte Aufgaben'}</summary>
      <UsageList tasks={all.filter(task => task.status === 'done')} navigate={navigate} />
    </details>}
  </fieldset>
  if (inline) return <MobileProductFrame className="nc-links"><h3>Aufgaben · {all.length}</h3>{content}</MobileProductFrame>
  // Notes also expose all relations in their contents sheet. Avoid taking a
  // row from the editor when there are no task backlinks.
  if (hideEmpty && !all.length && !error) return null
  if (hideEmpty && !error && all.length === 1 && usage.length === 1)
    return <MobileProductFrame className="nx-mobile-context nc-links ny-note-link">
      <fieldset disabled={operation.kind !== 'idle'}><UsageList tasks={usage} navigate={navigate}/></fieldset>
    </MobileProductFrame>
  return <MobileProductFrame className="nx-mobile-context nc-links">
    <details data-context-usage onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{error ? 'Kontext nicht verfügbar' : title}</summary>
      {open && content}
    </details>
  </MobileProductFrame>
}

// Only mounted inside the note's contents sheet. These references belong to
// reminders and Canvas cards, not the planning service's task-link index.
export function NoteBacklinks({ id, navigate }: { id: string; navigate: Navigate }) {
  const reminders = useApp(state => state.reminders)
  const canvases = useCanvas(state => state.canvases)
  const operation = useSyncExternalStore(workspaceOperation.subscribe, workspaceOperation.getSnapshot)
  const linked = useMemo(() => noteReminders(reminders, id), [reminders, id])
  const cards = useMemo(() => contextTargets([], canvases, id), [canvases, id])
  const disabled = !navigate || operation.kind !== 'idle'
  return <>
    <MobileContextUsage inline target={{ kind: 'note', id }} navigate={navigate} />
    {!!(linked.length || cards.length) && <MobileProductFrame className="nc-links">
      {linked.length > 0 && <h3>Erinnerungen · {linked.length}</h3>}
      {linked.map(reminder => <button type="button" disabled={disabled} key={reminder.id} className="nc-target"
        onClick={() => openProductTarget({ kind: 'reminder', id: reminder.id }, navigate)}>
        <AlarmClock size={18}/><span>{reminder.title}
          <small>{reminder.done ? 'Erledigt' : new Date(reminder.snoozeUntil || reminder.datetime).toLocaleString('de-DE')}</small>
        </span><ArrowUpRight size={17}/>
      </button>)}
      {cards.length > 0 && <h3>Canvas-Karten · {cards.length}</h3>}
      {cards.map(({ ref, title, detail }) => <button type="button" disabled={disabled} key={entityIdentity(ref)} className="nc-target"
        onClick={() => openMobileContext(ref, navigate)}>
        <Network size={18}/><span>{title}<small>{detail}</small></span><ArrowUpRight size={17}/>
      </button>)}
    </MobileProductFrame>}
  </>
}
