import { usePlanning } from '../../store/planningStore'
import { zonedDate } from '@nexus/core/planning/domain'
import { openTaskEditor } from '../../views/tasks/taskNavigation'
import { WorkspacePicker } from '../../app/WorkspacePicker'
import { workspace, localWorkspace } from '../../app/mobileWorkspace'
import React, { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, Command, Layers, Moon, Plus, Search, Sparkles, Sun, Terminal } from 'lucide-react'
import { openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { useApp } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { useTerminal } from '../../store/terminalStore'
import { useTheme } from '../../store/themeStore'
import { openMobileContext } from '../../views/product/MobileContext'
import { openProductTarget } from '../../app/useProductNavigation'
import { MobileSheet } from './MobileViewContract'
import { destinations, orderedViews, isAvailable } from './destinations'
import type { View } from '../Sidebar'

const DotSheet = React.lazy(() => import('../../views/dots/DotSheet').then(module => ({ default: module.DotSheet })))

type Navigate = (id: View) => void
type Hit = { title: string; view: View; detail?: string; run: () => void }

function WorkspaceSearch({ navigate, available }: { navigate: Navigate; available: View[] }) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(24)
  const term = useDeferredValue(query.trim().toLocaleLowerCase())
  const notes = useApp(s => s.notes), tasks = useApp(s => s.tasks)
  const reminders = useApp(s => s.reminders), codes = useApp(s => s.codes)
  const canvases = useCanvas(s => s.canvases)
  const { events } = usePlanning()
  const hits = useMemo(() => {
    const results: Hit[] = []
    const add = (hit: Hit, text?: string) => {
      if (!isAvailable(hit.view, available)) return
      if (!term || hit.title.toLocaleLowerCase().includes(term) || text?.toLocaleLowerCase().includes(term)) results.push(hit)
    }
    for (const id of orderedViews) add({ title: destinations[id].label, view: id, detail: destinations[id].hint, run: () => navigate(id) }, id + ' ' + destinations[id].hint)
    if (!term) return results
    for (const n of notes) add({ title: n.title || 'Ohne Titel', view: 'notes', run: () => openMobileContext({ kind: 'note', id: n.id }, navigate) }, (n.tags || []).join(' ') + ' ' + n.content)
    for (const task of tasks) add({ title: task.title, view: 'tasks', run: () => openProductTarget({ kind: 'task', id: task.id }, navigate) }, task.desc + ' ' + (task.notes || '') + ' ' + (task.tags || []).join(' '))
    for (const r of reminders) add({ title: r.title, view: 'reminders', run: () => openProductTarget({ kind: 'reminder', id: r.id }, navigate) }, [r.msg, r.notes].join(' '))
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    for (const event of events) {
      if (!event.title.toLocaleLowerCase().includes(term)) continue
      const day = zonedDate(event.start, zone)
      add({ title: event.title, view: 'calendar', detail: 'Agenda · ' + day.split('-').reverse().join('.'),
        run: () => openProductTarget({ kind: 'agenda', day }, navigate) })
    }
    for (const c of canvases) {
      add({ title: c.name, view: 'canvas', run: () => openMobileContext({ kind: 'canvas', id: c.id }, navigate) })
      for (const node of c.nodes) add({ title: node.title || 'Knoten', view: 'canvas', detail: c.name, run: () => openMobileContext({ kind: 'canvas-node', canvasId: c.id, id: node.id }, navigate) }, node.content)
    }
    for (const file of codes) add({ title: file.name, view: 'code', run: () => { useApp.getState().openCode(file.id); navigate('code') } })
    return results
  }, [term, notes, tasks, reminders, codes, canvases, events, available, navigate])

  return <div className="nx-command-list">
    <label className="nx-search-bar"><Search size={19}/><input data-initial-focus type="search" value={query} aria-label="Workspace durchsuchen"
      onChange={event => { setQuery(event.target.value); setLimit(24) }} placeholder="Inhalte und Bereiche" /></label>
    {term && <p role="status">{hits.length ? hits.length + ' Treffer' : 'Keine Treffer in diesem Workspace.'}</p>}
    {hits.slice(0, limit).map(({ title, view, run, detail }, index) => {
      const { icon: Icon, label } = destinations[view]
      return <button type="button" className="nx-result" key={index} onClick={run}>
        <Icon size={20}/><span>{title}<small>{detail || label}</small></span><ArrowUpRight size={17}/>
      </button>
    })}
    {hits.length > limit && <button className="nx-text-button" onClick={() => setLimit(limit + 24)}>Weitere Treffer</button>}
  </div>
}

