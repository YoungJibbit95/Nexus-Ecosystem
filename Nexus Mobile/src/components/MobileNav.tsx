import { useCloudControl } from '@nexus/core/cloud/cloudControl'
import { useCloudHubAvailable } from '@nexus/core/cloud/hubAccess'
import React, { useEffect, useState } from 'react'
import { openAgentStudio } from '@nexus/core/devtools/studioBridge'
import { ArrowDown, PanelsTopLeft, ArrowUp, Check, ChevronRight, Cloud, Ellipsis, Pin, Terminal, Search, Sparkles, Layers, Plus, MinusCircle } from 'lucide-react'
import { MobileSheet } from './mobile/MobileViewContract'
import { destinations, orderedViews, isAvailable } from './mobile/destinations'
import { haptic } from '../lib/haptics'
import { useTerminal } from '../store/terminalStore'
import type { View } from './Sidebar'
import './mobile/navigation.css'

const key = 'nx-mobile-tabs-v2'
const groups: { title: string; views: View[]; terminal?: boolean }[] = [
  { title: 'Planen', views: ['dashboard','calendar','tasks','reminders'] },
  { title: 'Arbeitsbereich', views: ['notes','files','canvas','flux'] },
  { title: 'Werkzeuge', terminal: true, views: ['code','settings','diagnostics','devtools','info'] },
]

function readPins(): View[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    if (Array.isArray(value)) return Array.from(new Set<View>(value.filter(id =>
      id !== 'dashboard' && orderedViews.includes(id)))).slice(0, 3)
  } catch { /* Storage is optional for navigation. */ }
  return ['calendar', 'tasks', 'notes']
}

