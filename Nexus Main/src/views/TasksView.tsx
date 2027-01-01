import React, { useState, useMemo, useCallback, useRef, useEffect, useId } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { TaskPreview, previewMarkdown } from '@nexus/core/planning/TaskPreview'
import { taskExcerpt, taskTag } from '@nexus/core/planning/taskExcerpt'
import { openProductTarget, useProductNavigationTarget } from '../app/useProductNavigation'
import {
  Plus,
  Trash2,
  X,
  Search,
  CheckSquare,
  Edit3,
  Calendar,
  Flag,
  Filter,
  Clock,
  Link,
  AlertCircle,
  Check,
  Bell,
  Pin,
  Tag,
} from 'lucide-react'
import { Glass } from '../components/Glass'
import { InteractiveIconButton } from '../components/render/InteractiveIconButton'
import { useApp, Task, Reminder, Note } from '../store/appStore'
import { useTheme } from '../store/themeStore'
import { hexToRgb } from '../lib/utils'
import { useRenderSurfaceBudget } from '../render/useRenderSurfaceBudget'
import { useSurfaceMotionRuntime } from '../render/useSurfaceMotionRuntime'
import { motion, AnimatePresence } from 'framer-motion'
import { DndProvider, useDrag, useDrop } from 'react-dnd'
import { HTML5Backend } from 'react-dnd-html5-backend'
import { shallow } from 'zustand/shallow'
import { canHandleViewKeyboardEvent, hasPlainShortcutModifiers, isEditableShortcutTarget, isViewCommandScopeActive, useActiveViewCommandScope } from '../app/ViewCommandScope'
import { taskDeadlineDate, taskDeadlineForSave } from './tasks/taskDeadline'
import { initialTaskCards, TaskCardSlot } from './tasks/TaskCardSlot'
import { buildTaskBoard, filterTaskBoard, selectedOnBoard, TASK_WORK_MODES, type TaskBoardRow, type TaskWorkMode } from './tasks/taskBoardModel'
import { requestPlanningNavigation } from '@nexus/core/planning/planningNavigation'
import { useCanvas } from '../store/canvasStore'
import { TaskContextSection, openContext } from './context/ContextRelations'
import type { EntityCatalog, EntityRef } from '@nexus/core/planning/entityLinks'

import './tasks/TaskBoardLayout.css'
import { usePlanning } from '../store/planningStore'
import { Eye, MoreHorizontal } from 'lucide-react'
const PRIORITY_COLOR = { low: '#30d158', mid: '#ffd60a', high: '#ff453a' }
const PRIORITY_LABEL = { low: 'Niedrig', mid: 'Mittel', high: 'Hoch' }
const COLS: { id: 'todo'|'doing'|'done'; label: string; emoji: string; color: string }[] = [
  { id: 'todo',  label: 'Offen',       emoji: '01', color: '#007AFF' },
  { id: 'doing', label: 'In Arbeit', emoji: '02', color: '#FF9F0A' },
  { id: 'done',  label: 'Erledigt',        emoji: '03', color: '#30D158' },
]

const TASK_WORK_MODE_META: Record<TaskWorkMode, { label: string; icon: React.ReactNode }> = {
  board: { label: 'Board', icon: <CheckSquare size={15} aria-hidden="true" /> },
  focus: { label: 'Mein Tag', icon: <Pin size={15} aria-hidden="true" /> },
  'due-soon': { label: 'Bald fällig', icon: <Clock size={15} aria-hidden="true" /> },
  'high-priority': { label: 'Hohe Priorität', icon: <Flag size={15} aria-hidden="true" /> },
  blocked: { label: 'Blockiert', icon: <AlertCircle size={15} aria-hidden="true" /> },
}

const TASK_MODE_STORAGE_KEY = 'nx-tasks-work-mode-v1'

function StatsBar({ stats, visible }: { stats: ReturnType<typeof buildTaskBoard>['stats']; visible: number }) {
  return <div className="tb-progress">
    <strong>Fortschritt</strong>
    <progress value={stats.done} max={stats.total || 1} aria-label="Erledigte Aufgaben" />
    <strong>{stats.done} / {stats.total}</strong>
    <span style={{color:'#85beff'}}>● {stats.doing} in Arbeit</span>
    <span style={{color:'#5de4c2'}}>● {stats.done} erledigt</span>
    {stats.overdue > 0 && <span style={{color:'#ff90a3'}}>{stats.overdue} überfällig</span>}
    {visible !== stats.total && <span>{visible} sichtbar</span>}
  </div>
}

type TaskCardProps = {
  tk: Task
  block?: { start: string; end: string }
  onPreview: (id: string) => void
  onEdit: (id: string) => void
  onSchedule: (id: string) => void
  onDelete: (id: string) => void
  batchMode: boolean
  selected: boolean
  onToggleSelect: (taskId: string) => void
  reminderCount: number
  overdue: boolean
  linkedNoteTitle?: string
  isBlocked: boolean
  blockedByDepsCount: number
  onOpenLinkedNote?: (task: Task) => void
}

