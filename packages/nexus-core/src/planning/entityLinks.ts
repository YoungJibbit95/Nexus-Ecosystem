import { canonicalContent, type TaskRecord } from './domain'

export type EntityRef = { kind: 'note'; id: string } | { kind: 'canvas-node'; canvasId: string; id: string }
export type EntityCatalog = { notes: { id: string; title: string; content: string; [key: string]: unknown }[]; canvases: { id: string; name: string; nodes: { id: string; title: string; content: string; [key: string]: unknown }[] }[] }
export type ResolvedEntity = { ref: EntityRef; title: string; summary: string; revision: string }
export const entityIdentity = (ref: EntityRef) => ref.kind === 'note' ? `note:${JSON.stringify(ref.id)}` : `canvas-node:${JSON.stringify([ref.canvasId, ref.id])}`
export function validEntityRef(value: unknown): value is EntityRef {
  const ref = value as EntityRef
  return Boolean(ref && typeof ref.id === 'string' && ref.id && (ref.kind === 'note' || ref.kind === 'canvas-node' && typeof ref.canvasId === 'string' && ref.canvasId))
}
export function resolveEntity(catalog: EntityCatalog, ref: EntityRef): ResolvedEntity | null {
  if (!validEntityRef(ref)) return null
  const candidates = ref.kind === 'note' ? catalog.notes.filter(note => note.id === ref.id) : catalog.canvases.filter(canvas => canvas.id === ref.canvasId).flatMap(canvas => canvas.nodes.filter(node => node.id === ref.id))
  if (candidates.length !== 1) return null
  const source = candidates[0]
  return { ref: structuredClone(ref), title: source.title || (ref.kind === 'note' ? 'Notiz' : 'Canvas-Knoten'), summary: source.content.replace(/[#*`\[\]()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220), revision: canonicalContent(source) }
}
type LinkRow<T> = {
  ref: EntityRef | null; kind: EntityRef['kind']; legacyId?: string; resolved: T | null; message?: string
}

function collectTaskLinks<T>(task: TaskRecord, resolve: (ref: EntityRef) => T | null,
  findLegacy: (id: string) => EntityRef | null | undefined): LinkRow<T>[] {
  const typed = Array.isArray(task.entityLinks) ? task.entityLinks.filter(validEntityRef) : []
  const rows: LinkRow<T>[] = typed.map(ref => ({ ref, kind: ref.kind, resolved: resolve(ref) }))
  if (typeof task.linkedNoteId === 'string' && task.linkedNoteId && !typed.some(ref => ref.kind === 'note' && ref.id === task.linkedNoteId)) {
    const ref = { kind: 'note' as const, id: task.linkedNoteId }
    rows.push({ ref, kind: 'note', resolved: resolve(ref) })
  }
  if (typeof task.linkedCanvasNodeId === 'string' && task.linkedCanvasNodeId && !typed.some(ref => ref.kind === 'canvas-node' && ref.id === task.linkedCanvasNodeId)) {
    const ref = findLegacy(task.linkedCanvasNodeId)
    if (ref) rows.push({ ref, kind: 'canvas-node', resolved: resolve(ref) })
    else rows.push({ ref: null, kind: 'canvas-node', legacyId: task.linkedCanvasNodeId, resolved: null,
      message: ref === null ? 'Alte Knoten-ID ist in mehreren Canvas-Projekten vorhanden. Projekt ausdrücklich wählen.' : 'Verknüpfter Canvas-Knoten fehlt. Alte ID bleibt bis zur Reparatur erhalten.' })
  }
  return rows
}

export function taskEntityLinks(task: TaskRecord, catalog: EntityCatalog): LinkRow<ResolvedEntity>[] {
  return collectTaskLinks(task, ref => resolveEntity(catalog, ref), id => {
    let match: EntityRef | undefined
    for (const canvas of catalog.canvases) for (const node of canvas.nodes) {
      if (node.id !== id) continue
      if (match) return null
      match = { kind: 'canvas-node', canvasId: canvas.id, id }
    }
    return match
  })
}

// For immutable view snapshots only. Editing and revision checks continue to
// use resolveEntity. Null means ambiguous, undefined means absent.
type Titles = Map<string, string | null>
const noteTitles = new WeakMap<EntityCatalog['notes'], Titles>()
const canvasTitles = new WeakMap<EntityCatalog['canvases'], {
  titles: Titles; legacy: Map<string, EntityRef | null>
}>()
function addUnique<T>(map: Map<string, T | null>, id: string, value: T) {
  map.set(id, map.has(id) ? null : value)
}

function indexCanvases(canvases: EntityCatalog['canvases']) {
  let index = canvasTitles.get(canvases)
  if (index) return index
  index = { titles: new Map(), legacy: new Map() }
  for (const canvas of canvases) for (const node of canvas.nodes) {
    const ref = { kind: 'canvas-node' as const, canvasId: canvas.id, id: node.id }
    addUnique(index.titles, entityIdentity(ref), node.title || 'Canvas-Knoten')
    addUnique(index.legacy, node.id, ref)
  }
  canvasTitles.set(canvases, index)
  return index
}

/** Resolve buttons without reading, summarizing or serializing document bodies. */
export function taskEntityLabels(task: TaskRecord, catalog: EntityCatalog): LinkRow<{ title: string }>[] {
  return collectTaskLinks(task, ref => {
    if (!validEntityRef(ref)) return null
    if (ref.kind === 'canvas-node') {
      const title = indexCanvases(catalog.canvases).titles.get(entityIdentity(ref))
      return title ? { title } : null
    }
    let titles = noteTitles.get(catalog.notes)
    if (!titles) {
      titles = new Map()
      for (const note of catalog.notes) addUnique(titles, note.id, note.title || 'Notiz')
      noteTitles.set(catalog.notes, titles)
    }
    const title = titles.get(ref.id)
    return title ? { title } : null
  }, id => {
    const ref = indexCanvases(catalog.canvases).legacy.get(id)
    return ref ? { ...ref } : ref
  })
}
