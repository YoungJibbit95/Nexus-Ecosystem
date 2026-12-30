// Declarative, inert data. No model-provided component names, URLs, props, styles or event handlers.
type Base = { title: string; subtitle?: string }
type Node = { id: string; label: string; detail?: string }
type Edge = { from: string; to: string; label?: string }
type Milestone = { label: string; date: string; detail?: string; status?: 'done' | 'active' | 'planned' }
type Block = {
  kind: 'text' | 'heading' | 'metric' | 'input' | 'toggle' | 'button' | 'card'
  label: string
  detail?: string
  target?: string
  counter?: 'remaining'
}

export type GraphSpec = Base & { kind: 'graph'; nodes: Node[]; edges: Edge[] }
export type ChartSpec = Base & { kind: 'chart'; items: { label: string; value: number }[]; unit?: string }
export type TimelineSpec = Base & { kind: 'timeline'; items: Milestone[] }
export type PrototypeSpec = Base & { kind: 'prototype'; screens: { id: string; title: string; blocks: Block[] }[] }
export type VisualSpec = GraphSpec | ChartSpec | TimelineSpec | PrototypeSpec

export const visualPrompt = [
  'visual ist ein JSON-Objekt mit kind, title, optional subtitle und nur den Feldern einer Variante.',
  'graph: nodes:[{id,label,detail?}] (max. 12), edges:[{from,to,label?}] (max. 24, IDs vorhandener Knoten).',
  'chart: items:[{label,value}] (max. 20, value ist eine Zahl), optional unit (max. 24 Zeichen).',
  'timeline: items:[{label,date,detail?,status?}] (max. 20 in Reihenfolge, date ist Text, status done/active/planned).',
  'prototype: screens:[{id,title,blocks:[{kind,label,detail?,target?}]}] (max. 8 Seiten à 16 Blöcke).',
  'Blöcke heading/text/card/metric/input/toggle/button. metric hat den Wert in detail. button und card können per target auf eine Seiten-ID verweisen.',
  'Eindeutige IDs aus 1–32 Buchstaben (ASCII), Ziffern, _ oder -. Titel und Labels bis 100 Zeichen, Details bis 280 Zeichen. Nur Text, kein Code, keine URLs, keine Echtdaten in Eingabefeldern.',
].join(' ')

function record(x: unknown, fields: string[]): x is Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Object.getPrototypeOf(x) !== Object.prototype) return false
  return Reflect.ownKeys(x).every(k => {
    const d = Object.getOwnPropertyDescriptor(x, k)
    return typeof k === 'string' && fields.includes(k) && !!d?.enumerable && 'value' in d
  })
}

function list(x: unknown, max: number, min = 1): x is unknown[] {
  return Array.isArray(x) && Object.getPrototypeOf(x) === Array.prototype &&
    x.length >= min && x.length <= max && Reflect.ownKeys(x).length === x.length + 1 &&
    Array.from({ length: x.length }, (_, i) => Object.getOwnPropertyDescriptor(x, i))
      .every(d => !!d?.enumerable && 'value' in d)
}

function text(x: unknown, limit = 100): x is string {
  return typeof x === 'string' && x.length <= limit && !!x.trim() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(x)
}

function optional(x: Record<string, unknown>, key: string, limit = 280) {
  return !(key in x) || text(x[key], limit)
}

function uniqueId(id: unknown, seen: Set<string>) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,32}$/.test(id) || seen.has(id)) return false
  seen.add(id)
  return true
}

function valid(value: unknown): value is VisualSpec {
  const keys = ['kind', 'title', 'subtitle']
  if (!record(value, [...keys, 'screens', 'nodes', 'edges', 'items', 'unit']) ||
      !text(value.title) || !optional(value, 'subtitle')) return false
  const ids = new Set<string>()
  switch (value.kind) {
    case 'graph': {
      if (!record(value, [...keys, 'nodes', 'edges']) || !list(value.nodes, 12) || !list(value.edges, 24, 0)) return false
      return value.nodes.every(n => record(n, ['id', 'label', 'detail']) && uniqueId(n.id, ids) &&
        text(n.label) && optional(n, 'detail')) &&
        value.edges.every(e => record(e, ['from', 'to', 'label']) && text(e.from) && text(e.to) &&
          ids.has(e.from) && ids.has(e.to) && e.from !== e.to && optional(e, 'label', 100))
    }
    case 'chart':
      return record(value, [...keys, 'items', 'unit']) && optional(value, 'unit', 24) && list(value.items, 20) &&
        value.items.every(i => record(i, ['label', 'value']) && text(i.label) &&
          typeof i.value === 'number' && Number.isFinite(i.value) && Math.abs(i.value) <= Number.MAX_SAFE_INTEGER)
    case 'timeline':
      return record(value, [...keys, 'items']) && list(value.items, 20) &&
        value.items.every(i => record(i, ['label', 'date', 'detail', 'status']) && text(i.label) &&
          text(i.date) && optional(i, 'detail') && (!('status' in i) ||
            i.status === 'active' || i.status === 'done' || i.status === 'planned'))
    case 'prototype': {
      if (!record(value, [...keys, 'screens']) || !list(value.screens, 8)) return false
      for (const screen of value.screens) {
        if (!record(screen, ['id', 'title', 'blocks']) || !uniqueId(screen.id, ids) || !text(screen.title)) return false
      }
      return value.screens.every(s => record(s, ['id', 'title', 'blocks']) && list(s.blocks, 16) &&
        s.blocks.every(b => record(b, ['kind', 'label', 'detail', 'target', 'counter']) &&
          typeof b.kind === 'string' && ['heading', 'text', 'card', 'metric', 'input', 'toggle', 'button'].includes(b.kind) &&
          text(b.label) && optional(b, 'detail') &&
          (!('counter' in b) || (b.kind === 'metric' && b.counter === 'remaining' &&
            typeof b.detail === 'string' && /^\d{1,12}$/.test(b.detail))) &&
          (!('target' in b) ||
            ((b.kind === 'button' || b.kind === 'card') && text(b.target) && ids.has(b.target)))))
    }
    default:
      return false
  }
}

// A detached snapshot keeps prototype inputs and later caller mutations out of the exported JSON.
export function parseVisual(value: unknown): VisualSpec | null {
  try {
    if (typeof value === 'string') {
      if (value.length > 24000) return null
      value = JSON.parse(value)
    }
    if (!valid(value)) return null
    const json = JSON.stringify(value)
    return json.length <= 24000 ? JSON.parse(json) : null
  } catch {
    return null
  }
}