const TaskCard = React.memo(function TaskCard({
  tk,
  block,
  onPreview,
  onEdit: edit,
  onSchedule: schedule,
  onDelete: remove,
  batchMode,
  selected,
  onToggleSelect,
  reminderCount,
  overdue,
  linkedNoteTitle,
  isBlocked,
  blockedByDepsCount,
  onOpenLinkedNote,
}: TaskCardProps) {
  const onEdit = () => edit(tk.id)
  const onSchedule = () => schedule(tk.id)
  const onDelete = () => remove(tk.id)
  const [menu, setMenu] = useState(false)
  const title = taskExcerpt(tk.title, 210) || tk.title
  const summary = taskExcerpt(tk.desc || '')
  const tags = tk.tags || []
  const done = tk.status === 'done'
  const date = taskDeadlineDate(tk.deadline)
  const priority = PRIORITY_COLOR[tk.priority]
  const [, drag] = useDrag({ type: 'TASK', item: tk })

  const subDone  = (tk.subtasks || []).filter((sub) => sub.done).length
  const subTotal = (tk.subtasks || []).length

  return (
    <div ref={drag as any} className="nx-task-card-wrap">
      <Glass className="nx-task-card tb-card" glow={selected || tk.status === 'doing' || overdue} style={{padding:0}} onDoubleClick={event => { if (!(event.target as Element).closest('button,input')) onEdit() }}>
        <div className="tb-card-inner" data-state={tk.status} data-selected={selected} style={{'--task-priority':priority} as React.CSSProperties}>
        <div className="tb-card-head">
          {batchMode ? <input type="checkbox" checked={selected} onChange={() => onToggleSelect(tk.id)} aria-label={tk.title + ' auswählen'} />
            : <span className="tb-status">{done && <Check size={12}/>}</span>}
          <button className="tb-title" onClick={batchMode ? () => onToggleSelect(tk.id) : onEdit} aria-label={tk.title} title={tk.title}><span>{title}</span></button>
          <button type="button" className="tb-preview" aria-haspopup="dialog" aria-label={'Vorschau für ' + tk.title} title="Vorschau" onClick={event => { event.currentTarget.focus({ preventScroll: true }); onPreview(tk.id) }}><Eye size={18}/></button>
          <div className="tb-actions" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false) }}
             onKeyDown={e => { if (e.key === 'Escape') setMenu(false) }}>
            <button aria-label={'Aktionen für ' + tk.title} aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal size={19}/></button>
            {menu && <div>
              <button onClick={() => {setMenu(false); onEdit()}}><Edit3 size={15}/> Bearbeiten</button>
              <button onClick={() => {setMenu(false); onSchedule()}}><Calendar size={15}/> Zeit planen</button>
              <button onClick={onDelete}><Trash2 size={15}/> Löschen</button>
            </div>}
          </div>
        </div>
        {summary && summary !== title && <p>{summary}</p>}
        {linkedNoteTitle && <button className="tb-link" onClick={() => onOpenLinkedNote?.(tk)}><Link size={14}/><span>{taskExcerpt(linkedNoteTitle, 90)}</span></button>}
        {block && <button className="tb-link" onClick={onSchedule}><Clock size={14}/>
          {new Date(block.start).toLocaleString('de-DE',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}–{new Date(block.end).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}
        </button>}
        {subTotal > 0 && <div className="tb-sub">Teilaufgaben <span>{subDone} / {subTotal}</span>
          <progress aria-label="Teilaufgaben" value={subDone} max={subTotal} /></div>}
        <div className="tb-footer">
          <span style={{color:priority}}><Flag size={12}/> {PRIORITY_LABEL[tk.priority]}</span>
          {date && <span title={date} style={{color:overdue?'#ff90a3':undefined}}><Calendar size={12}/>{new Date(date + 'T12:00:00').toLocaleDateString('de-DE',{day:'numeric',month:'short'})}</span>}
          {isBlocked && <span><AlertCircle size={12}/> Blockiert</span>}
          {blockedByDepsCount > 0 && <span><Pin size={12}/> {blockedByDepsCount}</span>}
          {reminderCount > 0 && <span><Bell size={12}/> {reminderCount}</span>}
          {!done && <button aria-label={'Zeit planen für ' + tk.title} title="Zeit planen" onClick={onSchedule}><Calendar size={16}/></button>}
        </div>
        {!!tags.length && <div className="tb-tags">
          {tags.slice(0, 2).map((tag, index) => <span key={index} title={tag}>{taskTag(tag)}</span>)}
          {tags.length > 2 && <button type="button" aria-label={'Alle ' + tags.length + ' Tags anzeigen'} onClick={event => { event.currentTarget.focus({ preventScroll: true }); onPreview(tk.id) }}>+{tags.length - 2}</button>}
        </div>}
      </div>
      </Glass>
    </div>
  )

})

function DropCol({ id, children }: { id: string; children: React.ReactNode }) {
  const moveTask = useApp((state) => state.moveTask)
  const [{ isOver }, drop] = useDrop({
    accept: 'TASK',
    drop: (tk: Task) => {
      if (tk.status !== id) moveTask(tk.id, id as any)
    },
    collect: (monitor) => ({ isOver: monitor.isOver() }),
  })

  return (
    <div ref={drop as any} style={{ flex:1, minHeight:'100%', transition:'background 0.15s ease, box-shadow 0.15s ease', borderRadius:14, background: isOver?'rgba(255,255,255,0.045)':'rgba(255,255,255,0.012)', padding:'3px', boxShadow:isOver?'inset 0 0 0 1px rgba(255,255,255,0.12)':'inset 0 0 0 1px rgba(255,255,255,0.035)' }}>
      {children}
    </div>
  )
}

