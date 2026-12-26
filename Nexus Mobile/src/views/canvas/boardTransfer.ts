import type { parseCanvasImportPayload } from '../../../../Nexus Main/src/views/canvas/canvasExport'
import type { Canvas, CanvasNode, CanvasProjectMeta } from '../../store/canvasStore'

export const MAX_BOARD_BYTES = 10 * 1024 * 1024
type Row = Record<string, unknown>
const row = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value)

function project(node: Row): Row {
  if (!row(node.pm)) return node
  const pm = node.pm
  return {
    ...node, status: pm.status ?? node.status, priority: pm.priority ?? node.priority,
    dueDate: pm.dueDate ?? node.dueDate, owner: pm.owner ?? node.owner,
    tags: pm.tags ?? node.tags, progress: pm.progress ?? node.progress, effort: pm.estimate ?? node.effort,
  }
}

/** Main validates the graph and assigns fresh node, checklist and edge IDs.
 * Keep additional mobile planning fields and avoid silent truncation to Main's narrower limits. */
export function readBoard(text: string, parse: typeof parseCanvasImportPayload): { board: Canvas; warnings: string[] } {
  let payload: unknown
  try { payload = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new Error('Die Datei enthält kein gültiges JSON.') }
  if (!row(payload) || (payload.app != null && payload.app !== 'nexus-canvas') ||
    (payload.version != null && payload.version !== 1)) throw new Error('Dieses Canvas-Format wird nicht unterstützt.')
  const source = row(payload.canvas) ? payload.canvas : payload
  const nodes = source.nodes
  const links = source.connections ?? []
  if (!Array.isArray(nodes) || !nodes.length || !Array.isArray(links)) throw new Error('Die Datei enthält kein Canvas mit Karten.')
  if (nodes.length > 2000 || links.length > 5000) throw new Error('Pro Datei sind bis zu 2.000 Karten und 5.000 Verbindungen möglich.')
  const ids = new Set<string>()
  const rows = nodes.map((node): Row => {
    if (!row(node) || typeof node.id !== 'string' || !node.id || node.id.length > 160 || ids.has(node.id)) {
      throw new Error('Die Karten haben fehlende oder doppelte IDs.')
    }
    ids.add(node.id)
    if ((typeof node.content === 'string' && node.content.length > 120000) ||
        (Array.isArray(node.items) && node.items.length > 240)) throw new Error('Eine Karte enthält zu viel Text oder zu viele Listeneinträge.')
    return node
  })
  const result = parse({ name: source.name, nodes: rows.map(project), connections: links })
  if (!result.ok) throw new Error('Das Canvas konnte nicht gelesen werden.')
  const { canvas, warnings } = result
  const cards = canvas.nodes.map((node, i): CanvasNode => {
    const raw = rows[i]
    const pm: CanvasProjectMeta = {}
    if (typeof node.status === 'string') pm.status = node.status
    if (typeof node.priority === 'string') pm.priority = node.priority
    if (node.dueDate) pm.dueDate = node.dueDate
    if (node.owner) pm.owner = node.owner
    if (node.tags) pm.tags = node.tags
    if (node.progress != null) pm.progress = node.progress
    if (node.effort != null) pm.estimate = node.effort
    if (row(raw.pm)) {
      const extra = raw.pm
      if (extra.status === 'idea' || extra.status === 'backlog' || extra.status === 'review') pm.status = extra.status
      if (typeof extra.milestone === 'string') pm.milestone = extra.milestone.slice(0, 160)
      if (typeof extra.blockedReason === 'string') pm.blockedReason = extra.blockedReason.slice(0, 1000)
      if (typeof extra.estimate === 'number') pm.estimate = Math.max(0, Math.min(10000, extra.estimate))
      if (Array.isArray(extra.tags)) pm.tags = extra.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 40).map(tag => tag.slice(0, 80))
    }
    return {
      ...node, pm, content: typeof raw.content === 'string' ? raw.content : node.content,
      title: typeof raw.title === 'string' ? raw.title.slice(0, 240) : node.title,
    }
  })
  const pairs = new Set<string>()
  const connections = canvas.connections.filter(link => {
    const pair = link.fromId + '>' + link.toId
    if (pairs.has(pair)) return false
    pairs.add(pair)
    return true
  })
  if (links.length > connections.length) warnings.push('Ungültige oder doppelte Verbindungen werden übersprungen.')
  return { board: { ...canvas, nodes: cards, connections }, warnings }
}
