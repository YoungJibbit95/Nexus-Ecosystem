import type { createApplicationCommandOwner } from '../application/applicationCommands'
import { canonicalContent, instantEpoch } from '../planning/domain'
import type { BetaRuntime } from './betaSession'
import {
  amend, checkChange, EditFailure, ensure, managerKinds, rows,
  type ManagerChange, type ManagerFailure, type ManagerKind, type Row, type Source,
} from './managerChanges'

export { managerKinds, type ManagerChange, type ManagerFailure, type ManagerKind }
export type ManagerItem = {
  kind: ManagerKind
  id: string
  title: string
  content?: string
  status?: string
  priority?: string
  start?: string
  end?: string
  links?: string[]
  lang?: string
  tags?: string[]
  truncated?: boolean
  minutes?: number
  repeat?: string
  subtasks?: string[]
}
type Owner = {
  capture: ReturnType<typeof createApplicationCommandOwner>
  source: () => Source
  pending: Set<string>
}
type Origin = { owner: Owner, generation: string, record: Row, projection: string }
const owners = new WeakMap<BetaRuntime, Owner>()
const origins = new WeakMap<ManagerItem, Origin>()

// Same app and journal on both platforms. No access to command owners or raw
// storage via the public runtime or the structured data sent to the model.
export function bindManagerRuntime(runtime: BetaRuntime, capture: Owner['capture'], source: Owner['source']) {
  owners.set(runtime,{ capture,source,pending:new Set() })
  return runtime
}

const references = { note:'linkedNoteId', code:'linkedCodeId', task:'linkedTaskId', reminder:'linkedReminderId' }
function project(kind: ManagerKind, row: Row, tasks: Map<string,Row>): ManagerItem {
  const title = kind === 'block' ? tasks.get(row.taskId)?.title ?? 'Zeitblock' :
    ['canvas','collection','folder','code'].includes(kind) ? row.name : row.title
  const item: ManagerItem = { kind, id:row.id, title }
  const links = new Set<string>()
  const link = (domain: string, id: unknown) => { if (typeof id === 'string' && id) links.add(domain+':'+id) }
  const referencesOf = (record: Row) => {
    for (const [domain,key] of Object.entries(references)) link(domain,record[key])
  }
  let body: string | undefined
  switch (kind) {
    case 'task':
      body = row.desc
      item.priority = row.priority
      item.status = row.status
      if (row.deadline) item.start = row.deadline
      if (row.durationMinutes) item.minutes = row.durationMinutes
      item.subtasks = row.subtasks.map((v: Row) => (v.done ? '[x] ' : '[ ] ') + v.title)
      if (Array.isArray(row.dependsOnTaskIds)) row.dependsOnTaskIds.forEach((id: string) => link('task',id))
      referencesOf(row)
      break
    case 'note':
    case 'code':
      body = row.content
      if (kind === 'code') item.lang = row.lang
      break
    case 'reminder':
      body = row.msg
      item.status = row.done ? 'done' : 'todo'
      item.start = row.datetime
      item.repeat = row.repeat
      referencesOf(row)
      break
    case 'block':
    case 'event':
      item.start = row.start
      item.end = row.end
      if (kind === 'block') {
        item.status = row.state
        item.minutes = (instantEpoch(row.end)-instantEpoch(row.start))/60000
        link('task',row.taskId)
      }
      break
    case 'collection':
      if (typeof row.description === 'string') body = row.description
      for (const key of ['note','code','task','reminder','canvas']) {
        for (const id of row[key+'Ids']) link(key,id)
      }
      break
    case 'canvas': {
      const nodes = new Map<string,string>()
      body = ''
      for (const node of row.nodes) {
        referencesOf(node)
        nodes.set(node.id,node.title)
        if (body.length <= 16000) body += node.title + (node.type === 'image' ? '' : ' ' + node.content.slice(0,16001)) + '\n'
      }
      for (const edge of row.connections) {
        if (body.length > 16000) break
        body += (nodes.get(edge.fromId) ?? '')+' → '+(nodes.get(edge.toId) ?? '')+
          (typeof edge.label === 'string' ? ' ('+edge.label+')' : '')+'\n'
      }
      break
    }
  }
  link('folder',kind === 'folder' ? row.parentId : row.folderId)
  if (links.size) item.links = [...links]
  if (kind === 'task' || kind === 'note') item.tags = [...row.tags]
  if (typeof body === 'string') {
    // Embedded media are not a text context. Never permit writing a cropped
    // excerpt back as if it were the entire original.
    const head = body.slice(0,16000)
    const media = head.search(/data:[^\s,]{0,192};base64,/i)
    item.content = media < 0 ? head : head.slice(0,media)
    if (item.content.length !== body.length || new TextEncoder().encode(body).length > 16000) item.truncated = true
  }
  return item
}

function remember(owner: Owner, generation: string, kind: ManagerKind, row: Row, tasks: Map<string,Row>) {
  const item = project(kind,row,tasks)
  // Neither the preview nor later store mutations can change this private
  // image of the complete record, including metadata absent from the model.
  origins.set(item,{ owner,generation,record:structuredClone(row),projection:canonicalContent(item) })
  return item
}

export function managerItems(runtime: BetaRuntime): ManagerItem[] {
  const owner = owners.get(runtime)
  if (!owner) return []
  const snapshot = owner.source()
  const generation = snapshot.planning.generation
  const tasks = new Map(rows(snapshot,'task').map(row => [row.id,row]))
  return managerKinds.flatMap(kind => rows(snapshot,kind).map(row => remember(owner,generation,kind,row,tasks)))
}

