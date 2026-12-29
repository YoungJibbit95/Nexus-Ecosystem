import { useCloudHubAvailable } from '@nexus/core/cloud/hubAccess'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, CircleX, Clock3, Cloud, Layers, Moon, Palette, Pin, Plus, Search, Sparkles, Sun, Terminal, Waves, type LucideIcon } from 'lucide-react'
import { zonedDate } from '@nexus/core/planning/domain'
import { openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { scopedKey } from '../../app/mobileWorkspace'
import { openProductTarget } from '../../app/useProductNavigation'
import { useApp } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { usePlanning } from '../../store/planningStore'
import { useTerminal } from '../../store/terminalStore'
import { PRESETS, useTheme } from '../../store/themeStore'
import { openMobileContext } from '../../views/product/MobileContext'
import { openTaskEditor } from '../../views/tasks/taskNavigation'
import type { View } from '../Sidebar'
import { destinations, orderedViews, isAvailable } from './destinations'
import { spotlightInput, searchText, prioritized } from './spotlightModel'
import './spotlight.css'

type Hit = { id?: string; title: string; detail: string; icon: LucideIcon; run: () => void }
type Props = { authorize: (view: View) => Promise<boolean>; available: View[]; view: View; navigate: (id: View) => void; close: () => void; initialQuery: string }
const creation = {
  note: ['notes', 'Neue Notiz', 'note: '], task: ['tasks', 'Neue Aufgabe', 'task: '],
  reminder: ['reminders', 'Neue Erinnerung', 'rem: '], event: ['calendar', 'Neuer Termin', 'event: '],
  canvas: ['canvas', 'Neues Canvas', 'canvas: '],
} as const
const pinsKey = scopedKey('nx-spotlight-pins-v1')
const recentKey = scopedKey('nx-spotlight-recents-v1')
function readList(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(value)) return value.filter((id): id is string => typeof id === 'string').slice(0, 8)
  } catch { /* Start with suggestions. */ }
  return []
}
function remember(key: string, ids: string[]) {
  try { localStorage.setItem(key, JSON.stringify(ids)) } catch { /* Session still works. */ }
}

