import React, { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Check, Copy, Focus, Link2, Trash2, Unlink } from 'lucide-react'
import { CANVAS_MAGIC_HUB_QUICK_ACTIONS, type CanvasMagicHubQuickActionTemplate } from '@nexus/core/canvas/magicHubTemplates'
import { planningStore } from '../../../store/planningStore'
import { useCanvas, type Canvas, type CanvasNode, type CanvasProjectMeta, type ProjectPriority, type ProjectStatus } from '../../../store/canvasStore'
import { PRIORITY_LABELS, STATUS_LABELS } from '../boardModel'
import { NODE_COLORS, getWidgetPreset } from '../mobileCanvasConfig'
import { CardContent, type Patch } from './CardContent'

export type ChangeCanvas = (change: (state: ReturnType<typeof useCanvas.getState>) => void, group?: string) => void
type Props = {
  canvas: Canvas
  node: CanvasNode
  change: ChangeCanvas
  navigate?: (view: string) => void
  onConnect: () => void
  onDuplicate: () => void
  onFocus: (id: string, local?: boolean) => void
  onDelete: () => void
  onQuickAdd: (action: CanvasMagicHubQuickActionTemplate) => void
}

export function localIds(canvas: Canvas, id: string) {
  const local = new Set([id])
  for (const link of canvas.connections) {
    if (link.fromId === id) local.add(link.toId)
    if (link.toId === id) local.add(link.fromId)
  }
  return local
}