function originOf(source: Source, owner: Owner, item: ManagerItem) {
  const origin = origins.get(item)
  ensure(origin && origin.owner === owner && origin.generation === source.planning.generation &&
    origin.projection === canonicalContent(item),'stale')
  return origin
}

type Batch = {
  scope: { owner:Owner | undefined, generation?:string }
  updated: Map<ManagerItem,ManagerItem>
  created: Map<number,ManagerItem>
  index: number
}

function verify(source: Source, owner: Owner, item: ManagerItem, batch?: Batch) {
  // Match by the reviewed object, never just a public ID. Even a matching
  // ID from another runtime, generation or older preview is not a successor.
  const original = originOf(source,owner,item)
  const successor = batch?.updated.get(item)
  const origin = successor ? originOf(source,owner,successor) : original
  const record = rows(source,item.kind).find(row => row.id === item.id)
  ensure(record && canonicalContent(record) === canonicalContent(origin.record),'stale')
  return record
}

type Result = { ok:true, id:string } | { ok:false, code:ManagerFailure }
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

// A writer lives for one reviewed selection only. It never refreshes from the
// live store between commands, which could endorse a concurrent device edit.
export function managerBatchWriter(runtime: BetaRuntime) {
  const scope = { owner:owners.get(runtime) }
  const updated = new Map<ManagerItem,ManagerItem>()
  const created = new Map<number,ManagerItem>()
  return {
    created: (index:number) => created.get(index),
    apply: (index:number, change:ManagerChange, key:string, before:ManagerItem | undefined,
        valid:()=>boolean, target:ManagerItem | undefined, allowUnknown:boolean) =>
      commit(runtime,change,key,before,valid,target,allowUnknown,{scope,updated,created,index}),
  }
}

export function managerApply(runtime: BetaRuntime, change: ManagerChange, key: string,
    before: ManagerItem | undefined, valid: () => boolean, targetBefore?: ManagerItem,
    allowUnknown = false): Promise<Result> {
  return commit(runtime,change,key,before,valid,targetBefore,allowUnknown)
}

// The caller authenticates the proposed operation and supplies a synchronous
// revocation check. Recheck inside the serialized transaction after draft flush.
async function commit(runtime: BetaRuntime, change: ManagerChange, key: string,
    before: ManagerItem | undefined, valid: () => boolean, targetBefore: ManagerItem | undefined,
    allowUnknown:boolean, batch?:Batch): Promise<Result> {
  const owner = owners.get(runtime)
  if (!owner || (batch && batch.scope.owner !== owner)) return { ok:false,code:'inactive' }
  if (typeof key !== 'string' || !uuid.test(key)) return { ok:false,code:'invalid' }
  const receipt = 'manager:'+key.toLowerCase()
  if (owner.pending.has(receipt)) return { ok:false,code:'duplicate' }
  owner.pending.add(receipt)
  try {
    const c = structuredClone(change)
    checkChange(c)
    const active = () => ensure(owners.get(runtime) === owner && valid() === true,'inactive')
    active()
    const expected = owner.capture.expected()
    if (batch) {
      batch.scope.generation ??= expected.generation
      ensure(expected.generation === batch.scope.generation,'stale')
    }
    ensure(await runtime.save(),'storage')
    active()
    let id: string | undefined, after: ManagerItem | undefined
    await owner.capture.editProject(current => {
      active()
      const { planning } = current
      ensure(!Object.prototype.hasOwnProperty.call(planning.receipts,receipt),'duplicate')
      ensure(planning.generation === expected.generation && planning.revision === expected.revision,'stale')
      ensure(c.id ? before && before.kind === c.kind && before.id === c.id : !before,'stale')
      ensure(c.target ? targetBefore && targetBefore.kind+':'+targetBefore.id === c.target : !targetBefore,'stale')
      const row = before && verify(current,owner,before,batch)
      const target = targetBefore && { kind:targetBefore.kind, row:verify(current,owner,targetBefore,batch) }
      if (before && c.content !== undefined && c.kind !== 'canvas') {
        ensure(!before.truncated && !batch?.updated.get(before)?.truncated,'conflict')
      }
      const next = structuredClone(current)
      id = amend(next,c,row,target,new Date().toISOString(),allowUnknown)
      if (batch) {
        const written = rows(next,c.kind).find(r=>r.id===id)
        ensure(written,'storage')
        const tasks = c.kind==='block' ? new Map(rows(next,'task').map(t=>[t.id,t])) : new Map<string,Row>()
        after = remember(owner,planning.generation,c.kind,written,tasks)
      }
      // A receipt protects against retries after a reload without persisting the
      // prompt, note text, source code, or any of the agent's other context.
      next.planning.receipts[receipt] = { command:JSON.stringify({kind:c.kind,key:receipt,id}),
        revision:++next.planning.revision, ids:[id], issues:[] }
      return next
    })
    ensure(id,'storage')
    // Expose the transaction image to this selection only after the journal
    // acknowledged it. The next command still verifies it against live data.
    if (batch && after) {
      if (before) batch.updated.set(before,after)
      else batch.created.set(batch.index,after)
    }
    // A listener must never turn a committed change into a retryable failure.
    try {
      if (typeof window !== 'undefined' && valid()) window.dispatchEvent(new Event('nexus-cloud-sync'))
    } catch { /* the scheduled workspace sync also picks up durable changes */ }
    return { ok:true,id }
  } catch (error) {
    return { ok:false,code:error instanceof EditFailure ? error.code : 'storage' }
  } finally { owner.pending.delete(receipt) }
}
