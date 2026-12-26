import React, { useEffect, useState } from 'react'
import { Check, Ellipsis, Pin, Terminal, Search, Sparkles, Layers, Plus } from 'lucide-react'
import { MobileSheet } from './mobile/MobileViewContract'
import { destinations, orderedViews, isAvailable } from './mobile/destinations'
import { haptic } from '../lib/haptics'
import { useTerminal } from '../store/terminalStore'
import type { View } from './Sidebar'

const key = 'nx-mobile-tabs-v2'
function readPins(): View[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    if (Array.isArray(value)) return orderedViews.filter(id => id !== 'dashboard' && value.includes(id)).slice(0, 3)
  } catch { /* Storage is optional for navigation. */ }
  return ['calendar', 'tasks', 'notes']
}

export function MobileNav({ view, onChange, safeBottom, availableViews, top = false }: {
  view: View; onChange: (v: View) => void; safeBottom: number; availableViews?: View[]; top?: boolean
}) {
  const [more, setMore] = useState(false)
  const [edit, setEdit] = useState(false)
  const [pins, setPins] = useState(readPins)
  useEffect(() => {
    const open = () => { setMore(true); setEdit(true) }
    window.addEventListener('nx-open-mobile-pins', open)
    return () => window.removeEventListener('nx-open-mobile-pins', open)
  }, [])
  const visible = orderedViews.filter(id => isAvailable(id, availableViews))
  const primary = visible.filter(id => id === 'dashboard' || pins.includes(id))
  const close = () => { setMore(false); setEdit(false) }
  useEffect(() => { close() }, [view])
  const go = (id: View) => { close(); void haptic('light'); onChange(id) }
  const toggle = (id: View) => {
    const next = pins.includes(id) ? pins.filter(x => x !== id) : [...pins, id]
    setPins(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep session preference. */ }
  }

  return <>
    <nav className="nx-dock" aria-label="Hauptnavigation" data-top={top}
      style={{ '--bottom-inset': safeBottom + 'px' } as React.CSSProperties}>
      {primary.map(id => {
        const { label, icon: Icon } = destinations[id]
        return <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => go(id)}>
          <Icon size={21}/><span>{label}</span>
        </button>
      })}
      <button type="button" aria-haspopup="dialog" aria-expanded={more} aria-label="Mehr"
        aria-current={!primary.includes(view) ? 'page' : undefined} onClick={() => setMore(true)}>
        <Ellipsis size={22}/><span>Mehr</span>
      </button>
      <button className="nx-dock-spotlight" type="button" aria-label="Suchen" title="Spotlight" aria-haspopup="dialog"
        onClick={() => window.dispatchEvent(new Event('nx-open-spotlight'))}><Search size={22}/></button>
    </nav>
    <MobileSheet open={more} onClose={close} title={edit ? 'Favoriten' : 'Alle Bereiche'}>
      {!edit && <div className="nx-quick-tools">
        {([['workspace', Layers, 'Workspace'], ['dots', Sparkles, 'Dots'], ['create', Plus, 'Erstellen']] as const).map(([id, Icon, label]) =>
          <button type="button" key={id} onClick={() => { close(); window.dispatchEvent(new Event('nx-open-' + id)) }}>
            <Icon size={18}/>{label}</button>)}
      </div>}
      <div className="nx-destinations">
        {edit && <p>Wähle bis zu drei Bereiche für die Leiste. Heute bleibt immer sichtbar.</p>}
        {visible.filter(id => !edit || id !== 'dashboard').map(id => {
          const { icon: Icon, label } = destinations[id]
          return <button type="button" key={id}
            aria-pressed={edit ? pins.includes(id) : undefined}
            aria-current={!edit && view === id ? 'page' : undefined}
            disabled={edit && pins.length >= 3 && !pins.includes(id)}
            onClick={() => edit ? toggle(id) : go(id)}>
            <Icon size={20}/>{label}{edit && pins.includes(id) && <Check size={16}/>}
          </button>
        })}
        {!edit && <button type="button" onClick={() => { close(); useTerminal.getState().setOpen(true) }}><Terminal size={20}/>Terminal</button>}
        <button type="button" className="nx-edit-pins" onClick={() => setEdit(!edit)}><Pin size={17}/>{edit ? 'Fertig' : 'Leiste anpassen'}</button>
      </div>
    </MobileSheet>
  </>
}