export function MobileNav({ view, onChange, safeBottom, availableViews, top = false }: {
  view: View; onChange: (v: View) => void; safeBottom: number; availableViews?: View[]; top?: boolean
}) {
  const cloud = useCloudControl()
  const showCloudHub = useCloudHubAvailable() && availableViews?.includes('settings')
  const [more, setMore] = useState(false)
  const [edit, setEdit] = useState(false)
  const [pins, setPins] = useState(readPins)
  useEffect(() => {
    const open = () => { setMore(true); setEdit(true) }
    window.addEventListener('nx-open-mobile-pins', open)
    return () => window.removeEventListener('nx-open-mobile-pins', open)
  }, [])
  const visible = orderedViews.filter(id => isAvailable(id, availableViews))
  const primary = [...visible.filter(id => id === 'dashboard'), ...pins.filter(id => visible.includes(id))]
  const close = () => { setMore(false); setEdit(false) }
  useEffect(() => { close() }, [view])
  const go = (id: View) => { close(); void haptic('light'); onChange(id) }
  const save = (next: View[]) => {
    setPins(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep session preference. */ }
  }

  const move = (index: number, direction: number) => {
    const next = [...pins]
    const destination = index + direction
    if (destination < 0 || destination >= next.length) return
    next.splice(destination, 0, ...next.splice(index, 1))
    save(next)
  }
  const button = (id: View) => {
    const { icon: Icon, label } = destinations[id]
    return <button type="button" key={id} data-id={id}
      aria-pressed={edit ? pins.includes(id) : undefined}
      aria-current={!edit && view === id ? 'page' : undefined}
      disabled={edit && pins.length >= 3 && !pins.includes(id)}
      onClick={() => edit ? save(pins.includes(id) ? pins.filter(x => x !== id) : [...pins, id]) : go(id)}>
      <span className="nv-icon"><Icon size={18}/></span><span>{label}</span>
      {edit && pins.includes(id) && <Check size={16}/>}
    </button>
  }

  return <>
    <nav className="nx-dock" aria-label="Hauptnavigation" data-top={top}
      style={{ '--bottom-inset': safeBottom + 'px' } as React.CSSProperties}>
      {primary.map(id => {
        const { label, icon: Icon } = destinations[id]
        return <button key={id} type="button" data-id={id} aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
          <Icon size={21}/><span>{label}</span>
        </button>
      })}
      <button type="button" aria-haspopup="dialog" aria-expanded={more} aria-label="Mehr"
        aria-current={!primary.includes(view) ? 'page' : undefined} onClick={() => setMore(true)}>
        <Ellipsis size={22}/><span>Mehr</span>
      </button>
      <button className="nx-dock-spotlight" type="button" aria-label="Suchen" title="Spotlight" aria-haspopup="dialog"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true })
          window.dispatchEvent(new Event('nx-open-spotlight'))
        }}><Search size={22}/></button>
    </nav>
    <MobileSheet key={String(edit)} open={more} onClose={close} title={edit ? 'Favoriten' : 'Alle Bereiche'} maxHeight="97dvh"
      footer={edit ? <button className="nv-done" type="button" onClick={() => setEdit(false)}>Fertig</button> : undefined}>
      <div className="nv-menu">
        {!edit ? <div className="nv-launch">
          {([['workspace', Layers, cloud?.chooseWorkspace ? 'Workspace wechseln' : 'Workspace'], ['dots', Sparkles, 'Dots'], ['create', Plus, 'Erstellen']] as const).map(([id, Icon, label]) =>
            <button type="button" key={id} data-id={id} aria-haspopup="dialog" onClick={() => { close(); window.dispatchEvent(new Event('nx-open-' + id)) }}>
              <span className="nv-icon"><Icon size={20}/></span>{label}</button>)}
        </div> : <section className="nv-order" aria-label="Reihenfolge der Favoriten">
          <h3 aria-live="polite">{pins.length} von 3 Favoriten</h3>
          <p>Heute bleibt vorne. Mit den Pfeilen änderst du die Reihenfolge der anderen Bereiche.</p>
          {pins.map((id, i) => {
            const { icon: Icon, label } = destinations[id]
            return <div key={id} data-id={id}>
              <span className="nv-icon"><Icon size={18}/></span>
              <span>{label}</span>
              <button type="button" aria-label={label + ' nach vorne'} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={18}/></button>
              <button type="button" aria-label={label + ' nach hinten'} disabled={i === pins.length - 1} onClick={() => move(i, 1)}><ArrowDown size={18}/></button>
              <button type="button" aria-label={label + ' aus Favoriten entfernen'} onClick={() => save(pins.filter(pin => pin !== id))}><MinusCircle size={18}/></button>
            </div>
          })}
        </section>}
        {!edit && showCloudHub && <button type="button" className="nv-cloud-hub" data-id="cloud-hub"
          aria-haspopup="dialog" onClick={() => {
            close()
            void haptic('light')
            window.dispatchEvent(new Event('nexus-cloud-hub'))
          }}>
          <span className="nv-icon"><Cloud size={19} aria-hidden /></span>
          <span>Cloud &amp; Agent<small>ChatGPT im Workspace</small></span>
          <ChevronRight size={17} aria-hidden />
        </button>}
        {groups.map(group => {
          const items = group.views.filter(id => visible.includes(id) && (!edit || id !== 'dashboard'))
          const terminal = !edit && group.terminal
          if (!items.length && !terminal) return null
          return <section key={group.title}>
            <h3>{group.title}</h3>
            <div className="nx-destinations">
              {items.map(button)}
              {terminal && <button type="button" data-id="agent-studio" aria-haspopup="dialog"
                onClick={() => { close(); openAgentStudio() }}>
                <span className="nv-icon"><PanelsTopLeft size={18}/></span>Agentenstudio
              </button>}
              {terminal && <button type="button" data-id="terminal" onClick={() => { close(); useTerminal.getState().setOpen(true) }}>
                <span className="nv-icon"><Terminal size={18}/></span>Terminal
              </button>}
            </div>
          </section>
        })}
        {!edit && <button type="button" className="nv-adjust" onClick={() => setEdit(true)}><Pin size={16}/>Leiste anpassen</button>}
      </div>
    </MobileSheet>
  </>
}
