import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './tasks/tasks.css'
import { ArrowDownUp, CalendarDays, Bell, CalendarClock, CheckCircle2, CheckSquare, Circle, CircleDashed, Clock3, Ellipsis, Eye, Filter, Flag, ListChecks, LockKeyhole, Plus, Search, Square, Trash2 } from 'lucide-react'
import { taskRevision, type TaskRecord } from '@nexus/core/planning/domain'
import { MobileSheet, MobileStickyBar } from '../components/mobile/MobileViewContract'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { TaskPreview, previewMarkdown } from '@nexus/core/planning/TaskPreview'
import { taskExcerpt, taskTag } from '@nexus/core/planning/taskExcerpt'
import type { EntityCatalog } from '@nexus/core/planning/entityLinks'
import { useCanvas } from '../store/canvasStore'
import { openMobileContext } from './product/MobileContext'
import { openProductTarget, useProductNavigationTarget } from '../app/useProductNavigation'
import { usePlanning, planningCommands, planningStore } from '../store/planningStore'
import { useApp, type Task } from '../store/appStore'
import { useProductOverview } from './product/useProductOverview'
import { NavigationNotice, planTask, ProductStatus, type Navigate } from './product/MobileProductParts'
import { useOrganizer, useSavedChoice, useShortcuts, ViewPicker } from './planning/organizer'
import { modeLabels, modes, priorities, statuses, taskSelection, taskFilter, taskLanes, templates, type Mode } from './tasks/taskModel'
import { localDay } from './dashboard/mobilePulse'
import { TaskEditor } from './tasks/TaskEditor'
import { formatDeadline } from './tasks/taskDeadline'
import { useTaskEditorRequest } from './tasks/taskNavigation'

type Tool = 'options' | 'batch' | 'filters' | null
type Editing = { id?: string; template?: keyof typeof templates }
const lanes = ['all','todo','doing','done'] as const
const labels = { all:'Alle', ...statuses, done:'Fertig' }

export function TasksView({setView}: {setView?: Navigate} = {}) {
  const {generation} = useOrganizer()
  return <Tasks key={generation} navigate={setView}/>
}

