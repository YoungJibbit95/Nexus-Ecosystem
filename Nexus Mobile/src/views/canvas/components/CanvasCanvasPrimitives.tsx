import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CheckSquare, Square, Link2, Move, Plus, ZoomIn, ZoomOut, Scan } from 'lucide-react'
import type { CanvasUiPreferences } from '@nexus/core/canvas'
import { snapCanvasValue } from '@nexus/core/canvas'
import { useApp } from '../../../store/appStore'
import { useCanvas, type Canvas, type CanvasNode, type Viewport } from '../../../store/canvasStore'
import { getWidgetPreset } from '../mobileCanvasConfig'
import { fitNodes, pinch, STATUS_LABELS, type Point, type Size } from '../boardModel'
import { useCanvasWheelGestures } from '../useCanvasWheelGestures'

type Props = {
  canvas: Canvas
  nodes: CanvasNode[]
  selected?: CanvasNode
  size: Size
  stage: React.RefObject<HTMLDivElement | null>
  prefs: CanvasUiPreferences
  onMove: (id: string, point: Point) => void
  onTap: (id?: string) => void
  onFit: () => void
  onAdd: () => void
  active: boolean
  connecting: boolean
}

type Gesture = {
  start: Point[]
  view: Viewport
  moved: boolean
  target?: string
  node?: CanvasNode
}

function useStageGesture({ active, selected, prefs, onMove, onTap, connecting }: Props) {
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<Gesture | null>(null)
  const frame = useRef(0)
  const [offset, setOffset] = useState<Point | null>(null)
  const cancel = () => {
    pointers.current.clear()
    gesture.current = null
    if (frame.current) cancelAnimationFrame(frame.current)
    frame.current = 0
    setOffset(null)
  }
  useEffect(() => {
    window.addEventListener('blur', cancel)
    return () => { window.removeEventListener('blur', cancel); cancel() }
  }, [active])
  const locate = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  function apply(commit = false) {
    const g = gesture.current
    if (frame.current) cancelAnimationFrame(frame.current)
    frame.current = 0
    if (!g || !active) return
    const [a, b] = g.start
    const [p, q] = pointers.current.values()
    if (!p) return
    if (b && q) {
      useCanvas.setState({ viewport: pinch(g.view, a, b, p, q) })
      return
    }
    const dx = p.x - a.x, dy = p.y - a.y
    if (!g.moved && Math.hypot(dx, dy) < 6) return
    g.moved = true
    if (!g.node) {
      useCanvas.getState().setPan(g.view.panX + dx, g.view.panY + dy)
    } else {
      const snap = (value: number) => prefs.snapToGrid ? snapCanvasValue(value, 20) : Math.round(value)
      const point = { x: snap(g.node.x + dx / g.view.zoom), y: snap(g.node.y + dy / g.view.zoom) }
      if (commit) onMove(g.node.id, point)
      else setOffset(point)
    }
  }
  const handlers = {
    onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
      if (!active || event.button > 1 || pointers.current.size >= 2) return
      const target = (event.target as Element).closest<HTMLElement>('[data-card]')?.dataset.card
      event.currentTarget.setPointerCapture(event.pointerId)
      pointers.current.set(event.pointerId, locate(event))
      const single = pointers.current.size === 1 && event.button === 0
      if (!single) setOffset(null)
      gesture.current = {
        start: [...pointers.current.values()], target, moved: !single,
        node: single && !connecting && target === selected?.id ? selected : undefined,
        view: useCanvas.getState().viewport,
      }
    },
    onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
      if (!pointers.current.has(event.pointerId)) return
      pointers.current.set(event.pointerId, locate(event))
      if (!frame.current) frame.current = requestAnimationFrame(() => apply())
    },
    onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
      if (!pointers.current.has(event.pointerId)) return
      pointers.current.set(event.pointerId, locate(event))
      apply(true)
      pointers.current.delete(event.pointerId)
      if (pointers.current.size) {
        gesture.current = { start: [...pointers.current.values()], moved: true, view: useCanvas.getState().viewport }
      } else {
        const g = gesture.current
        cancel()
        if (g && !g.moved && active) onTap(g.target)
      }
    },
    onPointerCancel: cancel,
    onLostPointerCapture(event: React.PointerEvent<HTMLDivElement>) {
      if (pointers.current.has(event.pointerId)) cancel()
    },
  }
  return { handlers, offset }
}

