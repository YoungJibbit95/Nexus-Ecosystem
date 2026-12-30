import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { taskEntityLabels, type EntityCatalog, type EntityRef } from './entityLinks'
import type { PlanningDocument, TaskRecord } from './domain'
import { taskTag } from './taskExcerpt'
import './taskPreview.css'

type Task = TaskRecord & {
  tags: string[]
  subtasks: { title: string; done: boolean }[]
  notes?: string
  folderId?: string | null
  color?: string
}
type Reminder = { title: string; id: string; linkedTaskId?: string; done: boolean; datetime: string; snoozeUntil?: string }
type Props = {
  id: string
  tasks: ReadonlyMap<string, Task>
  planning: Pick<PlanningDocument, 'blocks' | 'durations'>
  folders: { id: string; name: string }[]
  reminders: Reminder[]
  catalog: EntityCatalog
  renderMarkdown: (source: string) => React.ReactNode
  onEdit?: (id: string) => void
  onOpen?: (ref: EntityRef | { kind: 'reminder'; id: string }) => void
  onClose: () => void
}

// Use each client's installed react-markdown. Neither remote assets, raw tags
// nor external navigation are part of a read-only task preview.
export const previewMarkdown = {
  skipHtml: true,
  urlTransform: () => '',
  components: {
    a: ({ children }: { children?: React.ReactNode }) => <span className="tpv-anchor">{children}</span>,
    img: ({ alt }: { alt?: string }) => <span className="tpv-muted">{alt ? 'Bild · ' + alt : 'Bild'}</span>,
    table: ({ children }: { children?: React.ReactNode }) => <div className="tpv-table"><table>{children}</table></div>,
    input: ({ checked }: { checked?: boolean }) => <span aria-label={checked ? 'Erledigt' : 'Offen'}>{checked ? '☑' : '☐'}</span>,
  },
}