function Tasks({navigate}: {navigate?: Navigate}) {
  const {active, frozen} = useOrganizer()
  const overview = useProductOverview()
  const tasks = useApp(state => state.tasks)
  const reminders = useApp(state => state.reminders)
  const [mode, setMode] = useSavedChoice('nx-mobile-tasks-work-mode-v1', modes, 'board')
  const [lane,setLane] = useState<typeof lanes[number]>('all')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const previewCanvases = useCanvas(state => previewId ? state.canvases : null)
  const folders = useApp(state => previewId ? state.folders : null)
  const notes = useApp(state => previewId ? state.notes : null)
  useEffect(() => { if (!active) setPreviewId(null) }, [active])
  const [tool,setTool] = useState<Tool>(null)
  const [priority,setPriority] = useState<Task['priority'][]>([])
  const [tag,setTag] = useState('')
  const [query,setQuery] = useState('')
  const [searchOpen,setSearchOpen] = useState(false)
  const [showDone,setShowDone] = useState(true)
  const [selecting,setSelecting] = useState(false)
  const [selected,setSelected] = useState<string[]>([])
  const [newTag,setNewTag] = useState('')
  const [deleteIds,setDeleteIds] = useState<string[] | null>(null)
  const [limit,setLimit] = useState(35)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const locked = busy || frozen
  const byId = useMemo(() => new Map(tasks.map(task => [task.id,task])), [tasks])
  const counts = useMemo(() => {
    const counts = new Map<string,number>()
    for (const reminder of reminders) if (reminder.linkedTaskId && !reminder.done) counts.set(reminder.linkedTaskId,(counts.get(reminder.linkedTaskId) || 0) + 1)
    return counts
  }, [reminders])
  const reasons = useMemo(() => new Map(overview.overview?.attention.flatMap(item => item.target.kind === 'task' ? [[item.target.id,item.reasons] as const] : [])), [overview.overview])
  const tags = useMemo(() => Array.from(new Set(tasks.flatMap(task => task.tags || []))).sort(), [tasks])
  const filtered = useMemo(() => taskFilter(tasks,reasons,mode,query,priority,tag), [tasks,reasons,mode,query,priority,tag])
  const buckets = useMemo(() => taskLanes(filtered, showDone), [filtered, showDone])
  const [sort, setSort] = useState('default')
  const [expandDone,setExpandDone] = useState(false)
  const { blocks, durations } = usePlanning()
  const day = overview.overview?.day
  const planned = useMemo(() => {
    const slots = new Map<string, typeof blocks[number]>()
    for (const block of blocks) {
      if (block.state !== 'active' || localDay(new Date(block.start)) !== day) continue
      const first = slots.get(block.taskId)
      if (!first || Date.parse(first.start) > Date.parse(block.start)) slots.set(block.taskId, block)
    }
    return slots
  }, [blocks, day])
  const grouped = useMemo(() => {
    const today: Task[] = [], later: Task[] = [], finished: Task[] = []
    for (const item of buckets[lane]) {
      if (lane === 'all' && item.status === 'done') finished.push(item)
      else if (item.status !== 'done' && planned.has(item.id)) today.push(item)
      else later.push(item)
    }
    today.sort((a,b) => Date.parse(planned.get(a.id)!.start) - Date.parse(planned.get(b.id)!.start))
    const weight = { high:0, mid:1, low:2 }
    if (sort === 'priority') later.sort((a,b) => weight[a.priority] - weight[b.priority])
    if (sort === 'deadline') later.sort((a,b) => (Date.parse(a.deadline || '') || Infinity) - (Date.parse(b.deadline || '') || Infinity))
    if (sort === 'title') later.sort((a,b) => a.title.localeCompare(b.title,'de-DE'))
    return { today, later, finished }
  }, [buckets, lane, planned, sort])
  const visible = [...grouped.today, ...grouped.later, ...(expandDone ? grouped.finished : [])]
  const slotTime = (iso:string) => new Date(iso).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})
  const done = tasks.filter(task => task.status === 'done').length
  const edited = editing?.id ? byId.get(editing.id) : undefined
  const hasFilters = mode !== 'board' || Boolean(priority.length || tag || query.trim()) || !showDone
  const matchCount = buckets[lane].length
  const detail = hasFilters || lane !== 'all' ? matchCount + ' Treffer' : (tasks.length - done) + ' offen'
  const page = visible.slice(0,limit)
  const { selection, confirmDelete } = taskSelection(page, selected, deleteIds)
  const picked = new Set(selection)
  const batchIds = useRef<Set<string>>(new Set())
  useLayoutEffect(() => {
    batchIds.current = active && !frozen && selecting ? picked : new Set()
    return () => { batchIds.current = new Set() }
  })
  // Remove hidden selections permanently. Clearing a filter must never reselect them.
  useEffect(() => {
    if (selection.length !== selected.length) setSelected(selection)
    if (deleteIds && !confirmDelete) setDeleteIds(null)
    if (tool === 'batch' && (!selection.length || !active)) setTool(null)
  }, [selection, selected, deleteIds, confirmDelete, tool, active])
  const navigationMessage = useProductNavigationTarget('task', target => {
    if (useApp.getState().tasks.filter(task => task.id === target.id).length !== 1) return false
    setTool(null)
    setPreviewId(null)
    setEditing({id:target.id})
    return true
  })
  function toggleBatch() {
    setTool(null)
    setSelecting(!selecting)
    setSelected([])
    setDeleteIds(null)
  }
  function toggle(id: string) {
    setSelected(picked.has(id) ? selection.filter(value => value !== id) : [...selection,id])
  }
  function chooseMode(value: Mode) {
    setMode(value)
    setLane('all')
    setLimit(35)
  }
  function reset() {
    chooseMode('board')
    setShowDone(true)
    setPriority([])
    setTag('')
    setQuery('')
  }
  function create(template?: keyof typeof templates) {
    setTool(null)
    setEditing({template})
  }
  useTaskEditorRequest(active && !locked, () => {
    // Keep an existing draft if it was left open during cross-view navigation.
    if (!editing && !previewId) create()
  })
  useShortcuts(active && !locked && !editing && !previewId && !tool, key => {
    const shortcut = modes[Number(key) - 1]
    if (shortcut) chooseMode(shortcut)
    if (key === 'b') toggleBatch()
    if (key === 'h') { setShowDone(!showDone); setLane('all') }
    if (key === 'n') create()
    if (key === 't') create('today')
    if (key === 'e') create('focus')
    if (key === 'g') create('bug')
    if (key === 'f') { setSearchOpen(true); requestAnimationFrame(() => search.current?.focus()) }
  })
  function batchChange(patch: ((task: Task) => Partial<Task>) | null) {
    if (locked || !active || !selection.length || (!patch && !confirmDelete)) return
    // Reject a stale dialog while a concurrent sync is changing the visible list.
    if (tasks !== useApp.getState().tasks) { setDeleteIds(null); return }
    const updated = new Date().toISOString()
    useApp.setState(state => ({
      tasks: patch ? state.tasks.map(task => picked.has(task.id) ? {...task, ...patch(task), updated} : task)
        : state.tasks.filter(task => !picked.has(task.id)),
    }))
    toggleBatch()
    setNewTag('')
  }
  async function complete(ids: string[]) {
    if (locked) return
    setBusy(true)
    setError('')
    const generation = planningStore.getSnapshot().generation
    const batch = selecting
    try {
      for (const id of ids) {
        if (batch && !batchIds.current.has(id)) continue
        const task = useApp.getState().tasks.find(item => item.id === id)
        if (!task || task.status === 'done') continue
        const result = await planningCommands.execute({
          kind:'complete-task', taskId:id, key:crypto.randomUUID(),
          expected:{ generation, revision:planningStore.getSnapshot().revision, taskRevision:taskRevision(task as unknown as TaskRecord) },
        })
        if (result.ok === false) { setError(result.message); return }
      }
      if (selecting) toggleBatch()
    } catch { setError('Abschluss nicht bestätigt. Bitte prüfe die Aufgaben.') }
    finally { setBusy(false) }
  }
  return <><div className="nx-organizer screen custom-scrollbar nt-tasks">
    <header className="organizer-bar">
      <ViewPicker title="Aufgaben" detail={detail}>
        <select aria-label="Ansicht" value={mode} onChange={event => chooseMode(event.target.value as Mode)}>
          {modes.map(value => <option value={value} key={value}>{modeLabels[value]}</option>)}
        </select>
      </ViewPicker>
      <button className="icon" aria-label="Aufgaben durchsuchen" aria-expanded={searchOpen} onClick={() => {setSearchOpen(!searchOpen); setQuery(''); if (!searchOpen) requestAnimationFrame(() => search.current?.focus())}}><Search size={20}/></button>
      <button className="icon" aria-label="Aufgaben filtern" aria-pressed={hasFilters} onClick={() => setTool('filters')}><Filter size={19}/></button>
      <button className="icon" aria-label="Aufgabenmenü" onClick={() => setTool('options')}><Ellipsis size={22}/></button>
      <button className="icon primary" aria-label="Neue Aufgabe" disabled={locked} onClick={() => create()}><Plus size={22}/></button>
    </header>
    <NavigationNotice message={navigationMessage || error}/>
    <ProductStatus state={overview}/>
    {searchOpen && <div className="toolbar"><input ref={search} type="search" aria-label="Aufgaben durchsuchen" value={query} onChange={event => setQuery(event.target.value)} placeholder="Titel, Beschreibung oder Tag"/></div>}
    <div className="nt-lanes" role="group" aria-label="Aufgabenstatus">
      {lanes.filter(id => id !== 'done' || mode === 'board' && showDone).map(id => (
        <button key={id} type="button" aria-pressed={lane === id} data-status={id}
          onClick={() => {setLane(id); setLimit(35)}}>
          {labels[id]}<span>· {buckets[id].length}</span>
        </button>
      ))}
    </div>
    {hasFilters && <div className="nt-filters">
      <span>{[mode !== 'board' && modeLabels[mode], ...priority.map(key => priorities[key]),
        tag && '#' + tag, !showDone && 'Ohne erledigte', query.trim() && '„' + query.trim() + '“'].filter(Boolean).join(' · ')}</span>
      <button className="bare" onClick={reset}>Zurücksetzen</button>
    </div>}
    <div className="group">
      {!matchCount ? <div className="empty">
        <CheckSquare size={34}/>
        <h3>{!tasks.length ? 'Noch keine Aufgaben' : 'Keine Aufgaben in dieser Ansicht'}</h3>
        {tasks.length > 0 && <button onClick={reset}>Alle anzeigen</button>}
        <button className="primary" onClick={() => create()} disabled={locked}><Plus size={18}/>Aufgabe erstellen</button>
      </div> : <div className="task-list">
        {page.map((task,index) => {
          const finished = task.status === 'done'
          const facts = reasons.get(task.id)
          const Icon = selecting ? picked.has(task.id) ? CheckSquare : Square : finished ? CheckCircle2 : task.status === 'doing' ? CircleDashed : Circle
          const deadline = formatDeadline(task)
          const title = taskExcerpt(task.title, 210) || task.title
          const summary = taskExcerpt(task.desc || '')
          const steps = task.subtasks || []
          const checked = steps.filter(item => item.done).length
          const slot = planned.get(task.id)
          const duration = Number((task as Task & { durationMinutes?:number }).durationMinutes ?? durations[task.id])
          return <div key={task.id}>
            {index === 0 && !!grouped.today.length && <div className="ny-heading"><h3>Heute geplant</h3>
              <button className="bare" onClick={() => navigate?.('calendar')}><CalendarDays size={16}/>Agenda</button>
            </div>}
            {index === grouped.today.length && !!grouped.later.length && <div className="ny-heading">
              <h3>{lane === 'done' ? 'Erledigt' : grouped.today.length ? 'Weitere Aufgaben' : 'Aufgaben'}</h3>
              <label className="ny-sort"><ArrowDownUp size={16}/>Sortieren
                <select aria-label="Aufgaben sortieren" value={sort} onChange={event => setSort(event.target.value)}>
                  <option value="default">Standard</option><option value="priority">Priorität</option>
                  <option value="deadline">Frist</option><option value="title">Titel</option>
                </select>
              </label>
            </div>}
            {index === grouped.today.length + grouped.later.length && <button className="bare" onClick={() => setExpandDone(false)} aria-expanded>Erledigt · {grouped.finished.length} ausblenden</button>}
            <article data-scheduled={Boolean(slot && !finished)} data-status={task.status} data-selected={picked.has(task.id)}>
            <div className="nt-line">
              <button className="icon bare nt-check" disabled={locked}
                aria-label={(selecting ? 'Auswählen ' : finished ? 'Wieder öffnen ' : 'Abschließen ') + task.title} aria-pressed={selecting ? picked.has(task.id) : undefined}
                onClick={() => selecting ? toggle(task.id) : finished ? useApp.getState().moveTask(task.id,'todo') : void complete([task.id])}><Icon size={24}/></button>
              <button className="identity" disabled={locked} onClick={() => selecting ? toggle(task.id) : setEditing({id:task.id})}>
                <span className={finished ? 'nt-title checked' : 'nt-title'}>{title}</span>
                {summary && title !== summary && <span className="sub nt-excerpt">{summary}</span>}
              </button>
              <button type="button" className="icon bare nt-preview" aria-haspopup="dialog"
                aria-label={'Vorschau für ' + task.title} onClick={event => { event.currentTarget.focus({ preventScroll: true }); setPreviewId(task.id) }}><Eye size={21}/></button>
            </div>
            <div className="nt-details">
              {slot && !finished ? <span className="ny-slot"><Clock3 size={14}/>{slotTime(slot.start)}–{slotTime(slot.end)}</span> :
                task.status === 'doing' ? <span className="nt-status"><CircleDashed size={14}/>{statuses.doing}</span> : null}
              {task.priority !== 'mid' && <span data-priority={task.priority}><Flag size={14}/>{priorities[task.priority]}</span>}
              {!slot && duration > 0 && <span><Clock3 size={14}/>{duration} Min.</span>}
              {facts?.includes('blocked') && <span><LockKeyhole size={14}/>Blockiert</span>}
              {counts.has(task.id) && <span><Bell size={14} aria-label="Erinnerungen"/>{counts.get(task.id)}</span>}
              {deadline && <span className={facts?.includes('overdue') ? 'danger' : undefined}><Flag size={14}/>{facts?.includes('overdue') ? 'Überfällig · ' : 'Frist '}{deadline}</span>}
              {task.tags?.slice(0,2).map((value,index) => <span className="nt-tag" key={index}>{taskTag(value)}</span>)}
              {task.tags?.length > 2 && <span>+{task.tags.length - 2}</span>}
              {!selecting && !finished && <button className="icon bare nt-schedule" disabled={locked || !navigate}
                aria-label={'Zeit planen für ' + task.title} onClick={() => planTask(task.id,navigate)}><CalendarClock size={19}/></button>}
            </div>
            {!!steps.length && !selecting && <details className="nt-steps">
              <summary aria-label={'Teilaufgaben von ' + task.title + ', ' + checked + ' von ' + steps.length + ' erledigt'}>
                <ListChecks size={17}/>Teilaufgaben
                <span className="nt-track" aria-hidden><span style={{width: 100 * checked / steps.length + '%'}}/></span>
                <span>{checked}/{steps.length}</span>
              </summary>
              {steps.map(step => <label key={step.id}>
                <input type="checkbox" checked={step.done} disabled={locked || finished}
                  onChange={() => {
                    const store = useApp.getState()
                    const current = store.tasks.find(item => item.id === task.id)
                    if (current && current.status !== 'done' && !locked) {
                      store.updateTask(task.id, { subtasks: current.subtasks.map(item =>
                        item.id === step.id ? { ...item, done: !item.done } : item) })
                    }
                  }}/>
                <span className={step.done ? 'checked' : undefined}>{step.title}</span>
              </label>)}
            </details>}
          </article></div>
        })}
        {!!grouped.finished.length && !expandDone && <button className="bare ny-finished" onClick={() => setExpandDone(true)} aria-expanded={false}>Erledigt · {grouped.finished.length} anzeigen</button>}
      </div>}
      {visible.length > limit && <button className="more" onClick={() => setLimit(limit + 35)}>Weitere Aufgaben</button>}
    </div>
    {selecting && <MobileStickyBar><div className="row spread wrap">
      <button onClick={() => setSelected(page.map(task => task.id))}>Alle sichtbaren</button>
      <button className="primary" disabled={!selection.length || locked} onClick={() => {setDeleteIds(null); setTool('batch')}}>{selection.length} bearbeiten</button>
      <button className="bare" onClick={toggleBatch}>Abbrechen</button>
    </div></MobileStickyBar>}
    {editing && (!editing.id || edited) && <TaskEditor key={editing.id || 'new'} task={edited} template={editing.template} navigate={navigate} frozen={locked} initialStatus={lane === 'doing' ? 'doing' : 'todo'}
      onClose={() => setEditing(null)} onSaved={status => {if (!edited) reset(); else if (lane !== 'all' && status !== lane) setLane('all'); setEditing(null)}}/>}
    <MobileSheet open={!!tool} title={tool === 'filters' ? 'Aufgaben filtern' : tool === 'batch' ? selection.length + ' ausgewählt' : 'Aufgabenmenü'} onClose={() => {setTool(null); setDeleteIds(null)}}>
      <div className="nx-organizer stack">
        {tool === 'options' && <>
          <button disabled={!tasks.length || locked} onClick={toggleBatch}><ListChecks size={18}/>{selecting ? 'Auswahl beenden' : 'Mehrere auswählen'}</button>
          {tasks.length > 0 && <div><small>{done} von {tasks.length} Aufgaben erledigt</small><div className="progress" aria-hidden><div style={{width:100 * done / tasks.length + '%'}}/></div></div>}
          <h3>Vorlagen</h3>
          {Object.entries(templates).map(([id,item]) => <button className="identity" key={id} disabled={locked} onClick={() => create(id as keyof typeof templates)}>{item.title}<span className="sub">{item.desc}</span></button>)}
        </>}
        {tool === 'filters' && <>
          <h3>Priorität</h3>
          <div className="row wrap">{Object.entries(priorities).map(([id,label]) => {
            const value = id as Task['priority']
            return <button key={id} aria-pressed={priority.includes(value)} onClick={() => setPriority(priority.includes(value) ? priority.filter(item => item !== value) : [...priority,value])}>{label}</button>
          })}</div>
          <label>Tag<select value={tag} onChange={event => setTag(event.target.value)}><option value="">Alle Tags</option>{tags.map(item => <option key={item}>{item}</option>)}</select></label>
          <label><input type="checkbox" checked={showDone} onChange={event => {setShowDone(event.target.checked); setLane('all')}}/>Erledigte in der Übersicht anzeigen</label>
          <div className="foot"><button onClick={reset}>Zurücksetzen</button><button className="primary" onClick={() => setTool(null)}>{matchCount} anzeigen</button></div>
        </>}
        {tool === 'batch' && <>
          {error && <p role="alert">{error}</p>}
          <h3>Status ändern</h3>
          <div className="row wrap">{Object.entries(statuses).map(([id,label]) => <button key={id} disabled={locked} onClick={() => id === 'done' ? void complete(selection) : batchChange(() => ({status:id as Task['status']}))}>{label}</button>)}</div>
          <h3>Priorität ändern</h3>
          <div className="row wrap">{Object.entries(priorities).map(([id,label]) => <button key={id} disabled={locked} onClick={() => batchChange(() => ({priority:id as Task['priority']}))}>{label}</button>)}</div>
          <div className="row"><input aria-label="Tag" placeholder="Neuer Tag" value={newTag} onChange={event => setNewTag(event.target.value)}/>
            <button disabled={locked || !newTag.trim().replace(/^#/,'')} onClick={() => batchChange(task => ({tags:[...new Set([...(task.tags || []),newTag.trim().replace(/^#/,'')])]}))}>Hinzufügen</button>
          </div>
          {!confirmDelete ? <button className="danger" disabled={locked} onClick={() => setDeleteIds(selection)}><Trash2 size={17}/>Löschen</button> : <>
            <p>Alle {selection.length} ausgewählten Aufgaben und ihre Teilaufgaben löschen?</p>
            <div className="foot"><button onClick={() => setDeleteIds(null)}>Abbrechen</button><button className="danger" disabled={locked} onClick={() => batchChange(null)}>Löschen</button></div>
          </>}
        </>}
      </div>
    </MobileSheet>
  </div>
    {previewId && active && <TaskPreview id={previewId} tasks={byId} folders={folders || []}
      catalog={{ notes: notes || [], canvases: previewCanvases || [] } as unknown as EntityCatalog}
      renderMarkdown={source => <ReactMarkdown remarkPlugins={[remarkGfm]} {...previewMarkdown}>{source}</ReactMarkdown>}
      planning={{ blocks, durations }} reminders={reminders} onClose={() => setPreviewId(null)}
      onEdit={locked ? undefined : id => setEditing({ id })}
      onOpen={navigate && !locked ? ref => ref.kind === 'reminder' ? openProductTarget(ref, navigate) : openMobileContext(ref, navigate) : undefined}/>}
  </>
}