export const safeImage = (value: string) => /^(?:https:\/\/|data:image\/(?:png|webp|gif|jpe?g);base64,)/i.test(value)

const Card = React.memo(function Card({ node: n, selected, tap }: { node: CanvasNode; selected: boolean; tap: (id: string) => void }) {
  const preset = getWidgetPreset(n.type)
  const Icon = preset.icon
  const source = useApp(s => n.type === 'note' && n.linkedNoteId ? s.notes.find(v => v.id === n.linkedNoteId)
    : n.type === 'task' && n.linkedTaskId ? s.tasks.find(v => v.id === n.linkedTaskId)
    : n.type === 'codefile' && n.linkedCodeId ? s.codes.find(v => v.id === n.linkedCodeId)
    : n.type === 'reminder' && n.linkedReminderId ? s.reminders.find(v => v.id === n.linkedReminderId) : undefined)
  const title = source ? 'name' in source ? source.name : source.title : n.title
  const body = source ? 'content' in source ? source.content : 'msg' in source ? source.msg : source.desc : n.content
  const state = source && 'status' in source ? source.status : source && 'done' in source ? source.done ? 'done' : 'todo' : n.pm?.status
  const progress = n.items?.length ? Math.round(100 * n.items.filter(i => i.done).length / n.items.length) : n.pm?.progress
  const date = source && 'datetime' in source ? source.datetime : source && 'deadline' in source ? source.deadline : n.pm?.dueDate
  const sticky = n.type === 'text' && n.color === '#FFCC00'
  return <button type="button" className="cb-card nx-canvas-node nx-motion-managed" data-card={n.id} data-sticky={sticky}
    aria-label={`${preset.label}: ${title || 'Ohne Titel'}`} aria-pressed={selected}
    onClick={e => { if (e.detail === 0) tap(n.id) }}
    style={{ width: n.width, height: n.height, top: n.y, left: n.x,
      '--card-color': n.color || preset.accent, fontSize: Math.min(24, Math.max(12, (n.nodeScale || 1) * 15)) } as React.CSSProperties}>
    <span className="cb-label"><Icon size={16} />{sticky ? 'Haftnotiz' : preset.label}{source && <Link2 size={15} />}{selected && <Move size={16} />}</span>
    <strong>{title || 'Ohne Titel'}</strong>
    <span className="cb-body">
      {n.type === 'checklist' ? n.items?.slice(0, 6).map(i => <span key={i.id} className="cb-check">{i.done ? <CheckSquare size={15} /> : <Square size={15} />} {i.text}</span>)
        : n.type === 'image' && safeImage(n.content) ? <img src={n.content} alt="" draggable={false} referrerPolicy="no-referrer" />
        : (body || '').slice(0, 600).replace(/\x60{3}nexus-[\w-]+\n?/g, '').replace(/\x60{3}/g, '')}
    </span>
    <span className="cb-label cb-meta">
      {state && <span>{STATUS_LABELS[state]}</span>}
      {date && <span>{date.slice(0, 10)}</span>}
      {progress != null && <span>{progress}%</span>}
    </span>
    {progress != null && <span className="cb-progress" style={{ width: progress + '%' }} />}
  </button>
})

function Overview({ nodes, view, size, onFit }: { nodes: CanvasNode[]; view: Viewport; size: Size; onFit: () => void }) {
  const w = 108, h = 74
  const box = useMemo(() => {
    const fit = fitNodes(nodes, { w: 10800, h: 7400 }, 100, true)
    return { x: fit.panX / 100, y: fit.panY / 100, scale: fit.zoom / 100 }
  }, [nodes])
  const cards = useMemo(() => nodes.map(n => <rect key={n.id} x={box.x + n.x * box.scale} y={box.y + n.y * box.scale}
    width={Math.max(1, n.width * box.scale)} height={Math.max(1, n.height * box.scale)} fill={n.color || 'currentColor'} />), [box, nodes])
  return <button className="cb-map nx-motion-managed" aria-label="Minikarte, Ausschnitt verschieben" onClick={e => {
    if (!e.detail) { onFit(); return }
    const rect = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - rect.left) * w / rect.width - box.x) / box.scale
    const y = ((e.clientY - rect.top) * h / rect.height - box.y) / box.scale
    useCanvas.getState().setPan(size.w / 2 - x * view.zoom, size.h / 2 - y * view.zoom)
  }}>
    <svg viewBox="0 0 108 74" aria-hidden="true">
      {cards}
      <rect x={box.x - view.panX / view.zoom * box.scale} y={box.y - view.panY / view.zoom * box.scale}
        width={size.w / view.zoom * box.scale} height={size.h / view.zoom * box.scale} stroke="currentColor" fill="none" />
    </svg>
  </button>
}