function Relations({ canvas, node, change, onFocus, onConnect }: Props) {
  const links = canvas.connections.filter(l => l.fromId === node.id || l.toId === node.id)
  const [expanded, setExpanded] = useState(false)
  const [limit, setLimit] = useState(30)
  const byId = new Map(canvas.nodes.map(n => [n.id, n]))
  const neighbors = localIds(canvas, node.id)
  const nearby = new Set<string>()
  for (const l of canvas.connections) {
    if (neighbors.has(l.fromId) && !neighbors.has(l.toId)) nearby.add(l.toId)
    if (neighbors.has(l.toId) && !neighbors.has(l.fromId)) nearby.add(l.fromId)
  }
  const [query, setQuery] = useState('')
  const choices = canvas.nodes.filter(n => !neighbors.has(n.id) && n.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Verbindungen · {links.length}</summary>
    {expanded && <div className="cb-stack">
      <button onClick={onConnect} disabled={!choices.length && !query}><Link2 size={17} />Auf der Fläche verbinden</button>
      {neighbors.size < canvas.nodes.length && <>
        {canvas.nodes.length > 10 && <input aria-label="Zielkarte suchen" type="search" value={query} placeholder="Zielkarte suchen" onChange={event => setQuery(event.target.value)} />}
        <select aria-label="Verbindung hinzufügen" value="" onChange={event => {
          const id = event.target.value
          if (id) change(s => s.addConnection(node.id, id))
        }}>
          <option value="">{choices.length ? 'Mit Karte verbinden…' : 'Keine Treffer'}</option>
          {choices.slice(0, limit).map(n => <option key={n.id} value={n.id}>{n.title || getWidgetPreset(n.type).label}</option>)}
        </select>
        {choices.length > limit && <button onClick={() => setLimit(limit + 60)}>Weitere Ziele laden · {limit} von {choices.length}</button>}
      </>}
      {links.slice(0, limit).map(l => {
        const outgoing = l.fromId === node.id
        const id = outgoing ? l.toId : l.fromId
        const title = byId.get(id)?.title || 'Ohne Titel'
        return <div key={l.id} className="cb-stack cb-link">
          <button onClick={() => onFocus(id)}>
            {outgoing ? <ArrowUpRight size={17} /> : <ArrowDownLeft size={17} />}{outgoing ? 'Zu ' : 'Von '}{title}
          </button>
          <div className="cb-row">
            <input aria-label={`Verbindung mit ${title} benennen`} placeholder="Beschriftung" value={l.label || ''} maxLength={120}
              onChange={e => change(s => s.updateConnection(l.id, { label: e.target.value }), 'link:' + l.id)} />
            <input aria-label="Linienfarbe" type="color" value={l.color || '#5B8CFF'} onChange={e => change(s => s.updateConnection(l.id, { color: e.target.value }), 'color:' + l.id)} />
            <button aria-label={`Verbindung mit ${title} trennen`} onClick={() => change(s => s.deleteConnection(l.id))}><Unlink size={18} /></button>
          </div>
        </div>
      })}
      {links.length > limit && <button onClick={() => setLimit(limit + 30)}>Weitere Verbindungen laden</button>}
      {!!nearby.size && <><strong>Über Nachbarkarten erreichbar</strong>
        {[...nearby].slice(0, limit).map(id => <button key={id} onClick={() => onFocus(id)}>{byId.get(id)?.title || 'Ohne Titel'}</button>)}
        {nearby.size > limit && <button onClick={() => setLimit(limit + 30)}>Weitere Nachbarn laden</button>}
      </>}
    </div>}
  </details>
}

function localTime(value?: string) {
  if (!value) return ''
  if (value.length === 10) return value + 'T00:00'
  const d = new Date(value)
  return Number.isFinite(+d) ? new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
}

function Planning({ node, patch }: { node: CanvasNode; patch: Patch }) {
  const pm = node.pm || {}
  const set = (key: keyof CanvasProjectMeta, value: unknown) => patch({ pm: { ...pm, [key]: value } }, 'pm:' + key)
  const risk = node.type === 'risk'
  return <details open={['project', 'risk', 'goal', 'decision', 'milestone', 'task', 'reminder'].includes(node.type)}>
    <summary>Planung · {STATUS_LABELS[pm.status || 'idea']}</summary>
    <div className="cb-stack">
      <div className="cb-grid">
        <label>Status<select value={pm.status || 'idea'} onChange={e => set('status', e.target.value as ProjectStatus)}>
          {Object.entries(STATUS_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>Priorität<select value={pm.priority || 'mid'} onChange={e => set('priority', e.target.value as ProjectPriority)}>
          {Object.entries(PRIORITY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
      </div>
      <label>Verantwortlich<input value={pm.owner || ''} maxLength={120} onChange={e => set('owner', e.target.value)} /></label>
      {node.type === 'reminder' ? <label>Termin<input type="datetime-local" value={localTime(pm.dueDate)} onChange={e => set('dueDate', e.target.value ? new Date(e.target.value).toISOString() : undefined)} /></label> :
        <label>Fällig am<input type="date" value={pm.dueDate?.slice(0, 10) || ''} onChange={e => set('dueDate', e.target.value || undefined)} /></label>}
      <label>{risk ? 'Wahrscheinlichkeit' : 'Fortschritt'} · {pm.progress || 0} %
        <input type="range" min="0" max="100" value={pm.progress || 0} onChange={e => set('progress', Number(e.target.value))} /></label>
      {risk ? <label>Auswirkung · {pm.estimate ?? 1} von 10<input type="range" min="1" max="10" value={pm.estimate ?? 1} onChange={e => set('estimate', Number(e.target.value))} /></label> :
        <label>Aufwand<input type="number" min="0" max="10000" value={pm.estimate ?? ''} onChange={e => set('estimate', e.target.value ? Number(e.target.value) : undefined)} /></label>}
      <label>Meilenstein<input value={pm.milestone || ''} maxLength={160} onChange={e => set('milestone', e.target.value)} /></label>
      {pm.status === 'blocked' && <label>Blockiert durch<input value={pm.blockedReason || ''} maxLength={1000} onChange={e => set('blockedReason', e.target.value)} /></label>}
      <label>Tags, mit Komma trennen<input defaultValue={pm.tags?.join(', ')} onChange={e => set('tags', e.target.value.split(','))} /></label>
    </div>
  </details>
}

export function CanvasInspector(props: Props) {
  const { node, canvas, change } = props
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const patch: Patch = (data, group) => change(s => s.updateNode(node.id, data), group && node.id + ':' + group)
  async function promote() {
    setBusy(true)
    try {
      const result = await planningStore.promoteEntity({ kind: 'canvas-node', canvasId: canvas.id, id: node.id })
      setMessage(result.ok === true ? 'Aufgabe dauerhaft bestätigt.' : result.message)
    } catch { setMessage('Die Aufgabe konnte nicht gespeichert werden.') }
    finally { setBusy(false) }
  }
  return <div className="cb-stack">
    <span className="cb-sr" lang="en">Selected: {node.title}</span>
    <label>Titel<input maxLength={240} value={node.title} onChange={e => patch({ title: e.target.value }, 'title')} /></label>
    <CardContent {...props} patch={patch} />
    <div className="cb-grid">
      <button onClick={() => props.onFocus(node.id, true)}><Focus size={17} />Fokus</button>
      <button onClick={props.onDuplicate}><Copy size={17} />Duplizieren</button>
    </div>
    <Relations {...props} />
    <Planning node={node} patch={patch} />
    <details>
      <summary>Farbe, Größe und Position</summary>
      <div className="cb-stack">
        <div className="cb-colors">
          {NODE_COLORS.map((color, i) => <button key={color} aria-label={`Kartenfarbe ${i + 1}`} aria-pressed={node.color === color}
            onClick={() => patch({ color })}><span style={{ backgroundColor: color }}>{node.color === color && <Check size={18} />}</span></button>)}
        </div>
        <button onClick={() => patch({ color: getWidgetPreset(node.type).accent })}>Standardfarbe</button>
        {([['width','Breite',120,1600],['height','Höhe',80,1400],['nodeScale','Schriftgröße',.65,2.4]] as const).map(([key,title,min,max]) =>
          <label key={key}>{title} · {key === 'nodeScale' ? Math.round((node.nodeScale || 1) * 100) + ' %' : node[key]}
            <input type="range" min={min} max={max} step={key === 'nodeScale' ? .05 : 10} value={node[key] || 1}
              onChange={e => patch({ [key]: Number(e.target.value) }, key)} />
          </label>)}
        <div className="cb-grid">{(['x', 'y'] as const).map(key => <label key={key}>{key.toUpperCase()}
          <input type="number" value={node[key]} onChange={e => patch({ [key]: Number(e.target.value) }, key)} />
        </label>)}</div>
      </div>
    </details>
    {node.pm?.tags?.includes('magic-hub') && <>
      <strong>Verknüpfte Karte anlegen</strong>
      <div className="cb-grid">{CANVAS_MAGIC_HUB_QUICK_ACTIONS.map(action => <button key={action.id} onClick={() => props.onQuickAdd(action)}>{getWidgetPreset(action.nodeType).label}</button>)}</div>
    </>}
    <button disabled={busy} onClick={promote}>Als Aufgabe dauerhaft übernehmen</button>
    {message && <p role="status">{message}</p>}
    {confirm ? <>
      <p>Karte und ihre Verbindungen löschen? Verknüpfte Quellen bleiben erhalten.</p>
      <div className="cb-grid"><button onClick={() => setConfirm(false)}>Abbrechen</button><button className="cb-danger" onClick={props.onDelete}>Löschen</button></div>
    </> : <button className="cb-danger" onClick={() => setConfirm(true)}><Trash2 size={18} />Karte löschen</button>}
  </div>
}
