import type { Kind } from '../../../../tools/cloud-foundation/client.mts'
import type { Workspace } from './betaAccount'
import type { SyncStatus } from './syncStatus'

const fold = (text:string) => text.trim().normalize('NFC').toLocaleLowerCase('de')
const fullId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

export function workspaceFilter(query:string) {
  const q = fold(query)
  // Pasted UUIDs must never match another project's name or team.
  if (fullId.test(q)) return (w:Workspace) => fold(w.id) === q
  if (/^(?:…|\.{3})[a-f0-9-]+$/.test(q)) {
    const suffix = q.replace(/^(?:…|\.{3})/, '')
    return (w:Workspace) => fold(w.id).endsWith(suffix)
  }
  return (w:Workspace) => [w.name,w.teamName,w.id].some(value => value && fold(value).includes(q))
}

const titles:Record<Kind,string> = {
  note:'Notizen', task:'Aufgaben', reminder:'Erinnerungen', event:'Termine',
  block:'Zeitblöcke', availability:'Verfügbarkeit', canvas:'Canvases', code:'Code-Einträge',
  folder:'Ordner', collection:'Sammlungen', reminderOccurrence:'Erinnerungsstatus',
}
const order = Object.keys(titles) as Kind[]

// Older snapshots only carry the total. Never present absent types as zero.
export function transferGroups(sync:SyncStatus) {
  const total = sync.remoteCount
  if (!total || sync.more || (sync.sequence ?? 0) < (sync.highWater ?? 0) ||
      !['ready','conflict','waiting','paused'].includes(sync.state) ||
      (sync.state==='paused' && !sync.quotaFull && !sync.blocked)) return []
  const counts = 'remoteByKind' in sync ? sync.remoteByKind : undefined
  if (!counts || typeof counts!=='object' || Array.isArray(counts)) return []
  const rows = order.flatMap(kind => {
    const value:unknown = Object.prototype.hasOwnProperty.call(counts,kind)
      ? (counts as Partial<Record<Kind,unknown>>)[kind] : undefined
    return typeof value==='number' && Number.isSafeInteger(value) && value>0
      ? [{kind,label:titles[kind],value}] : []
  })
  if (rows.length!==Object.keys(counts).length || rows.reduce((sum,row) => sum + row.value,0)!==total) return []
  return rows
}