export function MobileSpotlight({ authorize, available, view, navigate, close, initialQuery }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, set] = useState(initialQuery)
  const noteText = useRef(new WeakMap<object, string>())
  const [pins, setPins] = useState(() => readList(pinsKey))
  const [recent] = useState(() => readList(recentKey))
  const [index, highlight] = useState(0)
  const [limit, more] = useState(24)
  const notes = useApp(s => s.notes), tasks = useApp(s => s.tasks)
  const reminders = useApp(s => s.reminders), codes = useApp(s => s.codes)
  const canvases = useCanvas(s => s.canvases)
  const { events } = usePlanning()
  const dark = useTheme(s => s.mode === 'dark')
  const reduced = useTheme(s => s.qol.reducedMotion)
  const change = (text: string) => {
    set(text); more(24); highlight(0)
    list.current?.scrollTo(0, 0)
  }
  useEffect(() => change(initialQuery), [initialQuery])
  const cloudHub = useCloudHubAvailable()
  const hits = useMemo(() => {
    const { kind, title } = spotlightInput(query)
    const needle = searchText(title)
    const results: Hit[] = []
    const valid = (id: View) => isAvailable(id, available)
    const signal = (name: string, detail?: string) => window.dispatchEvent(new CustomEvent(name, { detail }))
    const command = (id: string, label: string, icon: LucideIcon, run: () => void, keywords = '', detail = 'Aktion') => {
      if (!needle || searchText(label + ' ' + keywords).includes(needle)) results.push({ id, title: label, detail, icon, run })
    }
    const add = (target: View, label: string, run: () => void, text = '', detail = destinations[target].label) => {
      if (!valid(target)) return
      if (searchText(label).includes(needle) || text && searchText(text).includes(needle)) {
        results.push({ title: label, detail, icon: destinations[target].icon, run })
      }
    }
    if (kind === 'terminal') {
      return [{ title: title || 'Terminal öffnen', detail: 'Im Terminal prüfen', icon: Terminal,
        run: () => signal('nx-terminal-prefill', title) }]
    }
    if (kind !== 'view') {
      for (const [type, [target, label, prefix]] of Object.entries(creation)) {
        if (!valid(target) || (kind !== 'search' && kind !== type)) continue
        const run = async () => {
          if (type === 'canvas') {
            if (title && kind === 'canvas') {
              if (!await authorize('canvas') || workspaceOperation.isActive()) return
              useCanvas.getState().addCanvas(title)
              navigate('canvas')
            } else signal('nx-open-create')
          } else if (type === 'task' && (!title || kind !== 'task')) openTaskEditor(navigate)
          else openApplicationCapture('mobile', type as 'note' | 'event' | 'task' | 'reminder', navigate, kind === type ? title : '')
        }
        if (kind === type && title) results.push({ title, icon: destinations[target].icon, run,
          detail: type === 'canvas' ? 'Canvas anlegen' : label + ' · Entwurf' })
        else command('new-' + type, label, Plus, run, prefix, 'Erstellen')
      }
      if (kind !== 'search') return results
      command('terminal', 'Terminal', Terminal, () => useTerminal.getState().setOpen(true), 'cmd befehl')
      command('dots', 'ChatGPT Dots', Sparkles, () => signal('nx-open-dots'), 'dotmail auftrag openai')
      command('workspace', 'Workspace wechseln', Layers, () => signal('nx-open-workspace'), 'arbeitsbereich')
      command('theme', dark ? 'Hellmodus' : 'Dunkelmodus', dark ? Sun : Moon,
        () => useTheme.getState().setMode(dark ? 'light' : 'dark'), 'farbe theme hell dunkel')
      command('motion', reduced ? 'Bewegung erlauben' : 'Bewegung reduzieren', Waves,
        () => useTheme.getState().setQOL({ reducedMotion: !reduced }), 'animation')
      command('tabs', 'Favoriten anpassen', Pin, () => signal('nx-open-mobile-pins'), 'dock leiste')
      if (valid('canvas') && view === 'canvas') {
        for (const [label, cmd] of [['Alles einpassen', 'fit'], ['Board anordnen', 'layout board'],
          ['Mindmap', 'template mindmap'], ['Roadmap', 'template roadmap'], ['Sprint', 'template sprint']]) {
          command('board-' + cmd, label, destinations.canvas.icon, () => {
            useTerminal.getState().executeCommand('canvas ' + cmd, { authorize, available, setView: navigate, t: useTheme.getState(), app: useApp.getState() })
          }, 'canvas ' + cmd, 'Canvas')
        }
      }
    }
    if (cloudHub && valid('settings')) {
      command('cloud-hub', 'Cloud & Agent', Cloud, () => {
        window.dispatchEvent(new Event('nexus-cloud-hub'))
      }, 'cloud agent chatgpt assistent verbindungen geräte sync', 'ChatGPT im Workspace')
    }
    for (const id of orderedViews) if (valid(id)) {
      const item = destinations[id]
      command('view-' + id, item.label, item.icon, () => navigate(id), id + ' ' + item.hint, 'Bereich öffnen')
    }
    if (!needle || kind === 'view') return prioritized(results, pins, recent)
    if (valid('notes')) for (const n of notes) {
      let text = noteText.current.get(n)
      if (text === undefined) {
        text = searchText([n.title || 'Ohne Titel', ...(n.tags || []), n.content].join(' '))
        noteText.current.set(n, text)
      }
      if (text.includes(needle)) results.push({
        title: n.title || 'Ohne Titel', detail: destinations.notes.label, icon: destinations.notes.icon,
        run: () => openMobileContext({ kind: 'note', id: n.id }, navigate),
      })
    }
    for (const task of tasks) add('tasks', task.title, () => openProductTarget({ kind: 'task', id: task.id }, navigate), [task.desc, task.notes, ...task.tags || []].join(' '))
    for (const r of reminders) add('reminders', r.title, () => openProductTarget({ kind: 'reminder', id: r.id }, navigate), [r.msg, r.notes].join(' '))
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    for (const event of events) {
      if (!searchText(event.title).includes(needle)) continue
      const day = zonedDate(event.start, zone)
      add('calendar', event.title, () => openProductTarget({ kind: 'agenda', day }, navigate), '', 'Agenda · ' + day.split('-').reverse().join('.'))
    }
    for (const c of canvases) {
      add('canvas', c.name, () => openMobileContext({ kind: 'canvas', id: c.id }, navigate))
      for (const node of c.nodes) add('canvas', node.title || 'Karte', () =>
        openMobileContext({ kind: 'canvas-node', canvasId: c.id, id: node.id }, navigate), node.content, c.name)
    }
    for (const file of codes) add('code', file.name, () => { useApp.getState().openCode(file.id); navigate('code') })
    for (const preset of PRESETS) command('theme-' + preset, preset, Palette, () => useTheme.getState().preset(preset), 'theme farbe design', 'Design anwenden')
    return prioritized(results, pins, recent)
  }, [query, notes, tasks, reminders, codes, canvases, events, authorize, available, view, dark, reduced, navigate, pins, recent, cloudHub])

  const run = (item?: Hit) => {
    if (!item || workspaceOperation.isActive()) return
    if (item.id) remember(recentKey, [item.id, ...recent.filter(id => id !== item.id)].slice(0, 6))
    close()
    item.run()
  }
  const toggle = (id: string) => {
    const next = pins.includes(id) ? pins.filter(x => x !== id) : [id, ...pins].slice(0, 8)
    setPins(next); remember(pinsKey, next)
  }
  const shortcuts = [...Object.values(creation).filter(([id]) => available.includes(id)).map(([id,,prefix]) =>
    [destinations[id].label, prefix] as const), ['Terminal', '> '], ['Bereich', 'goto: ']]
  return <div className="nx-spotlight">
    <div className="nx-search-bar"><Search size={20}/>
      <input ref={input} type="search" autoComplete="off" autoCorrect="off" data-initial-focus
        aria-label="Workspace durchsuchen" placeholder="Suchen oder Befehl eingeben" value={query} onChange={event => change(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') { event.preventDefault(); run(hits[index]); return }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const next = Math.max(0, Math.min(hits.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
            if (next >= limit) more(limit + 24)
            highlight(next)
            requestAnimationFrame(() => list.current?.children[next]?.scrollIntoView({ block: 'nearest' }))
          }
        }}/>
      {query && <button className="nx-touch-icon" aria-label="Suche löschen" onClick={() => { change(''); input.current?.focus() }}><CircleX size={17}/></button>}
    </div>
    {!query && <div className="nx-prefixes">{shortcuts.map(([label, prefix]) =>
      <button key={prefix} onClick={() => { change(prefix); input.current?.focus() }}>{label}</button>)}</div>}
    <p role="status">{query ? hits.length + ' Treffer' : 'Vorschläge · Häufige Aktionen anheften'}</p>
    <div className="nx-spot-results" ref={list}>
      {hits.slice(0,limit).map((hit, i) => <div key={hit.id || i} data-current={i === index}>
        <button className="nx-result" onClick={() => run(hit)}>
          <hit.icon size={19}/><span>{hit.title}<small>{hit.detail}</small></span>
          {hit.id && recent.includes(hit.id) && !pins.includes(hit.id) && <Clock3 size={15}/>}
          {!hit.id && <ArrowUpRight size={17}/>}
        </button>
        {hit.id && <button className="nx-touch-icon" aria-label={hit.title + ' anheften'} aria-pressed={pins.includes(hit.id)} onClick={() => toggle(hit.id!)}>
          <Pin size={17}/></button>}
      </div>)}
      {!hits.length && <p>Kein Treffer. Probiere einen Titel oder „task: Einkauf“.</p>}
      {hits.length > limit && <button className="nx-text-button" onClick={() => more(limit + 24)}>Weitere Treffer</button>}
    </div>
  </div>
}
