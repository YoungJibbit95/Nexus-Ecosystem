import { MobileSpotlight } from './MobileSpotlight'
import { openTaskEditor } from '../../views/tasks/taskNavigation'
import { WorkspacePicker } from '../../app/WorkspacePicker'
import React, { useEffect, useState } from 'react'
import { Command, Moon, Sun, Terminal } from 'lucide-react'
import { openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { useCanvas } from '../../store/canvasStore'
import { useTerminal } from '../../store/terminalStore'
import { useTheme } from '../../store/themeStore'
import { MobileSheet } from './MobileViewContract'
import { destinations, isAvailable } from './destinations'
import type { View } from '../Sidebar'

const DotSheet = React.lazy(() => import('../../views/dots/DotSheet').then(module => ({ default: module.DotSheet })))

type Navigate = (id: View) => void
const createItems = [
  ['task', 'tasks', 'Aufgabe'], ['event', 'calendar', 'Termin'],
  ['note', 'notes', 'Notiz'], ['reminder', 'reminders', 'Erinnerung'],
] as const

export function MobileCommandBar({ authorize, available, view, navigate, searchOpen, setSearchOpen, initialQuery }: {
  authorize: (view: View) => Promise<boolean>; available: View[]; view: View; initialQuery: string; navigate: Navigate; searchOpen: boolean; setSearchOpen: (open: boolean) => void
}) {
  const [dots, setDots] = useState(false)
  const [panel, setPanel] = useState<'new' | 'menu' | null>(null)
  useEffect(() => {
    const open = () => { setPanel(null); setDots(true) }
    const menu = () => setPanel('menu')
    const create = () => setPanel('new')
    window.addEventListener('nx-open-workspace', menu)
    window.addEventListener('nx-open-create', create)
    window.addEventListener('nx-open-dots', open)
    return () => {
      window.removeEventListener('nx-open-dots', open)
      window.removeEventListener('nx-open-create', create)
      window.removeEventListener('nx-open-workspace', menu)
    }
  }, [])
  const mode = useTheme(s => s.mode)
  const close = () => { setPanel(null); setSearchOpen(false) }
  const go = (id: View) => { close(); navigate(id) }
  useEffect(() => { setDots(false); setPanel(null); setSearchOpen(false) }, [view, setSearchOpen])
  return <>
    {dots && <React.Suspense fallback={<MobileSheet open title="ChatGPT Dots" onClose={() => setDots(false)}><p role="status">Wird geladen …</p></MobileSheet>}>
      <DotSheet authorize={authorize} available={available} view={view} navigate={navigate} close={() => setDots(false)}/>
    </React.Suspense>}
    <MobileSheet open={searchOpen || !!panel} onClose={close} title={searchOpen ? 'Spotlight' : panel === 'new' ? 'Neu erstellen' : 'Workspace'}>
      {searchOpen ? <MobileSpotlight authorize={authorize} available={available} navigate={go} initialQuery={initialQuery} close={close} view={view}/> : panel === 'new' ?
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
          {available.includes('canvas') && <NewCanvas authorize={authorize} go={go}/>}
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

function NewCanvas({ go, authorize }: { go: Navigate; authorize: (view: View) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [name, setName] = useState<string | null>(null)
  const Icon = destinations.canvas.icon
  if (name === null) return <button onClick={() => setName('')}><Icon size={20}/>Canvas</button>
  return <form className="nx-new-canvas" onSubmit={async event => {
    event.preventDefault()
    if (busy || !name.trim() || workspaceOperation.isActive()) return
    const form = event.currentTarget
    setBusy(true)
    const allowed = await authorize('canvas')
    if (!form.isConnected) return
    setBusy(false)
    if (!allowed || workspaceOperation.isActive()) { setError(true); return }
    useCanvas.getState().addCanvas(name.trim())
    go('canvas')
  }}>
    <input autoFocus disabled={busy} aria-label="Canvas-Name" placeholder="Canvas-Name" value={name} onChange={e => setName(e.target.value)}/>
    <button disabled={busy || !name.trim()}>Erstellen</button>
    {error && <span role="alert">Canvas ist gerade nicht verfügbar.</span>}
  </form>
}
