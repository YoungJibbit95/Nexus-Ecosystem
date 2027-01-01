import type { Kind, Quota } from '../../../../tools/cloud-foundation/client.mts'
import type { Workspace } from './betaAccount'
import type { SyncStatus } from './syncStatus'

const fold = (text:string) => text.trim().normalize('NFC').toLocaleLowerCase('de')
const fullId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

function owner(w:Workspace) {
  return w.kind==='team' && w.teamName ? 'Team · '+w.teamName : w.kind==='team' ? 'Team' : w.kind==='personal' ? 'Privat' : 'Cloud'
}

// Use the same ID suffix on all devices. Extend collisions before filtering.
export function workspaceLabels(items:Workspace[]) {
  const groups=new Map<string,Workspace[]>()
  const labels=new Map<string,string>()
  for(const item of items) {
    const key=JSON.stringify([fold(item.name),fold(owner(item))])
    const group=groups.get(key)
    if(group) group.push(item)
    else groups.set(key,[item])
  }
  for(const rows of groups.values()) {
    let length=8
    while(length<36 && new Set(rows.map(w=>w.id.slice(-length))).size<rows.length) length++
    for(const w of rows) labels.set(w.id,owner(w)+' · …'+w.id.slice(-length))
  }
  return labels
}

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

type Obstacle = NonNullable<SyncStatus['blockedRecords']>[number]

// Report operations and current queue separately from the remote inventory.
export function uploadProgress(sync:SyncStatus) {
  const { uploaded, pending } = sync
  if (uploaded === undefined || !Number.isSafeInteger(uploaded) || uploaded < 0 ||
      !Number.isSafeInteger(pending) || pending <= 0 || !Number.isSafeInteger(uploaded + pending)) return
  return { sent: uploaded, total: uploaded + pending }
}

export function obstacleGroups(records:readonly Obstacle[] = []) {
  const counts = new Map<Kind,Record<Obstacle['reason'],number>>()
  for (const {kind,reason} of records) {
    const row = counts.get(kind) ?? { size:0, schema:0, id:0 }
    row[reason]++
    counts.set(kind,row)
  }
  return order.flatMap(kind => {
    const row = counts.get(kind)
    return row ? [{kind,label:titles[kind],...row}] : []
  })
}

// A journal can be out of revisions with plenty of space left. The workspace
// snapshot and the individual POST refusal are independent observations.
const exact = new Intl.NumberFormat('de-DE')
export function quotaLabel(reason?:Quota['reason']) {
  switch(reason) {
    case 'workspace_changes': return 'Änderungen im Workspace'
    case 'workspace_bytes': return 'Speicherlimit im Workspace'
    case 'account_bytes': return 'Speicherlimit im Konto'
    default: return 'Cloud-Limit'
  }
}
export function usageWarnings(w:Workspace) {
  const limits:string[]=[]
  const full=(used=-1,limit=0)=>Number.isSafeInteger(used) && Number.isSafeInteger(limit) &&
    limit>0 && used>=limit
  const {changeCount=0,changeLimit=0,journalByteLimit=0,accountJournalByteLimit=0}=w
  if (full(changeCount,changeLimit)) {
    limits.push(exact.format(changeCount)+' von '+exact.format(changeLimit)+
      ' Änderungen im Journal erreicht. Auch Löschungen zählen. Freier Speicher erhöht diese Grenze nicht.')
  }
  if (full(w.journalBytes,journalByteLimit))
    limits.push(quotaLabel('workspace_bytes')+' erreicht · '+exact.format(journalByteLimit)+' Byte.')
  if (full(w.accountJournalBytes,accountJournalByteLimit))
    limits.push(quotaLabel('account_bytes')+' erreicht · '+exact.format(accountJournalByteLimit)+' Byte über alle Workspaces.')
  return limits
}