export function BoardStage(props: Props) {
  const { canvas, nodes, stage, prefs, size, selected, onTap } = props
  const { handlers, offset } = useStageGesture(props)
  const view = useCanvas(s => s.viewport)
  const { zoom, panX, panY } = view
  const setZoomCentered = useCanvasWheelGestures(stage, props.active)
  const index = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes])
  const withOffset = (node: CanvasNode) => offset && node === selected ? { ...node, ...offset } : node
  const visible = (n: CanvasNode) => (n.x + n.width) * zoom + panX >= -160 && n.x * zoom + panX <= size.w + 160
    && (n.y + n.height) * zoom + panY >= -160 && n.y * zoom + panY <= size.h + 160
  const grid = (zoom < .35 ? 100 : zoom < .8 ? 40 : 20) * zoom
  return <div className="cb-board">
    <div {...handlers} className="cb-stage" ref={stage} role="group" aria-label="Canvas-Arbeitsfläche"
      data-grid={prefs.gridMode}
      style={{ backgroundSize: grid + 'px ' + grid + 'px', backgroundPosition: panX + 'px ' + panY + 'px' }}>
      <div className="cb-world" data-density-level={zoom < .5 ? 'tiny' : zoom < .8 ? 'compact' : 'full'}
        style={{ transform: `translate(${panX}px,${panY}px) scale(${zoom})`, '--cb-inverse': 1 / zoom } as React.CSSProperties}>
        <svg width={1} height={1} aria-hidden="true" overflow="visible">
          {canvas.connections.map(link => {
            const source = index.get(link.fromId), target = index.get(link.toId)
            if (!source || !target) return null
            const a = withOffset(source), b = withOffset(target)
            // Dense hubs can have thousands of outgoing links. Keep only the
            // local edges on screen; the inspector always lists the full graph.
            if (canvas.connections.length > 300 && (!visible(a) || !visible(b))) return null
            const x1 = a.x + a.width / 2, y1 = a.y + a.height / 2
            const x2 = b.x + b.width / 2, y2 = b.y + b.height / 2
            const dx = (x2 - x1) / 2
            if (!visible({ ...a, x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(2 * dx), height: Math.abs(y2 - y1) })) return null
            return <g key={link.id}>
              <path d={`M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`}
                fill="none" stroke={link.color || source.color || 'currentColor'} strokeWidth={2 / zoom} opacity={.75} />
              {link.label && zoom > .45 && <text x={x1 + dx} y={(y1 + y2) / 2 - 7} textAnchor="middle" fill="currentColor" fontSize="14">{link.label}</text>}
            </g>
          })}
        </svg>
        {nodes.map(withOffset).filter(visible).map(node => <Card key={node.id} node={node} selected={node.id === selected?.id} tap={onTap} />)}
      </div>
    </div>
    {prefs.showMiniMap && nodes.length > 1 && size.h >= 235 && <Overview nodes={nodes} view={view} size={size} onFit={props.onFit} />}
    {!nodes.length && <div className="cb-empty"><strong>Platz für deine Ideen</strong><button className="cb-primary" onClick={props.onAdd}><Plus size={19} />Erste Karte</button></div>}
    {!!nodes.length && <div className="cb-zoom" role="group" aria-label="Zoom">
      <button aria-label="Verkleinern" disabled={zoom <= .15} onClick={() => setZoomCentered(zoom / 1.3)}><ZoomOut size={18} /></button>
      <button aria-label="Alle Karten einpassen" onClick={props.onFit}><Scan size={16} />{Math.round(zoom * 100)}%</button>
      <button aria-label="Vergrößern" disabled={zoom >= 3} onClick={() => setZoomCentered(zoom * 1.3)}><ZoomIn size={18} /></button>
    </div>}
  </div>
}