const state = { todo: 'Offen', doing: 'In Arbeit', done: 'Erledigt' }
const priority = { low: 'Niedrig', mid: 'Mittel', high: 'Hoch' }
function date(iso: string) {
  if (!iso) return '–'
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.split('-').reverse().join('.')
  const d = new Date(iso)
  return isNaN(+d) ? iso : d.toLocaleString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function Glyph({ icon }: { icon: 'close' | 'eye' | 'edit' | 'back' | 'open' | 'check' }) {
  const d = {
    eye: 'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12Z',
    close: 'M6 6L18 18M6 18L18 6',
    edit: 'M4 20L5 15L17 3L21 7L9 19L4 20ZM14 6L18 10',
    back: 'M20 12H4M11 5L4 12L11 19',
    open: 'M5 19L18 6M8 6H18V16',
    check: 'M5 12L10 17L19 7',
  }[icon]
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" aria-hidden><path d={d}/></svg>
}

export function TaskPreview({ id, tasks, planning, reminders, folders, catalog, renderMarkdown, onEdit, onOpen, onClose }: Props) {
  const [trail, setTrail] = useState([id])
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const task = tasks.get(trail[trail.length - 1])
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current
    if (!node) return
    node.showModal()
    return () => node.close()
  }, [])
  useLayoutEffect(() => {
    if (!task) { onClose(); return }
    if (body.current) body.current.scrollTop = 0
    body.current?.focus({ preventScroll: true })
  }, [task?.id])
  if (!task) return null

  const subtasks = task.subtasks || []
  const complete = subtasks.filter(sub => sub.done).length
  const dependencies = task.dependsOnTaskIds || []
  const waiting = dependencies.filter(dep => tasks.has(dep) && tasks.get(dep)?.status !== 'done').length
  const slots = planning.blocks.filter(block => block.taskId === task.id)
  const duration = task.durationMinutes ?? planning.durations[task.id]
  const alarms = reminders.filter(reminder => reminder.linkedTaskId === task.id)
  const links = taskEntityLabels(task, catalog)
  const folder = task.folderId && folders.find(item => item.id === task.folderId)
  const visit = (ref: EntityRef | { kind: 'reminder'; id: string }) => { onClose(); onOpen?.(ref) }
  const section = (label: string, text?: string) => text?.trim() && <section>
    <h3>{label}</h3>
    <div className="tpv-text">{text.length > 65536 ? <pre>{text}</pre> : renderMarkdown(text)}</div>
  </section>
  return <dialog ref={dialog} className="tpv" aria-labelledby={title}
    onKeyDown={event => {
      // Keep Flux and task-board shortcuts inactive while reading.
      event.stopPropagation()
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
        event.preventDefault()
        onClose()
      }
    }}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="tpv-frame">
      <div className="tpv-tools">
        {trail.length > 1 ? <button type="button" aria-label="Zurück zur vorherigen Aufgabe" onClick={() => setTrail(trail.slice(0, -1))}><Glyph icon="back"/></button> : <Glyph icon="eye"/>}
        <strong>Vorschau</strong>
        {onEdit && <button type="button" className="tpv-edit" onClick={() => { onClose(); onEdit(task.id) }}><Glyph icon="edit"/>Bearbeiten</button>}
        <button type="button" aria-label="Vorschau schließen" onClick={onClose}><Glyph icon="close"/></button>
      </div>
      <div className="tpv-body" ref={body} role="region" aria-label="Aufgabendetails" tabIndex={0}>
        <div className="tpv-title" key={task.id}>
          <div className="tpv-badges">
            <span data-tone={task.status}>{state[task.status]}</span>
            <span data-tone={task.priority}>Priorität {priority[task.priority]}</span>
            {task.deadline && <span>Frist · {date(task.deadline)}{task.deadlineTimeZone && ' · ' + task.deadlineTimeZone}</span>}
            {duration > 0 && <span>{duration} Min.</span>}
          </div>
          <h2 id={title} aria-live="polite">{task.title}</h2>
          {(task.blocked || task.blockedReason || waiting > 0) && <div className="tpv-warning">
            <strong>{task.blocked || waiting ? 'Blockiert' : 'Hinweis'}</strong>
            {waiting > 0 && ' · ' + waiting + (waiting === 1 ? ' offene Voraussetzung' : ' offene Voraussetzungen')}
            {task.blockedReason && <div>{task.blockedReason}</div>}
          </div>}
        </div>
        <div className="tpv-grid">
          <div>
            {section('Beschreibung', task.desc)}
            {subtasks.length > 0 && <section>
              <h3>Teilaufgaben <span>{complete} / {subtasks.length}</span></h3>
              <progress max={subtasks.length} value={complete} aria-label="Erledigte Teilaufgaben"/>
              <ul>{subtasks.map((sub, i) => <li key={i} className="tpv-step">
                <span data-done={sub.done} role="img" aria-label={sub.done ? 'Erledigt' : 'Offen'}>{sub.done && <Glyph icon="check"/>}</span>
                {sub.title}
              </li>)}</ul>
            </section>}
            {section('Notizen', task.notes)}
            {!task.desc?.trim() && !subtasks.length && !task.notes?.trim() && <p className="tpv-muted">Keine Beschreibung oder Notizen hinterlegt.</p>}
          </div>
          <div className="tpv-side">
            {!!dependencies.length && <section><h3>Voraussetzungen</h3>
              {dependencies.map((dep, i) => {
                const item = tasks.get(dep)
                return item && dep !== task.id ? <button key={i} type="button" onClick={() => {
                  const existing = trail.indexOf(dep)
                  setTrail(existing === -1 ? [...trail, dep] : trail.slice(0, existing + 1))
                }}><span><small data-tone={item.status}>{state[item.status]}</small>{item.title}</span><Glyph icon="open"/></button>
                  : <div className="tpv-row" key={i}>Ungültiger Verweis · {dep}</div>
              })}
            </section>}
            {!!slots.length && <section><h3>Arbeitsblöcke</h3>{slots.map(slot =>
              <div className="tpv-row" key={slot.id}><small>{slot.state === 'active' ? 'Geplant' : slot.completedAt ? 'Erledigt' : 'Inaktiv'}</small>
                {date(slot.start)} – {date(slot.end)}</div>)}</section>}
            {!!alarms.length && <section><h3>Erinnerungen</h3>{alarms.map(alarm =>
              <button key={alarm.id} type="button" disabled={!onOpen} onClick={() => visit({ kind: 'reminder', id: alarm.id })}>
                <span><small>{alarm.done ? 'Erledigt' : date(alarm.snoozeUntil || alarm.datetime)}</small>{alarm.title}</span>{onOpen && <Glyph icon="open"/>}
              </button>)}</section>}
            {!!links.length && <section><h3>Verknüpfungen</h3>{links.map((link, i) =>
              <button type="button" key={i} disabled={!onOpen || !link.ref || !link.resolved} onClick={() => link.ref && visit(link.ref)}>
                <span><small>{link.kind === 'note' ? 'Notiz' : 'Canvas'}</small>{link.resolved?.title || link.message || 'Ziel nicht verfügbar'}</span>
                {onOpen && link.resolved && <Glyph icon="open"/>}
              </button>)}</section>}
            {!!task.tags?.length && <section><h3>Tags</h3><div className="tpv-badges">{task.tags.map((tag, i) => <span key={i}>{taskTag(tag)}</span>)}</div></section>}
            <section><h3>Details</h3>
              {task.folderId && <div><small>Ordner</small>{folder?.name || 'Nicht verfügbar'}</div>}
              <div><small>Erstellt</small>{date(task.created)}</div>
              <div><small>Aktualisiert</small>{date(task.updated)}</div>
              {task.color && <div><small>Farbe</small>{task.color}</div>}
              <div><small>Aufgaben-ID</small><code>{task.id}</code></div>
            </section>
          </div>
        </div>
      </div>
    </div>
  </dialog>
}