function TaskModal({
  task,
  onClose,
  status,
  setView,
}: {
  task?: Task
  onClose: () => void
  status?: 'todo'|'doing'|'done'
  setView?: (viewId: string) => void
}) {
  const activeCommandScope = useActiveViewCommandScope()
  const dialogLabelId = useId()
  const titleInputId = useId()
  const titleInput = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // Return focus in the same commit that removes the dialog, before the next Tab key.
  React.useLayoutEffect(() => {
    if (!activeCommandScope) return
    const panel = panelRef.current
    if (!panel) return
    const previousFocus = document.activeElement as HTMLElement | null
    const candidates = () => Array.from(panel.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
    )).filter(element => element.getClientRects().length > 0)
    const focusFirst = () => (titleInput.current || candidates()[0] || panel).focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isViewCommandScopeActive(activeCommandScope) || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const controls = candidates()
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (!first) { event.preventDefault(); panel.focus(); return }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus()
      }
    }
    const onFocus = (event: FocusEvent) => {
      if (!isViewCommandScopeActive(activeCommandScope)) return
      if (!panel.contains(event.target as Node)) focusFirst()
    }
    focusFirst()
    panel.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocus)
    return () => {
      panel.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocus)
      if (previousFocus?.isConnected && previousFocus.getClientRects().length > 0) previousFocus.focus()
    }
  }, [activeCommandScope])
  const t = useTheme()
  const rgb = hexToRgb(t.accent)
  const {
    addTask,
    updateTask,
    addSubtask,
    toggleSubtask,
    addRem,
    notes,
    tasks,
    reminders,
    addNote,
    updateNote,
  } = useApp((state) => ({
    addTask: state.addTask,
    updateTask: state.updateTask,
    addSubtask: state.addSubtask,
    toggleSubtask: state.toggleSubtask,
    addRem: state.addRem,
    notes: state.notes,
    tasks: state.tasks,
    reminders: state.reminders,
    addNote: state.addNote,
    updateNote: state.updateNote,
  }), shallow)

  const [title,    setTitle]    = useState(task?.title ?? '')
  const [desc,     setDesc]     = useState(task?.desc ?? '')
  const [priority, setPriority] = useState<'low'|'mid'|'high'>(task?.priority ?? 'low')
  const [deadline, setDeadline] = useState(taskDeadlineDate(task?.deadline))
  const [nextStatus, setNextStatus] = useState(task?.status ?? status ?? 'todo')
  const [minutes, setMinutes] = useState(String((task as (Task & { durationMinutes?: number }) | undefined)?.durationMinutes ?? ''))
  const durationValid = minutes === '' || (Number.isInteger(+minutes) && +minutes > 0 && +minutes <= 1440)
  const [tagInput, setTagInput] = useState('')
  const [tags,     setTags]     = useState<string[]>(task?.tags ?? [])
  const [notesMd,  setNotesMd]  = useState((task as any)?.notes ?? '')
  const [tab,      setTab]      = useState<'details'|'subtasks'|'notes'>('details')
  const [linkedNoteId, setLinkedNoteId] = useState(task?.linkedNoteId ?? '')
  const [blocked, setBlocked] = useState(Boolean(task?.blocked))
  const [blockedReason, setBlockedReason] = useState(task?.blockedReason ?? '')
  const [dependsOnTaskIds, setDependsOnTaskIds] = useState<string[]>(task?.dependsOnTaskIds ?? [])
  const [linkedCanvasNodeId, setLinkedCanvasNodeId] = useState(task?.linkedCanvasNodeId ?? '')
  const [linkedCanvasRef, setLinkedCanvasRef] = useState<EntityRef | null>(null)
  const canvases = useCanvas(state => state.canvases)

  const subRef = useRef<HTMLInputElement>(null)

  const modalDecision = useRenderSurfaceBudget({
    id: `tasks-modal-${task?.id ?? status ?? 'new'}`,
    surfaceClass: 'modal-surface',
    effectClass: 'backdrop',
    interactionState: 'active',
    visibilityState: 'visible',
    budgetPriority: 'high',
    areaHint: 220,
    motionClassHint: 'sheet',
    transformOwnerHint: 'surface',
    filterOwnerHint: 'surface',
    opacityOwnerHint: 'surface',
  })
  const modalRuntime = useSurfaceMotionRuntime(modalDecision, { family: 'sheet' })

  const overlayTransition = {
    duration: Math.max(0.12, modalRuntime.timings.quickMs / 1000),
    ease: modalRuntime.timings.framerEase,
  }
  const panelTransition = {
    duration: Math.max(0.16, modalRuntime.timings.regularMs / 1000),
    ease: modalRuntime.timings.framerEase,
  }
  const panelInitial =
    modalRuntime.allowEntry && modalRuntime.capability !== 'static-safe'
      ? { scale: 0.94, y: 16, opacity: 0.78 }
      : { scale: 0.985, y: 6, opacity: 0.9 }

  const linkedReminders = useMemo(() => {
    if (!task) return [] as Reminder[]
    return reminders
      .filter((reminder) => reminder.linkedTaskId === task.id)
      .sort((a, b) => +new Date(a.datetime) - +new Date(b.datetime))
      .slice(0, 5)
  }, [reminders, task])

  const [dependencyQuery, setDependencyQuery] = useState('')
  const dependencyOptions = useMemo(() => {
    const query = dependencyQuery.trim().toLocaleLowerCase()
    return tasks.filter(entry => entry.id !== task?.id && (!query || entry.title.toLocaleLowerCase().includes(query)))
  }, [tasks, task?.id, dependencyQuery])

  const openLinkedNote = useCallback((noteId: string) => {
    if (noteId) openContext({ kind: 'note', id: noteId }, setView)
  }, [setView])

  const createOrOpenLinkedNote = useCallback(() => {
    if (linkedNoteId) {
      openLinkedNote(linkedNoteId)
      return
    }

    const beforeIds = new Set(useApp.getState().notes.map((note) => note.id))
    addNote()
    const stateAfterCreate = useApp.getState()
    const createdNote = stateAfterCreate.notes.find((note) => !beforeIds.has(note.id)) || stateAfterCreate.notes[0]
    if (!createdNote) return

    const seededTitle = title.trim() ? `Notizen zu ${title.trim()}` : 'Aufgabennotizen'
    const statusLabel = COLS.find(column => column.id === (task?.status || status))?.label ?? 'Offen'
    updateNote(createdNote.id, {
      title: seededTitle,
      content: `# ${seededTitle}\n\nVerknüpfte Aufgabe: ${title.trim() || 'Unbenannte Aufgabe'}\n\n## Kontext\n- Status: ${statusLabel}\n- Priorität: ${PRIORITY_LABEL[priority]}\n`,
      tags: Array.from(new Set([...(createdNote.tags || []), 'task-link'])),
    })

    setLinkedNoteId(createdNote.id)

    openLinkedNote(createdNote.id)
  }, [addNote, linkedNoteId, openLinkedNote, priority, status, task, title, updateNote])

  const createLinkedReminder = useCallback(() => {
    if (!task) return
    const reminderDate = deadline
      ? new Date(`${deadline}T09:00:00`).toISOString()
      : new Date(Date.now() + 60 * 60 * 1000).toISOString()

    addRem({
      title: `Erinnerung: ${title.trim() || task.title}`,
      msg: desc?.trim() || task.desc || 'Aufgabe nachverfolgen',
      datetime: reminderDate,
      repeat: 'none',
      linkedTaskId: task.id,
      linkedNoteId: task ? useApp.getState().tasks.find(item => item.id === task.id)?.linkedNoteId : linkedNoteId || undefined,
    })
  }, [addRem, deadline, desc, linkedNoteId, task, title])

  const toggleDependency = useCallback((dependencyId: string) => {
    setDependsOnTaskIds((previous) => (
      previous.includes(dependencyId)
        ? previous.filter((id) => id !== dependencyId)
        : [...previous, dependencyId]
    ))
  }, [])

  const addTag = () => {
    const nextTag = tagInput.trim().replace(/^#/, '')
    if (nextTag && !tags.includes(nextTag)) setTags((previous) => [...previous, nextTag])
    setTagInput('')
  }

  const save = () => {
    if (!title.trim() || !durationValid) return
    const taskPatch: Partial<Task> & { entityLinks?: EntityRef[]; durationMinutes?: number } = {
      status: nextStatus,
      durationMinutes: minutes ? Number(minutes) : undefined,
      title,
      desc,
      priority,
      deadline: taskDeadlineForSave(task?.deadline, deadline),
      tags,
      notes: notesMd,
      linkedNoteId: task ? useApp.getState().tasks.find(item => item.id === task.id)?.linkedNoteId : linkedNoteId || undefined,
      blocked,
      blockedReason: blocked ? blockedReason.trim() || undefined : undefined,
      dependsOnTaskIds,
      linkedCanvasNodeId: task ? useApp.getState().tasks.find(item => item.id === task.id)?.linkedCanvasNodeId : linkedCanvasNodeId || undefined,
      entityLinks: task ? (useApp.getState().tasks.find(item => item.id === task.id) as any)?.entityLinks : [...(linkedNoteId ? [{ kind: 'note', id: linkedNoteId }] : []), ...(linkedCanvasRef ? [linkedCanvasRef] : [])],
    }

    if (task) {
      updateTask(task.id, taskPatch)
      onClose()
      return
    }

    const beforeIds = new Set(useApp.getState().tasks.map((entry) => entry.id))
    addTask(title, nextStatus, desc, priority)
    const stateAfterCreate = useApp.getState()
    const createdTask = stateAfterCreate.tasks.find((entry) => !beforeIds.has(entry.id))
    if (createdTask) {
      updateTask(createdTask.id, taskPatch)
    }

    onClose()
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={overlayTransition}
      style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:100, backdropFilter:'blur(6px)' }}
      onClick={onClose}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogLabelId}
        tabIndex={-1}
        initial={panelInitial}
        animate={{ scale:1, y:0, opacity:1 }}
        exit={panelInitial}
        transition={panelTransition}
        onClick={(event) => event.stopPropagation()}
        style={{ width:590, maxWidth:'calc(100vw - 24px)', maxHeight:'85vh', display:'flex', flexDirection:'column' }}
      >
        <Glass type="modal" className="nx-task-modal-sheet nx-entity-sheet tb-sheet" glow style={{ padding:0, display:'flex', flexDirection:'column', maxHeight:'85vh', color:t.mode==='light'?'rgba(15,23,42,0.92)':undefined }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 20px 12px', borderBottom:'1px solid rgba(255,255,255,0.08)', flexShrink:0 }}>
            <div className="tb-heading" id={dialogLabelId}><CheckSquare size={22} color="#ffcb71"/>{task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}</div>
            <button aria-label="Aufgabendialog schließen" onClick={onClose} style={{ background:'none', border:'none', cursor:'pointer', opacity:0.5, color:'inherit', padding:4, borderRadius:6 }}>
              <X size={16}/>
            </button>
          </div>

          <div className="tb-form-top">
            <label htmlFor={titleInputId}>Aufgabentitel</label>
            <input ref={titleInput} id={titleInputId} name="taskTitle" value={title} onChange={event => setTitle(event.target.value)} placeholder="Aufgabe benennen …" />
            <div className="tb-tabs">
              {(['details','subtasks','notes'] as const).map(key =>
                <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
                  {key === 'details' ? 'Details' : key === 'notes' ? 'Notizen' : 'Teilaufgaben (' + (task?.subtasks?.length ?? 0) + ')'}
                </button>)}
            </div>
          </div>
          <div style={{ flex:1, overflow:'hidden', display:'flex', flexDirection:'column' }}>
            {tab === 'details' && (
              <div className="nx-entity-fields" style={{ flex:1, overflowY:'auto', padding:'14px 20px' }}>
                <div className="tb-form-grid">
                  <label>Status<select value={nextStatus} onChange={e => setNextStatus(e.target.value as Task['status'])}>
                    {COLS.map(col => <option key={col.id} value={col.id}>{col.label}</option>)}
                  </select></label>
                  <label>Priorität<select value={priority} onChange={e => setPriority(e.target.value as Task['priority'])}>
                    {(['low','mid','high'] as const).map(key => <option key={key} value={key}>{PRIORITY_LABEL[key]}</option>)}
                  </select></label>
                  <label>Dauer in Minuten<input type="number" min={1} max={1440} aria-invalid={!durationValid} value={minutes} onChange={e => setMinutes(e.target.value)} placeholder="Optional" /></label>
                  <label>Frist<input type="date" aria-label="Deadline date" aria-describedby="nx-task-deadline-help" value={deadline} onChange={e => setDeadline(e.target.value)} /></label>
                  {!durationValid && <small>Gib 1 bis 1440 volle Minuten an.</small>}
                  <small id="nx-task-deadline-help">{task?.deadline?.includes('T') ? 'Uhrzeit und Zeitzone bleiben erhalten. Zum Entfernen das Datum löschen.' : 'Für eine Frist ohne Uhrzeit genügt das Datum.'}</small>
                  <label>Beschreibung<textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3} placeholder="Details hinzufügen …" /></label>
                </div>
                <details open={tags.length > 0}><summary>Tags ({tags.length})</summary>
                <label style={{ fontSize:11, opacity:0.5, display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:0.5 }}>Tags</label>
                <div style={{ display:'flex', flexWrap:'wrap', gap:5, marginBottom:6 }}>
                  {tags.map((taskTag) => (
                    <span key={taskTag} style={{ display:'flex', alignItems:'center', gap:3, fontSize:11, padding:'3px 9px', borderRadius:20, background:`rgba(${rgb},0.14)`, color:t.accent, border:`1px solid rgba(${rgb},0.25)` }}>
                      #{taskTag}
                      <button onClick={() => setTags((previous) => previous.filter((entry) => entry !== taskTag))} style={{ background:'none', border:'none', cursor:'pointer', color:'inherit', opacity:0.6, padding:0, display:'flex' }}>
                        <X size={9}/>
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display:'flex', gap:6, marginBottom:16 }}>
                  <input value={tagInput} onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTag() } }} placeholder="#tag" style={{ flex:1, padding:'7px 10px', borderRadius:8, background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', outline:'none', fontSize:12, color:'inherit' }} />
                  <button onClick={addTag} style={{ padding:'7px 12px', borderRadius:8, background:t.accent, border:'none', cursor:'pointer', color:'#fff', fontSize:12, fontWeight:700 }}>Add</button>
                </div>
                </details>
                <div style={{ borderTop:'1px solid rgba(255,255,255,0.08)', paddingTop:12, marginTop:2, display:'grid', gap:12 }}>
                  {task ? <TaskContextSection taskId={task.id} navigate={setView} /> : <div>
                    <label style={{ fontSize:11, opacity:0.5, display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:0.5 }}>Verknüpfte Notiz</label>
                    <div style={{ display:'flex', gap:6 }}>
                      <select aria-label="Verknüpfte Notiz" value={linkedNoteId} onChange={(event) => setLinkedNoteId(event.target.value)} style={{ minWidth:0, flex:1, padding:'7px 10px', borderRadius:8, background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', outline:'none', fontSize:12, color:'inherit' }}>
                        <option value="">Keine verknüpfte Notiz</option>
                        {notes.map((note: Note) => (
                          <option key={note.id} value={note.id}>{note.title || 'Unbenannt'}</option>
                        ))}
                      </select>
                      <button onClick={() => linkedNoteId ? openLinkedNote(linkedNoteId) : createOrOpenLinkedNote()} style={{ padding:'7px 10px', borderRadius:8, border:'1px solid rgba(255,255,255,0.12)', background:'rgba(255,255,255,0.08)', color:'inherit', fontSize:11, fontWeight:700, cursor:'pointer' }}>
                        {linkedNoteId ? 'Öffnen' : 'Anlegen'}
                      </button>
                    </div>
                  </div>}
                  <details open={blocked || dependsOnTaskIds.length > 0}><summary>Abhängigkeiten und weitere Optionen</summary>
                  <div>
                    <label style={{ fontSize:11, opacity:0.5, display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:0.5 }}>Abhängigkeiten</label>
                    <input type="search" value={dependencyQuery} className="nx-dependency-search"
                      aria-label="Abhängigkeiten durchsuchen" placeholder="Aufgaben durchsuchen …"
                      onChange={event => setDependencyQuery(event.target.value)} />
                    <div className="nx-task-dependencies">
                      {dependencyOptions.length === 0 && (
                        <span style={{ fontSize:11, opacity:0.5 }}>Keine passenden Aufgaben</span>
                      )}
                      {dependencyOptions.map((entry) => {
                        const active = dependsOnTaskIds.includes(entry.id)
                        return (
                          <button
                            key={entry.id}
                            aria-pressed={active}
                            onClick={() => toggleDependency(entry.id)}
                            style={{
                              padding:'4px 8px',
                              borderRadius:999,
                              border:`1px solid ${active ? '#ff9f0a' : 'rgba(255,255,255,0.12)'}`,
                              background:active ? 'rgba(255,159,10,0.16)' : 'rgba(255,255,255,0.06)',
                              color:active ? '#ff9f0a' : 'inherit',
                              cursor:'pointer',
                              fontSize:10,
                              maxWidth:'100%',
                              overflow:'hidden',
                              textOverflow:'ellipsis',
                              whiteSpace:'nowrap',
                            }}
                            title={entry.title}
                          >
                            {entry.status !== 'done' ? '● ' : '✓ '}{entry.title}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize:11, opacity:0.5, display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:0.5 }}>Blocker</label>
                    <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                      <label style={{ display:'flex', alignItems:'center', gap:7, fontSize:12, cursor:'pointer' }}>
                        <input type="checkbox" checked={blocked} onChange={(event) => setBlocked(event.target.checked)} />
                        Aufgabe als blockiert markieren
                      </label>
                      {blocked && (
                        <input value={blockedReason} onChange={(event) => setBlockedReason(event.target.value)} placeholder="Grund der Blockierung (optional)" style={{ width:'100%', padding:'7px 10px', borderRadius:8, background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', outline:'none', fontSize:12, color:'inherit' }} />
                      )}
                    </div>
                  </div>

                  {!task && <div>
                    <label style={{ fontSize:11, opacity:0.5, display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:0.5 }}>Canvas-Verknüpfung (optional)</label>
                    <select aria-label="Canvas-Projekt und Knoten" value={linkedCanvasRef ? JSON.stringify(linkedCanvasRef) : ''} onChange={event => { const ref = event.target.value ? JSON.parse(event.target.value) as EntityRef : null; setLinkedCanvasRef(ref); setLinkedCanvasNodeId(ref?.id || '') }}><option value="">Kein Canvas-Knoten</option>{canvases.flatMap(canvas => canvas.nodes.map(node => <option key={`${canvas.id}-${node.id}`} value={JSON.stringify({ kind: 'canvas-node', canvasId: canvas.id, id: node.id })}>{canvas.name} / {node.title}</option>))}</select>
                  </div>}

                  {task && (
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      <button onClick={createLinkedReminder} style={{ padding:'6px 10px', borderRadius:8, border:'1px solid rgba(100,210,255,0.34)', background:'rgba(100,210,255,0.14)', color:'#64d2ff', fontSize:11, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:5 }}>
                        <Bell size={12} /> Erinnerung zur Aufgabe
                      </button>
                    </div>
                  )}

                  {task && linkedReminders.length > 0 && (
                    <div>
                      <label style={{ fontSize:11, opacity:0.5, display:'block', marginBottom:5, textTransform:'uppercase', letterSpacing:0.5 }}>Verknüpfte Erinnerungen</label>
                      <div style={{ display:'grid', gap:5 }}>
                        {linkedReminders.map((reminder) => (
                          <div key={reminder.id} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:8, padding:'6px 8px', borderRadius:8, background:'rgba(255,255,255,0.05)', border:'1px solid rgba(255,255,255,0.08)' }}>
                            <div style={{ minWidth:0 }}>
                              <div style={{ fontSize:12, fontWeight:600, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{reminder.title}</div>
                              <div style={{ fontSize:10, opacity:0.6 }}>{new Date(reminder.datetime).toLocaleString()}</div>
                            </div>
                            <span style={{ fontSize:10, padding:'2px 7px', borderRadius:999, background:reminder.done?'rgba(48,209,88,0.16)':'rgba(255,255,255,0.07)', color:reminder.done?'#30d158':'inherit' }}>
                              {reminder.done ? 'Erledigt' : 'Offen'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  </details>
                </div>
              </div>
            )}

            {tab === 'subtasks' && (
              <div className="nx-entity-fields" style={{ flex:1, overflowY:'auto', padding:'14px 20px' }}>
                {task && (task.subtasks||[]).map((subtask) => (
                  <div key={subtask.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px', marginBottom:4, borderRadius:8, background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.06)' }}>
                    <button onClick={() => toggleSubtask(task.id, subtask.id)} style={{ width:18, height:18, borderRadius:5, border:`2px solid ${subtask.done?t.accent:'rgba(255,255,255,0.25)'}`, background:subtask.done?t.accent:'transparent', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, transition:'all 0.12s' }}>
                      {subtask.done && <Check size={10} color="#fff"/>}
                    </button>
                    <span style={{ flex:1, fontSize:13, opacity:subtask.done?0.4:0.85, textDecoration:subtask.done?'line-through':undefined }}>{subtask.title}</span>
                    <InteractiveIconButton
                      motionId={`task-sub-delete-${task.id}-${subtask.id}`}
                      intent="danger"
                      idleOpacity={0.4}
                      radius={4}
                      style={{ padding: 2 }}
                      onClick={() => task && updateTask(task.id,{subtasks:task.subtasks.filter((entry) => entry.id !== subtask.id)})}
                    >
                      <Trash2 size={11}/>
                    </InteractiveIconButton>
                  </div>
                ))}
                {task && (
                  <input
                    ref={subRef}
                    placeholder="Neue Teilaufgabe … (Enter)"
                    style={{ width:'100%', padding:'9px 12px', borderRadius:9, background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', outline:'none', fontSize:13, color:'inherit' }}
                    onKeyDown={(event) => {
                      if (event.key==='Enter' && event.currentTarget.value.trim()) {
                        addSubtask(task.id,event.currentTarget.value.trim())
                        event.currentTarget.value=''
                      }
                    }}
                  />
                )}
                {!task && <div style={{ textAlign:'center', padding:20, fontSize:13, opacity:0.4 }}>Speichere zuerst die Aufgabe, um Teilaufgaben hinzuzufügen.</div>}
              </div>
            )}

            {tab === 'notes' && (
              <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden' }}>
                <textarea value={notesMd} onChange={(event) => setNotesMd(event.target.value)} placeholder="Markdown notes for this task…" style={{ flex:1, width:'100%', padding:'14px 20px', background:'transparent', border:'none', outline:'none', fontSize:13, color:'inherit', resize:'none', fontFamily:"'Fira Code',monospace", lineHeight:1.6 }} />
              </div>
            )}
          </div>

          <div style={{ display:'flex', gap:8, padding:'12px 20px 16px', borderTop:'1px solid rgba(255,255,255,0.07)', flexShrink:0 }}>
            <button onClick={onClose} style={{ flex:1, padding:'9px', borderRadius:9, background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', cursor:'pointer', fontSize:13, color:'inherit' }}>Abbrechen</button>
            <button disabled={!title.trim() || !durationValid} onClick={save} style={{ flex:2, padding:'9px', borderRadius:9, background:t.accent, border:'none', cursor:'pointer', fontSize:13, fontWeight:700, color:'#fff', boxShadow:`0 2px 14px rgba(${rgb},0.4)` }}>
              {task ? 'Speichern' : 'Aufgabe erstellen'}
            </button>
          </div>
        </Glass>
      </motion.div>
    </motion.div>
  )
}

export function TasksView({ setView }: { setView?: (viewId: string) => void } = {}) {
  const active = useActiveViewCommandScope()
  const t = useTheme()
  const rgb = hexToRgb(t.accent)
  const {
    tasks,
    reminders,
    notes,
    addTask,
    changeTasks,
    delTask,
  } = useApp((state) => ({
    tasks: state.tasks,
    reminders: state.reminders,
    notes: state.notes,
    addTask: state.addTask,
    changeTasks: state.changeTasks,
    delTask: state.delTask,
  }), shallow)

  const [search, setSearch] = useState('')
  const deferredSearch = React.useDeferredValue(search)
  const [editId, setEditId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const previewCanvases = useCanvas(state => previewId ? state.canvases : null)
  const folders = useApp(state => previewId ? state.folders : null)
  const planning = usePlanning()
  const byTask = useMemo(() => {
    const slots = new Map<string, typeof planning.blocks[number]>()
    for (const slot of planning.blocks) if (slot.state === 'active' && !slots.has(slot.taskId)) slots.set(slot.taskId, slot)
    return slots
  }, [planning.blocks])
  useEffect(() => { setPreviewId(null) }, [active, planning.generation])
  const [newStatus, setNewStatus] = useState<'todo'|'doing'|'done'|null>(null)
  const [review, setReview] = useState<string[]>([])
  const [reviewing, setReviewing] = useState(false)
  const reviewRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = reviewRef.current
    if (!reviewing || !dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [reviewing])
  const [filterPri, setFilterPri] = useState<string[]>([])
  const [filterTag, setFilterTag] = useState('')
  const [filterPanel, setFilterPanel] = useState(false)
  const [showDone, setShowDone] = useState(true)
  const [batchMode, setBatchMode] = useState(false)
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([])
  const [batchTagInput, setBatchTagInput] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const navigationMessage = useProductNavigationTarget('task', target => {
    if (!useApp.getState().tasks.some(task => task.id === target.id)) return false
    searchInputRef.current?.focus()
    setNewStatus(null)
    setPreviewId(null)
    setEditId(target.id)
    return true
  })
  const [workMode, setWorkMode] = useState<TaskWorkMode>(() => {
    if (typeof window === 'undefined') return 'board'
    const saved = window.localStorage.getItem(TASK_MODE_STORAGE_KEY)
    return TASK_WORK_MODES.includes(saved as TaskWorkMode) ? (saved as TaskWorkMode) : 'board'
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(TASK_MODE_STORAGE_KEY, workMode)
  }, [workMode])

  useEffect(() => {
    if (!batchMode && selectedTaskIds.length) {
      setSelectedTaskIds([])
    }
  }, [batchMode, selectedTaskIds.length])

  const [deadlineRevision, refreshDeadlines] = React.useReducer(n => n + 1, 0)
  const { taskMap, rows, counts: modeCounts, allTags, stats, nextChange } = useMemo(
    () => buildTaskBoard(tasks), [tasks, deadlineRevision],
  )
  useEffect(() => {
    if (!active || !Number.isFinite(nextChange)) return
    const delay = Math.max(0, Math.min(2_147_483_647, nextChange - Date.now()))
    const timer = window.setTimeout(refreshDeadlines, delay)
    return () => window.clearTimeout(timer)
  }, [active, nextChange, deadlineRevision])

  const filterPanelDecision = useRenderSurfaceBudget({
    id: 'tasks-filter-panel',
    surfaceClass: 'panel-surface',
    effectClass: 'status-highlight',
    interactionState: filterPanel ? 'active' : 'idle',
    visibilityState: filterPanel ? 'visible' : 'hidden',
    budgetPriority: filterPanel ? 'high' : 'low',
    areaHint: 190,
    motionClassHint: 'status',
    transformOwnerHint: 'surface',
    filterOwnerHint: 'none',
    opacityOwnerHint: 'surface',
  })
  const filterPanelRuntime = useSurfaceMotionRuntime(filterPanelDecision, { family: 'status' })

  const reminderCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { linkedTaskId } of reminders) {
      if (linkedTaskId) counts.set(linkedTaskId, (counts.get(linkedTaskId) ?? 0) + 1)
    }
    return counts
  }, [reminders])

  const noteById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes])
  const { columns, visible } = useMemo(
    () => filterTaskBoard(rows, workMode, deferredSearch, filterPri, filterTag, showDone),
    [rows, workMode, deferredSearch, filterPri, filterTag, showDone],
  )

  const editTask = editId ? taskMap.get(editId) : undefined
  const waitingForSearch = search !== deferredSearch
  const selectedIds = useMemo(
    () => batchMode && !waitingForSearch ? selectedOnBoard(selectedTaskIds, columns) : new Set<string>(),
    [selectedTaskIds, columns, batchMode, waitingForSearch],
  )
  // Discard hidden IDs so clearing a filter cannot silently reselect them.
  React.useLayoutEffect(() => {
    if (!waitingForSearch && selectedIds.size !== selectedTaskIds.length) setSelectedTaskIds([...selectedIds])
  }, [waitingForSearch, selectedIds, selectedTaskIds.length])
  const scheduleTask = useCallback((taskId: string) => {
    requestPlanningNavigation('main', { mode: 'schedule', taskId, localStart: '' })
    setView?.('calendar')
  }, [setView])

  const selectedCount = selectedIds.size
  // A review is valid only while all reviewed tasks are still selected and visible.
  const hidden = review.filter(id => !selectedIds.has(id)).length

  const toggleSelectedTask = useCallback((taskId: string) => {
    setSelectedTaskIds((previous) => (
      previous.includes(taskId)
        ? previous.filter((id) => id !== taskId)
        : [...previous, taskId]
    ))
  }, [])

  const applyBatchPatch = useCallback((patch: Partial<Task>) => {
    if (selectedIds.size) changeTasks(selectedIds, () => patch)
  }, [selectedIds, changeTasks])

  const applyBatchStatus = useCallback((status: Task['status']) => {
    applyBatchPatch({ status })
  }, [applyBatchPatch])

  const applyBatchPriority = useCallback((priority: Task['priority']) => {
    applyBatchPatch({ priority })
  }, [applyBatchPatch])

  const applyBatchTag = useCallback(() => {
    const nextTag = batchTagInput.trim().replace(/^#/, '')
    if (!nextTag || !selectedIds.size) return

    changeTasks(selectedIds, task => ({ tags: Array.from(new Set([...(task.tags || []), nextTag])) }))

    setBatchTagInput('')
  }, [batchTagInput, selectedIds, changeTasks])

  const batchDelete = () => {
    if (!reviewing || !review.length || review.some(id => !selectedIds.has(id))) return
    changeTasks(new Set(review), null)
    setSelectedTaskIds([])
    setReviewing(false)
  }

  const openLinkedNote = useCallback((task: Task) => {
    if (task.linkedNoteId) openContext({ kind: 'note', id: task.linkedNoteId }, setView)
  }, [setView])

  const initialCardCount = typeof window === 'undefined' ? 6 : initialTaskCards(window.innerHeight)
  const renderCard = useCallback(({ task, blocked, dependencyCount, overdue }: TaskBoardRow) => (
    <TaskCard
      key={task.id}
      tk={task}
      block={byTask.get(task.id)}
      onPreview={setPreviewId}
      onEdit={setEditId}
      onSchedule={scheduleTask}
      onDelete={delTask}
      batchMode={batchMode}
      selected={selectedIds.has(task.id)}
      onToggleSelect={toggleSelectedTask}
      reminderCount={reminderCounts.get(task.id) ?? 0}
      linkedNoteTitle={task.linkedNoteId ? noteById.get(task.linkedNoteId)?.title : undefined}
      isBlocked={blocked}
      blockedByDepsCount={dependencyCount}
      overdue={overdue}
      onOpenLinkedNote={openLinkedNote}
    />
  ), [byTask, scheduleTask, delTask, batchMode, selectedIds, toggleSelectedTask, reminderCounts, noteById, openLinkedNote])

  const quickAdd = useCallback((kind: 'today' | 'bug' | 'focus') => {
    if (kind === 'today') addTask('Heute: Wichtigste Aufgabe', 'todo', 'Tagesfokus', 'mid')
    if (kind === 'bug') addTask('Hotfix / Bugfix', 'todo', 'Reproduzieren, fixen, testen', 'high')
    if (kind === 'focus') addTask('Deep Work Block', 'doing', '90 Minuten Fokus ohne Kontextwechsel', 'mid')
  }, [addTask])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!canHandleViewKeyboardEvent(event, active) || reviewing || previewId || newStatus || editId || isEditableShortcutTarget(event.target)) return
      const key = event.key.toLowerCase()
      const cmd = event.metaKey || event.ctrlKey

      if (cmd && !event.altKey && !event.shiftKey && key === 'f') {
        event.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
        return
      }

      if (hasPlainShortcutModifiers(event)) return

      if (key === '1') {
        event.preventDefault()
        setWorkMode('board')
        return
      }
      if (key === '2') {
        event.preventDefault()
        setWorkMode('focus')
        return
      }
      if (key === '3') {
        event.preventDefault()
        setWorkMode('due-soon')
        return
      }
      if (key === '4') {
        event.preventDefault()
        setWorkMode('high-priority')
        return
      }
      if (key === '5') {
        event.preventDefault()
        setWorkMode('blocked')
        return
      }
      if (key === 'b') {
        event.preventDefault()
        setBatchMode((prev) => !prev)
        return
      }
      if (key === 'h') {
        event.preventDefault()
        setShowDone((prev) => !prev)
        return
      }
      if (key === 'n') {
        event.preventDefault()
        setNewStatus('todo')
        return
      }
      if (key === 't') {
        event.preventDefault()
        quickAdd('today')
        return
      }
      if (key === 'e') {
        event.preventDefault()
        quickAdd('focus')
        return
      }
      if (key === 'g') {
        event.preventDefault()
        quickAdd('bug')
        return
      }
      if (key === 'escape') {
        setFilterPanel(false)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, editId, previewId, reviewing, newStatus, quickAdd])

  return (
    <DndProvider backend={HTML5Backend}>
      {navigationMessage && <p role="alert">{navigationMessage}</p>}
      <div className="nx-tasks-v6 nx-release-view" style={{ display:'flex', flexDirection:'column', height:'100%', overflow:'hidden', background:'linear-gradient(140deg, rgba(255,255,255,0.018), rgba(255,255,255,0.006))' }}>
        <div className="tb-tools" role="group" aria-label="Aufgabenwerkzeuge">
          <label><Search size={16}/><input ref={searchInputRef} type="search" aria-label="Aufgaben suchen" value={search} onChange={event => setSearch(event.target.value)} placeholder="Aufgaben suchen" /></label>
          <button aria-expanded={filterPanel} aria-pressed={Boolean(filterPanel || filterPri.length || filterTag || !showDone)} onClick={() => setFilterPanel(!filterPanel)}><Filter size={16} aria-hidden="true"/> Filter</button>
          <button aria-pressed={batchMode} title={batchMode ? 'Fertig' : 'Auswählen'} onClick={() => setBatchMode(!batchMode)}>
            <CheckSquare size={16} aria-hidden="true"/><span>{batchMode ? 'Fertig' : 'Auswählen'}</span>
          </button>
          <div className="tb-tabs" aria-label="Ansicht" role="group">
            {TASK_WORK_MODES.map(mode => <button key={mode} data-mode={mode} aria-pressed={mode === workMode} onClick={() => setWorkMode(mode)}>
              {TASK_WORK_MODE_META[mode].icon}{TASK_WORK_MODE_META[mode].label} <small>{modeCounts[mode]}</small>
            </button>)}
          </div>
        </div>

        <AnimatePresence>
          {batchMode && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              style={{ overflow:'hidden', flexShrink:0 }}
            >
              <div className="nx-tasks-batch-bar nx-release-strip" style={{ padding:'8px 14px', borderBottom:'1px solid rgba(255,255,255,0.06)', background:'rgba(0,0,0,0.07)', display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                <span style={{ fontSize:11, padding:'3px 8px', borderRadius:999, background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.12)' }}>
                  {selectedCount} ausgewählt
                </span>

                <button onClick={() => applyBatchStatus('todo')} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(255,255,255,0.12)', background:'rgba(255,255,255,0.07)', color:'inherit', cursor:'pointer', fontSize:10, fontWeight:700 }}>Offen</button>
                <button onClick={() => applyBatchStatus('doing')} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(255,159,10,0.24)', background:'rgba(255,159,10,0.12)', color:'#ff9f0a', cursor:'pointer', fontSize:10, fontWeight:700 }}>In Arbeit</button>
                <button onClick={() => applyBatchStatus('done')} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(48,209,88,0.28)', background:'rgba(48,209,88,0.12)', color:'#30d158', cursor:'pointer', fontSize:10, fontWeight:700 }}>Erledigt</button>

                <button onClick={() => applyBatchPriority('low')} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(48,209,88,0.28)', background:'rgba(48,209,88,0.12)', color:'#30d158', cursor:'pointer', fontSize:10, fontWeight:700 }}>Niedrig</button>
                <button onClick={() => applyBatchPriority('mid')} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(255,214,10,0.3)', background:'rgba(255,214,10,0.12)', color:'#ffd60a', cursor:'pointer', fontSize:10, fontWeight:700 }}>Mittel</button>
                <button onClick={() => applyBatchPriority('high')} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(255,69,58,0.28)', background:'rgba(255,69,58,0.12)', color:'#ff453a', cursor:'pointer', fontSize:10, fontWeight:700 }}>Hoch</button>

                <div style={{ display:'flex', alignItems:'center', gap:5, marginLeft:'auto' }}>
                  <input value={batchTagInput} onChange={(event) => setBatchTagInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyBatchTag() } }} placeholder="#tag" style={{ width:90, padding:'4px 7px', borderRadius:8, border:'1px solid rgba(255,255,255,0.14)', background:'rgba(255,255,255,0.06)', color:'inherit', fontSize:10, outline:'none' }} />
                  <button onClick={applyBatchTag} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(255,255,255,0.14)', background:'rgba(255,255,255,0.07)', color:'inherit', cursor:'pointer', fontSize:10, fontWeight:700, display:'flex', alignItems:'center', gap:4 }}><Tag size={10} /> Tag</button>
                  <button disabled={!selectedCount} onClick={() => {setReview([...selectedIds]); setReviewing(true)}} style={{ padding:'5px 8px', borderRadius:8, border:'1px solid rgba(255,69,58,0.3)', background:'rgba(255,69,58,0.12)', color:'#ff453a', cursor:'pointer', fontSize:10, fontWeight:700, display:'flex', alignItems:'center', gap:4 }}><Trash2 size={10} /> Auswahl prüfen …</button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {filterPanel && (
            <motion.div
              initial={{height:0,opacity:0}}
              animate={{height:'auto',opacity:1}}
              exit={{height:0,opacity:0}}
              transition={{ duration: Math.max(0.12, filterPanelRuntime.timings.regularMs / 1000), ease: filterPanelRuntime.timings.framerEase }}
              style={{ overflow:'hidden', flexShrink:0 }}
            >
              <div className="nx-tasks-filter-bar nx-release-strip" style={{ padding:'10px 16px', borderBottom:'1px solid rgba(255,255,255,0.07)', display:'flex', flexWrap:'wrap', gap:10, background:'rgba(0,0,0,0.08)' }}>
          <button onClick={() => setShowDone((state) => !state)} style={{ padding:'7px 11px', borderRadius:9, background:!showDone?`rgba(${rgb},0.12)`:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', cursor:'pointer', fontSize:12, color:!showDone?t.accent:'inherit' }}>
            {showDone?'Erledigte ausblenden':'Erledigte zeigen'}
          </button>
          <div className="nx-task-presets" style={{  display:'flex', gap:6 }}>
            <button onClick={() => quickAdd('today')} style={{ padding:'5px 9px', borderRadius:8, border:`1px solid rgba(${rgb},0.3)`, background:`rgba(${rgb},0.14)`, color:t.accent, fontSize:10, fontWeight:700, cursor:'pointer' }}>+ Heute</button>
            <button onClick={() => quickAdd('focus')} style={{ padding:'5px 9px', borderRadius:8, border:'1px solid rgba(255,255,255,0.14)', background:'rgba(255,255,255,0.06)', color:'inherit', fontSize:10, fontWeight:700, cursor:'pointer' }}>+ Fokus</button>
            <button onClick={() => quickAdd('bug')} style={{ padding:'5px 9px', borderRadius:8, border:'1px solid rgba(255,69,58,0.35)', background:'rgba(255,69,58,0.12)', color:'#FF453A', fontSize:10, fontWeight:700, cursor:'pointer' }}>+ Bugfix</button>
          </div>
                <div>
                  <div style={{ fontSize:10, opacity:0.45, marginBottom:5, fontWeight:700, textTransform:'uppercase', letterSpacing:0.5 }}>Priorität</div>
                  <div style={{ display:'flex', gap:5 }}>
                    {(['low','mid','high'] as const).map((priorityKey) => (
                      <button key={priorityKey} onClick={() => setFilterPri((previous) => previous.includes(priorityKey) ? previous.filter((entry) => entry !== priorityKey) : [...previous, priorityKey])} style={{ padding:'4px 10px', borderRadius:7, border:`1px solid ${filterPri.includes(priorityKey)?PRIORITY_COLOR[priorityKey]:'rgba(255,255,255,0.1)'}`, background:filterPri.includes(priorityKey)?`${PRIORITY_COLOR[priorityKey]}20`:'transparent', cursor:'pointer', fontSize:11, color:filterPri.includes(priorityKey)?PRIORITY_COLOR[priorityKey]:'inherit' }}>
                        {PRIORITY_LABEL[priorityKey]}
                      </button>
                    ))}
                  </div>
                </div>
                {allTags.length > 0 && <label className="tb-filter-tag">Tag
                  <select value={filterTag} onChange={event => setFilterTag(event.currentTarget.value)}>
                    <option value="">Alle Tags</option>
                    {allTags.map(tag => <option key={tag} value={tag}>{taskTag(tag)}</option>)}
                  </select>
                </label>}
                <button onClick={() => { setFilterPri([]); setFilterTag('') }} style={{ alignSelf:'flex-end', padding:'4px 10px', borderRadius:7, background:'rgba(255,69,58,0.1)', border:'1px solid rgba(255,69,58,0.2)', cursor:'pointer', fontSize:11, color:'#ff453a' }}>
                  Zurücksetzen
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <StatsBar stats={stats} visible={visible} />


        <div className="nx-tasks-board" data-nx-plasma-motion="interaction" style={{ flex:1, display:'flex', gap:10, padding:10, overflow:'visible', minHeight:0 }}>
          {COLS.map((column) => {
            if (!showDone && column.id === 'done') return null

            const items = columns[column.id]

            return (
              <div key={column.id} className="nx-tasks-column tb-column" style={{'--column-hue':column.color} as React.CSSProperties}>
                <div className="tb-head">
                  <i/><strong>{column.label}</strong><span>{items.length}</span>
                  <InteractiveIconButton className="tb-add" motionId={`task-col-add-${column.id}`} aria-haspopup="dialog"
                    aria-label={`Aufgabe hinzufügen · ${column.label}`} title={`Aufgabe hinzufügen · ${column.label}`}
                    intent="accent" idleOpacity={1} radius={8} style={{ padding: '4px 8px' }}
                    onClick={event => { event.currentTarget.focus({ preventScroll: true }); setNewStatus(column.id) }}>
                    <Plus size={17} aria-hidden="true"/><span className="tb-add-label">Hinzufügen</span>
                  </InteractiveIconButton>
                </div>

                <div className="nx-tasks-column-list" style={{ flex:1, overflowY:'auto', padding:'4px 8px 10px' }}>
                  <DropCol id={column.id}>
                    {items.length <= 12 ? items.map(renderCard) : items.map((row, index) => (
                      <TaskCardSlot key={row.task.id} row={row} initial={index < initialCardCount} renderCard={renderCard} />
                    ))}
                  </DropCol>
                </div>
              </div>
            )
          })}
        </div>
        {reviewing && <dialog ref={reviewRef} className="tb-review" aria-label="Auswahl prüfen" onCancel={() => setReviewing(false)}>
          <div className="tb-heading"><CheckSquare size={21}/>Auswahl prüfen<button onClick={() => setReviewing(false)} aria-label="Schließen"><X size={18}/></button></div>
          <p>{review.length} von {selectedCount} ausgewählt. Das Löschen kann nicht rückgängig gemacht werden.</p>
          {hidden > 0 && <p className="tb-warning"><AlertCircle size={17}/> {hidden} nicht mehr sichtbar. Bitte die Auswahl erneut prüfen.</p>}
          <div className="tb-review-list">{selectedTaskIds.map(id => {
            const item = taskMap.get(id)
            return item && <label key={id}>
              <input type="checkbox" checked={review.includes(id)} onChange={e => setReview(e.currentTarget.checked ? [...review, id] : review.filter(key => key !== id))}/>
              <div>{item.title}<small>{COLS.find(col => col.id === item.status)?.label}</small></div>
              <small>{selectedIds.has(id) ? 'Sichtbar' : 'Ausgeblendet'}</small>
            </label>
          })}</div>
          <footer><button onClick={() => setReviewing(false)}>Abbrechen</button>
            <button disabled={!review.length || hidden > 0} onClick={batchDelete}><Trash2 size={16}/> {review.length} {review.length === 1 ? 'Aufgabe' : 'Aufgaben'} löschen</button></footer>
        </dialog>}
      </div>

      {previewId && active && <TaskPreview id={previewId} tasks={taskMap} folders={folders || []}
        catalog={{ notes, canvases: previewCanvases || [] } as unknown as EntityCatalog}
        renderMarkdown={source => <ReactMarkdown remarkPlugins={[remarkGfm]} {...previewMarkdown}>{source}</ReactMarkdown>}
        planning={planning} reminders={reminders} onClose={() => setPreviewId(null)} onEdit={setEditId}
        onOpen={setView ? ref => ref.kind === 'reminder' ? openProductTarget(ref, setView) : openContext(ref, setView) : undefined}/>}
      <AnimatePresence>
        {newStatus && <TaskModal key="new" onClose={() => setNewStatus(null)} status={newStatus} setView={setView} />}
        {editId && <TaskModal key={editId} task={editTask} onClose={() => setEditId(null)} setView={setView} />}
      </AnimatePresence>
    </DndProvider>
  )
}
