import { projectCanvasPlanning } from '../../../../packages/nexus-core/src/canvas/planningCompatibility.ts'
import type { Canvas, CanvasNode, ProjectStatus, Viewport } from '../../store/canvasStore'

export type Size = { w: number; h: number }
export type Point = { x: number; y: number }
export type Layout = 'mindmap' | 'timeline' | 'board'
export const STATUS_LABELS: Record<ProjectStatus, string> = {
  idea: 'Idee', backlog: 'Backlog', todo: 'Offen', doing: 'In Arbeit', review: 'Prüfung', done: 'Erledigt', blocked: 'Blockiert',
}
export const PRIORITY_LABELS = { low: 'Niedrig', mid: 'Mittel', high: 'Hoch', critical: 'Kritisch' }
export const zoomLimit = (zoom: number) => Math.min(3, Math.max(.15, zoom))

export const OVERSCAN = 112

// Keep a 32 px reserve inside the mounted area. During a pinch, correct for
// the moving zoom anchor instead of comparing translations in different scales.
export function refreshWindow(previous: Viewport, next: Viewport, size: Size) {
  const ratio = next.zoom / previous.zoom
  if (ratio < .88 || ratio > 1.12) return true
  const dx = next.panX - previous.panX * ratio
  const dy = next.panY - previous.panY * ratio
  const margin = OVERSCAN * ratio - 32
  return dx > margin || dy > margin ||
    dx + (ratio - 1) * size.w < -margin || dy + (ratio - 1) * size.h < -margin
}

export function fitNodes(nodes: CanvasNode[], size: Size, maxZoom = 1.15, overview = false): Viewport {
  if (!nodes.length) return { zoom: 1, panX: 0, panY: 0 }
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
  for (const n of nodes) {
    x = Math.min(x, n.x)
    y = Math.min(y, n.y)
    right = Math.max(right, n.x + n.width)
    bottom = Math.max(bottom, n.y + n.height)
  }
  const scale = Math.min((size.w - 36) / (right - x), (size.h - 36) / (bottom - y), maxZoom)
  const zoom = overview ? scale : zoomLimit(scale)
  // Two distant clusters may leave the entire screen empty at the interactive zoom limit.
  if (!overview && zoom > scale && nodes.length > 1) {
    const cx = (x + right) / 2, cy = (y + bottom) / 2
    const visible = nodes.some(n => Math.abs(n.x + n.width / 2 - cx) * zoom < size.w / 2 &&
      Math.abs(n.y + n.height / 2 - cy) * zoom < size.h / 2)
    if (!visible) return fitNodes([nodes[0]], size, zoom)
  }
  return { zoom, panX: (size.w - (x + right) * zoom) / 2, panY: (size.h - (y + bottom) * zoom) / 2 }
}

export function pinch(view: Viewport, a: Point, b: Point, c: Point, d: Point): Viewport {
  const prior = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  const zoom = zoomLimit(view.zoom * Math.hypot(c.x - d.x, c.y - d.y) / prior)
  // Follow the moving midpoint, even when the zoom limit has already been reached.
  return {
    zoom,
    panX: (c.x + d.x) / 2 - ((a.x + b.x) / 2 - view.panX) * zoom / view.zoom,
    panY: (c.y + d.y) / 2 - ((a.y + b.y) / 2 - view.panY) * zoom / view.zoom,
  }
}

export function placeNode(node: CanvasNode, others: CanvasNode[], point: Point): Point {
  let x = Math.round(point.x - node.width / 2), y = Math.round(point.y - node.height / 2)
  // A free slot in the same column is always reachable in one pass.
  const neighbors = others.filter(item => item.id !== node.id && item.x < x + node.width + 24 && x < item.x + item.width + 24)
  for (const item of neighbors.sort((a, b) => a.y - b.y)) {
    if (item.y >= y + node.height + 24) break
    y = Math.max(y, item.y + item.height + 24)
  }
  return { x, y }
}

// Project only for display and intentional layouts. Receiving an unchanged
// desktop board must not mutate the journal, start an upload or reset undo.
export function planningNodes(nodes: CanvasNode[]): CanvasNode[] {
  return projectCanvasPlanning([{ nodes }], 'mobile')[0].nodes
}

export function layoutNodes(raw: CanvasNode[], mode: Layout, rootId?: string): CanvasNode[] {
  const nodes = planningNodes(raw)
  if (nodes.length < 2) return nodes
  const gap = 40
  const positions = new Map<string, Point>()
  if (mode === 'mindmap') {
    const root = nodes.find(n => n.id === rootId) || nodes[0]
    const pitch = nodes.reduce((value, n) => Math.max(value, Math.hypot(n.width, n.height) + gap), 0)
    const rest = nodes.filter(n => n !== root)
    let index = 0
    for (let ring = 1; index < rest.length; ring++) {
      const count = Math.min(rest.length - index, ring * 6)
      for (let i = 0; i < count; i++) {
        const node = rest[index++]
        const angle = 2 * Math.PI * i / count
        positions.set(node.id, {
          x: Math.round(root.x + (root.width - node.width) / 2 + pitch * ring * Math.cos(angle)),
          y: Math.round(root.y + (root.height - node.height) / 2 + pitch * ring * Math.sin(angle)),
        })
      }
    }
  } else if (mode === 'board') {
    let x = 0
    for (const status of Object.keys(STATUS_LABELS)) {
      let y = 0, width = 0
      for (const node of nodes) {
        if ((node.pm?.status || 'idea') !== status) continue
        positions.set(node.id, { x, y })
        y += node.height + gap
        width = Math.max(width, node.width)
      }
      if (width) x += width + gap * 2
    }
  } else {
    const ordered = [...nodes].sort((a, b) => (a.pm?.dueDate || '~').localeCompare(b.pm?.dueDate || '~'))
    const columns = Math.ceil(Math.sqrt(ordered.length * 1.6))
    let x = 0, y = 0, height = 0
    ordered.forEach((node, i) => {
      if (i && i % columns === 0) { x = 0; y += height + gap * 2; height = 0 }
      positions.set(node.id, { x, y })
      x += node.width + gap
      height = Math.max(height, node.height)
    })
  }
  return nodes.map(n => ({ ...n, ...positions.get(n.id) }))
}

// Snapshots share unmodified records. Never replay a snapshot over a restored or externally changed board.
export function boardHistory() {
  let head: Canvas | undefined
  let before: Canvas[] = [], after: Canvas[] = []
  let previousKey: string | undefined, previousTime = 0
  return {
    record(from: Canvas, to: Canvas, group?: string) {
      if (from === to || from.id !== to.id) return
      if (head !== from) { before = []; previousKey = undefined }
      const time = Date.now()
      if (!group || previousKey !== group || time - previousTime > 900) {
        before = [...before.slice(-39), from]
      }
      previousKey = group
      previousTime = time
      after = []
      head = to
    },
    can(current: Canvas, redo: boolean) {
      return head === current && (redo ? after : before).length > 0
    },
    step(current: Canvas, redo: boolean) {
      if (head !== current) return
      const next = (redo ? after : before).pop()
      if (!next) return
      if (redo) before.push(current)
      else after.push(current)
      previousKey = undefined
      head = next
      return next
    },
  }
}