const createItems = [
  ['task', 'tasks', 'Aufgabe'], ['event', 'calendar', 'Termin'],
  ['note', 'notes', 'Notiz'], ['reminder', 'reminders', 'Erinnerung'],
] as const

export function MobileCommandBar({ available, view, navigate, searchOpen, setSearchOpen }: {
  available: View[]; view: View; navigate: Navigate; searchOpen: boolean; setSearchOpen: (open: boolean) => void
}) {
  const [dots, setDots] = useState(false)
  const [panel, setPanel] = useState<'new' | 'menu' | null>(null)
  useEffect(() => {
    const open = () => setDots(true)
    window.addEventListener('nx-open-dots', open)
    return () => window.removeEventListener('nx-open-dots', open)
  }, [])
  const mode = useTheme(s => s.mode)
  const close = () => { setPanel(null); setSearchOpen(false) }
  const go = (id: View) => { close(); navigate(id) }
  useEffect(() => { setDots(false); setPanel(null); setSearchOpen(false) }, [view, setSearchOpen])
  return <>
    <header className="nx-command-bar">
      <button className="nx-workspace-button" type="button" onClick={() => setPanel('menu')} aria-haspopup="dialog">
        <Layers size={23} strokeWidth={2.25}/><span>{localWorkspace ? 'Nexus' : workspace.name}</span><ChevronDown size={16}/>
      </button>
      <button type="button" className="nx-touch-icon" aria-label="ChatGPT Dots" aria-haspopup="dialog" onClick={() => setDots(true)}><Sparkles size={20}/></button>
      <button type="button" className="nx-touch-icon" aria-label="Suchen" onClick={() => setSearchOpen(true)}><Search size={21}/></button>
      <button type="button" className="nx-touch-icon nx-create" aria-label="Neu erstellen" onClick={() => setPanel('new')}><Plus size={23}/></button>
    </header>
    {dots && <React.Suspense fallback={<MobileSheet open title="ChatGPT Dots" onClose={() => setDots(false)}><p role="status">Wird geladen …</p></MobileSheet>}>
      <DotSheet available={available} view={view} navigate={navigate} close={() => setDots(false)}/>
    </React.Suspense>}
    <MobileSheet open={searchOpen || !!panel} onClose={close} title={searchOpen ? 'Suche' : panel === 'new' ? 'Neu erstellen' : 'Workspace'}>
      {searchOpen ? <WorkspaceSearch available={available} navigate={go}/> : panel === 'new' ?
        <div className="nx-destinations">
          {createItems.map(([kind, id, label]) => {
            if (!isAvailable(id, available)) return null
            const Icon = destinations[id].icon
            return <button key={kind} onClick={() => {
              if (workspaceOperation.isActive()) return
              close()
              if (kind === 'task') openTaskEditor(navigate)
              else openApplicationCapture('mobile', kind, navigate)
            }}><Icon size={21}/>{label}</button>
          })}
          {available.includes('canvas') && <NewCanvas go={go}/>}
        </div> : <><WorkspacePicker/><div className="nx-destinations">
          {(['files', 'settings', 'info'] as const).filter(id => available.includes(id)).map(id => {
            const { icon: Icon, label } = destinations[id]
            return <button key={id} onClick={() => go(id)}><Icon size={20}/>{label}</button>
          })}
          <button onClick={() => { useTheme.getState().setMode(mode === 'light' ? 'dark' : 'light'); close() }}>
            {mode === 'light' ? <Moon size={20}/> : <Sun size={20}/>}{mode === 'light' ? 'Dunkel' : 'Hell'}
          </button>
          <button onClick={() => { close(); useTerminal.getState().setOpen(true) }}><Terminal size={20}/>Terminal</button>
          <button onClick={() => { setPanel(null); setSearchOpen(true) }}><Command size={20}/>Suchen</button>
        </div></>}
    </MobileSheet>
  </>
}

function NewCanvas({ go }: { go: Navigate }) {
  const [name, setName] = useState<string | null>(null)
  const Icon = destinations.canvas.icon
  if (name === null) return <button onClick={() => setName('')}><Icon size={20}/>Canvas</button>
  return <form className="nx-new-canvas" onSubmit={event => {
    event.preventDefault()
    if (!name.trim() || workspaceOperation.isActive()) return
    useCanvas.getState().addCanvas(name.trim())
    go('canvas')
  }}>
    <input autoFocus aria-label="Canvas-Name" placeholder="Canvas-Name" value={name} onChange={e => setName(e.target.value)}/>
    <button disabled={!name.trim()}>Erstellen</button>
  </form>
}
