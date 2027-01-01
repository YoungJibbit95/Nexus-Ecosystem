import { createDeviceClient, CloudError, journalIssue, type EntryLimit, type Quota, largeNoteBytes, largeCanvasBytes, type Change, type Mutation, type Transport } from '../../../../tools/cloud-foundation/client.mts'

import { isSyncableCanvasImage } from './canvasImage.ts'
import { validInstant } from '../reminders/reminderDomain.ts'
import { kinds, tables, otherRecord } from './catalog.ts'
import type { Kind } from '../../../../tools/cloud-foundation/client.mts'
type RecordValue = Record<string, any>
type Revision = { version: number, value: RecordValue | null }
type Obstacle = 'id'|'size'|'schema'
type Entry = { kind: Kind, id: string, value: RecordValue | null, blocked?: Obstacle, imagePosition?: number, measure?: EntryLimit }
type SyncResult = {
  pending:number, waiting:number, more:boolean, retryAfterMs:number
  quota?: Quota & {kind:Kind,position?:number}
  quotaFull:boolean, uploaded:number, downloaded:number, lastUpload?:number
  remoteCount:number, sequence:number, highWater:number
  remoteByKind:Readonly<Partial<Record<Kind,number>>>
  blocked:{kind:Kind, reason:Obstacle, position?:number, imagePosition?:number, measure?:EntryLimit, refusedBytes?:number}[]
  conflicts:{key:string,version:number,title:string,localRevision:string}[]
}
type State = {
  cursor: string
  sequence: number
  highWater?: number
  acknowledgedThrough?: number
  quotaFull?: boolean
  quota?: {job:string, key:string, detail:Quota}
  lastUpload?: number
  unassigned?: Set<string>
  waitingForSource?: Map<string, Revision>
  base: Map<string, Revision>
  pending: Map<string, Mutation>
  // Jobs lacking this marker may have reached the server, including jobs
  // written by a previous client. Always replay those unchanged.
  unattempted?: Set<string>
  largeNoteJobs?: Set<string>
  largeCanvasJobs?: Set<string>
  rejectedSize?: Map<string,string>
  conflicts: Map<string, Revision>
}
export type Store = {
  holdOccurrences?(): boolean
  initialDefault?(): RecordValue | undefined
  getState(): { notes: any[], reminders: any[], tasks: any[], events: any[], openNoteIds: string[], activeNoteId: string | null
    codes?: any[], openCodeIds?: string[], activeCodeId?: string|null, folders?: any[], workspaces?: any[],
    activeWorkspaceId?: string|null, canvases?: any[], activeCanvasId?: string|null,
    blocks?: any[], availabilityRows?: any[], occurrences?: any[] }
  setState(update: any): void
  subscribe(fn: () => void): () => void
}
export type Journal = {
  read(): Promise<State | undefined>
  write(value: State): Promise<void>
  replace?(previous: State, next: State): Promise<void>
}
const tags = (x: unknown) => Array.isArray(x) && x.every(v => typeof v === 'string')
const stamp = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x))
const assertValid: (ok: unknown) => asserts ok = ok => { if (!ok) throw new CloudError('protocol') }
function timezone(zone: unknown) {
  if (typeof zone !== 'string' || !zone) return false
  try { new Intl.DateTimeFormat('en',{timeZone: zone}); return true } catch { return false }
}
function canonical(kind: Kind, id: string, value: RecordValue) {
  if (kind !== 'note' && kind !== 'reminder' && kind !== 'task' && kind !== 'event') {
    return otherRecord(kind,id,value)
  }
  if (kind === 'event') {
    // Calendar authorizations, raw ICS archives and import receipts never leave the device.
    const fields = ['title','start','end','timeZone','allDay','revision','source']
    assertValid(Object.keys(value).every(k => fields.includes(k)) &&
      typeof value.title === 'string' && value.title.trim().length > 0 &&
      stamp(value.start) && stamp(value.end) && Date.parse(value.end) > Date.parse(value.start) &&
      timezone(value.timeZone) && typeof value.allDay === 'boolean' &&
      Number.isSafeInteger(value.revision) && value.revision >= 0)
    const source = value.source
    assertValid(source && typeof source === 'object' && !Array.isArray(source) &&
      ['manual','ics'].includes(source.kind) && Object.keys(source).every(k =>
        ['kind','uid','rule'].includes(k) && typeof source[k] === 'string'))
    const origin = Object.fromEntries(['kind','uid','rule'].filter(k => source[k] !== undefined)
      .map(k => [k,source[k]]))
    return Object.fromEntries(fields.map(k => [k,k === 'source' ? origin : value[k]]))
  }
  if (kind === 'task') {
    const allowed = ['title','desc','status','priority','deadline','deadlineTimeZone','durationMinutes','tags','color','subtasks',
      'blocked','blockedReason','dependsOnTaskIds','linkedCanvasNodeId','created','updated',
      'linkedNoteId','folderId','notes','entityLinks','promotionSource']
    assertValid(Object.keys(value).every(k => allowed.includes(k)))
    assertValid(typeof value.title === 'string' && typeof value.desc === 'string')
    assertValid(['todo','doing','done'].includes(value.status) && ['low','mid','high'].includes(value.priority))
    assertValid(stamp(value.created) && stamp(value.updated) && tags(value.tags))
    assertValid(value.deadline === undefined || value.deadline === '' || stamp(value.deadline))
    assertValid(value.deadlineTimeZone === undefined || timezone(value.deadlineTimeZone))
    assertValid(value.durationMinutes === undefined || (Number.isFinite(value.durationMinutes) &&
      value.durationMinutes > 0 && value.durationMinutes <= 10080))
    assertValid(value.blocked === undefined || typeof value.blocked === 'boolean')
    assertValid(value.dependsOnTaskIds === undefined || tags(value.dependsOnTaskIds))
    assertValid(value.folderId == null || typeof value.folderId === 'string')
    for (const k of ['notes','color','blockedReason','linkedNoteId','linkedCanvasNodeId']) {
      assertValid(value[k] === undefined || typeof value[k] === 'string')
    }
    const reference = (ref:unknown) => {
      if (!ref || typeof ref!=='object' || Array.isArray(ref)) return false
      const r=ref as RecordValue
      const id=(s:unknown)=>typeof s==='string' && !!s.trim() && s.length<=128
      return id(r.id) && (r.kind==='note' ? Object.keys(r).length===2 :
        r.kind==='canvas-node' && id(r.canvasId) && Object.keys(r).length===3)
    }
    assertValid(value.entityLinks===undefined || (Array.isArray(value.entityLinks) && value.entityLinks.every(reference)))
    assertValid(value.promotionSource===undefined || reference(value.promotionSource))
    assertValid(Array.isArray(value.subtasks))
    const seen = new Set<string>()
    const subtasks = value.subtasks.map((v: unknown) => {
      assertValid(typeof v === 'object' && v !== null && !Array.isArray(v))
      const item = v as RecordValue
      assertValid(Object.keys(item).length === 3 && typeof item.id === 'string' && !!item.id &&
        !seen.has(item.id) && typeof item.title === 'string' && typeof item.done === 'boolean')
      seen.add(item.id)
      return {id:item.id,title:item.title,done:item.done}
    })
    return Object.fromEntries(allowed.filter(k => value[k] !== undefined)
      .map(k => [k, k === 'subtasks' ? subtasks : value[k]]))
  }
  const keys = kind === 'note' ? ['title','content','tags','created','updated','backlinks','pinned','folderId']
    : ['title','msg','datetime','repeat','done','snoozeUntil','linkedNoteId','linkedTaskId','folderId','notes']
  assertValid(Object.keys(value).every(k => keys.includes(k)) && typeof value.title === 'string')
  if (kind === 'note') {
    assertValid(typeof value.content === 'string' && tags(value.tags) && stamp(value.created) && stamp(value.updated))
    assertValid(value.pinned === undefined || typeof value.pinned === 'boolean')
    assertValid(value.backlinks === undefined || tags(value.backlinks))
  } else {
    assertValid(typeof value.msg === 'string' && validInstant(value.datetime) && typeof value.done === 'boolean')
    assertValid(['none','daily','weekly','monthly'].includes(value.repeat))
    assertValid(value.snoozeUntil === undefined || validInstant(value.snoozeUntil))
    for (const k of ['notes','linkedNoteId','linkedTaskId']) assertValid(value[k] === undefined || typeof value[k] === 'string')
  }
  assertValid(value.folderId == null || typeof value.folderId === 'string')
  return Object.fromEntries(keys.filter(k => value[k] !== undefined).map(k => [k, value[k]]))
}
function snapshot(store: Store, large=false, boards=false, target?:Mutation) {
  const missing:SyncResult['blocked'] = []
  const incomplete = new Set<Kind>()
  const positions=new Map<string,number>()
  const items = Object.assign(new Map<string, Entry>(),{missing,incomplete,positions})
  const current = store.getState()
  for (const kind of kinds) {
    if (target && kind!==target.kind) continue
    if (kind==='reminderOccurrence' && store.holdOccurrences?.()) {
      incomplete.add(kind)
      continue
    }
    for (const [index,row] of (current[tables[kind]] ?? []).entries()) {
      if (target?.op==='put' && row?.id!==target.id) continue
      // A damaged record has no safe journal key. Its current local position
      // is diagnostic only and never sent, persisted or used as an identity.
      if (typeof row?.id !== 'string' || !row.id.trim()) {
        missing.push({kind,reason:'id',position:index+1})
        incomplete.add(kind)
        continue
      }
      const {id,dirty,...fields}=row
      const key = kind + ':' + id
      positions.set(key,index+1)
      if (items.has(key) || journalIssue(kind,id,null)==='id') {
        incomplete.add(kind)
        items.set(key,{kind,id,value:null,blocked:'id'})
        continue
      }
      // A large board may contain megabytes of media. Reject an already
      // oversized payload before sorting or cloning the nested node graph.
      let measure:EntryLimit|undefined
      const recordLimit=(value:EntryLimit)=>{ measure=value }
      if (kind === 'canvas' && journalIssue(kind,id,fields,large,boards,recordLimit) === 'size') {
        items.set(key,{kind,id,value:null,blocked:'size',measure})
        continue
      }
      try {
        const value = canonical(kind,id,fields)
        const blocked = journalIssue(kind,id,value,large,boards,recordLimit)
        if (blocked==='id') incomplete.add(kind)
        items.set(key,blocked ? {kind,id,value:null,blocked,measure} : {kind,id,value:structuredClone(value)})
      } catch (error) {
        if (!(error instanceof CloudError && error.code === 'protocol')) throw error
        const image = kind === 'canvas' && Array.isArray(fields.nodes)
          ? fields.nodes.findIndex((n:RecordValue) => n?.type==='image' && !isSyncableCanvasImage(n.content)) : -1
        items.set(key,{kind,id,value:null,blocked:'schema',...(image>=0 ? {imagePosition:image+1} : {})})
      }
    }
  }
  return items
}
const uncertain = (local:ReturnType<typeof snapshot>,key:string) =>
  !local.has(key) && local.incomplete.has(key.slice(0,key.indexOf(':')) as Kind)
const equal = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b)
// Importing the source first can cause the reminder controller to synthesize
// a pristine local occurrence before a later page conveys its delivery status.
// A real delivery, snooze or local reschedule must still require review.
function generatedOccurrence(key:string, value:RecordValue|null, local:ReturnType<typeof snapshot>, state:State) {
  if (!key.startsWith('reminderOccurrence:') || state.base.has(key) || state.pending.has(key) ||
      !value || value.outcome!=='idle' || value.index!==0 || value.skipped!==0 || value.anchor!==value.datetime) return false
  const parent='reminder:'+value.reminderId
  const source=state.base.get(parent)?.value
  return !!source && equal(source,local.get(parent)?.value) &&
    ['repeat','datetime','done','snoozeUntil'].every(k => source[k]===value[k])
}

function change(store: Store, kind: Kind, id: string, value: RecordValue | null) {
  const s = store.getState()
  const field = tables[kind]
  const previous = s[field]
  assertValid(previous)
  const rows = [...previous]
  const i = rows.findIndex(row => row?.id === id)
  if (value) {
    const row = { ...value, id, ...(kind === 'note' || kind === 'code' ? {dirty:false} : {}) }
    if (i < 0) rows.unshift(row)
    else rows[i] = row
  } else if (i >= 0) rows.splice(i,1)
  const open = s.openNoteIds.filter(v => v !== id)
  const codes = (s.openCodeIds ?? []).filter(v => v !== id)
  store.setState({ [field]: rows, ...(!value && kind === 'note'
    ? { openNoteIds: open, activeNoteId: s.activeNoteId === id ? open[0] ?? null : s.activeNoteId } : {}),
    ...(!value && kind === 'code' ? {openCodeIds:codes,activeCodeId:s.activeCodeId===id ? codes[0]??null : s.activeCodeId} : {}),
    ...(!value && kind === 'canvas' && s.activeCanvasId === id ? {activeCanvasId:null} : {}),
    ...(!value && kind === 'collection' && s.activeWorkspaceId === id ? {activeWorkspaceId:null} : {}) })
}

// A queued write is immutable until acknowledged, including after process loss.
// The durable app store is flushed before the cursor. Replaying a page is idempotent.
export function createReplica(store: Store, journal: Journal, request: Transport,
    flush: () => Promise<boolean>, current: () => boolean, now: () => number = Date.now) {
  // Leave headroom below the per-device 240 requests/minute limit. Short
  // interactive exchanges can burst. Initial sync yields after each slice,
  // rather than holding the workspace busy for the entire upload.
  let debt = 0, serverWait = 0, large = false, boards = false
  const guard = () => { if (!current()) throw new CloudError('unauthorized') }
  const cooldown = () => Math.ceil(Math.max(0,debt-now()))
  const checkServer = () => {
    const wait = serverWait-now()
    if (wait>0) throw new CloudError('rate_limited',Math.ceil(wait))
  }
  const client = createDeviceClient(async input => {
    debt = Math.max(now(),debt)+290
    return request(input)
  })
  let last: SyncResult | undefined
  // The dialog may look up a title locally while this exact row remains in place.
  // Titles, IDs and data never enter the sync status or an error response.
  let locations = new Map<string,string>()
  function localLabel(kind:Kind, position:number) {
    if (!current()) return
    const id=locations.get(kind+':'+position)
    if (!id) return
    const row=store.getState()[tables[kind]]?.[position-1]
    if (row?.id!==id) return
    const label=row.title ?? row.name
    if (typeof label==='string' && label.trim()) return label.trim().slice(0,120)
  }
  let posted=0, received=0
  let busy = false
  let choices = new Map<string, {value:RecordValue|null,localRevision:string}>()
  const decode = (row:Change) => {
    assertValid(store.getState()[tables[row.kind]])
    if (row.kind === 'availability') assertValid(row.id === 'availability')
    if (row.op === 'put') row.value = canonical(row.kind,row.id,row.value)
  }
  // An old generation can only be replaced after explicit confirmation. No writes
  // are sent while rebuilding. A missing row is a choice, not an implicit deletion.
  async function recover() {
    if (busy) throw new CloudError('unavailable')
    busy=true
    try {
      guard()
      if (!journal.replace || !await flush()) throw new Error('storage')
      const previous = await journal.read()
      guard()
      if (!previous) throw new Error('storage')
      const next: State = {cursor:'0',sequence:0,base:new Map(),pending:new Map(),conflicts:new Map()}
      let water: number|undefined
      for (;;) {
        checkServer()
        if (cooldown()>1980) await new Promise(resolve => setTimeout(resolve,cooldown()))
        guard()
        const page = await client.pull(next.cursor,50)
        guard()
        large=page.noteBytes===largeNoteBytes
        boards=page.canvasBytes===largeCanvasBytes
        water ??= page.highWater
        assertValid(page.highWater === water)
        for (const row of page.changes) {
          assertValid(row.seq === ++next.sequence)
          decode(row)
          const key = row.kind+':'+row.id
          assertValid(row.version === (next.base.get(key)?.version ?? 0)+1)
          next.base.set(key,{version:row.version,value:row.op === 'put' ? row.value : null})
        }
        next.cursor=page.cursor
        if (!page.hasMore) break
      }
      assertValid(next.sequence === water)
      if (!await flush()) throw new Error('storage')
      guard()
      const local = snapshot(store,large,boards)
      for (const key of new Set([...local.keys(),...next.base.keys()])) {
        const remote = next.base.get(key) ?? {version:0,value:null}
        if (local.get(key)?.blocked || !equal(local.get(key)?.value ?? null,remote.value)) next.conflicts.set(key,remote)
      }
      await journal.replace(previous,next)
      guard()
      last = undefined
      choices.clear()
      locations.clear()
    } catch (error) {
      if (error instanceof CloudError && error.code==='rate_limited') serverWait=now()+(error.retryAfterMs ?? 60000)
      throw error
    } finally { busy=false }
  }
  async function sync(decision?: { key:string, version:number, localRevision:string, keepLocal:boolean }, retryUpload=false): Promise<SyncResult> {
    if (busy) throw new CloudError('unavailable')
    guard()
    checkServer()
    if (cooldown()>1980) {
      if (decision || retryUpload || !last) throw new CloudError('rate_limited',cooldown())
      // This call may be a wakeup for a brand new local change. Do not
      // report the last completed sync as current or fall back to idle.
      return { ...last, uploaded:0, downloaded:0, more:true, retryAfterMs:cooldown() }
    }
    busy = true
    try {
      guard()
      if (!await flush()) throw new Error('storage')
      const state: State = await journal.read() ?? {
        cursor:'0', sequence:0, base:new Map(), pending:new Map(), conflicts:new Map()
      }
      guard()
      let uploaded=0, downloaded=0
      const save = async () => {
        guard()
        await journal.write(state)
        guard()
        // Count only durable work. If a later page fails, report these
        // changes exactly once on the next completed result.
        posted+=uploaded
        received+=downloaded
        uploaded=downloaded=0
      }
      const retire = (key:string) => {
        const job=state.pending.get(key)
        if (job) {
          state.unattempted?.delete(job.key)
          state.largeNoteJobs?.delete(job.key)
          state.largeCanvasJobs?.delete(job.key)
        }
        if (state.quota?.key===key) { delete state.quota; delete state.quotaFull }
        state.pending.delete(key)
      }
      const blocked = new Map<string,{kind:Kind,reason:Obstacle}>()
      // If a former record lost its ID, an absent key isn't evidence of a
      // deletion. Also hold already queued jobs for that absent key. Persist
      // uncertainty over restart until the original ID returns or a person
      // resolves the discrepancy after repairing the damaged row.
      const held = new Set<string>()
      const queue = () => {
        const local = snapshot(store,large,boards)
        blocked.clear()
        held.clear()
        for (const key of new Set([...state.base.keys(),...state.pending.keys(),...state.conflicts.keys()])) {
          if (uncertain(local,key)) {
            held.add(key)
            if (state.base.get(key)?.value || state.pending.has(key)) (state.unassigned ??= new Set()).add(key)
          }
        }
        for (const key of state.unassigned ?? []) {
          if (held.has(key)) continue
          state.unassigned?.delete(key)
          // A reassigned ID, or a resurrected row with an older queued
          // deletion, requires an explicit choice, even after a restart.
          if ((!local.has(key) || state.pending.get(key)?.op==='delete') && !state.conflicts.has(key)) {
            state.conflicts.set(key,state.base.get(key) ?? {version:0,value:null})
          }
        }
        for (const [key,entry] of local) {
          if (entry.blocked) blocked.set(key,{kind:entry.kind,reason:entry.blocked})
        }
        for (const [key,job] of state.pending) {
          if (held.has(key)) continue
          if (state.unattempted?.has(job.key) && !blocked.has(key) &&
              !equal(local.get(key)?.value ?? null,job.value ?? null)) {
            retire(key)
            continue
          }
          // Older clients persisted locally rejected mutations before the
          // transport could validate them. Retire only provably unsent jobs
          // or explicit server rejections, never an ambiguous acknowledgement.
          if (state.rejectedSize?.get(key) === job.key) {
            const here = local.get(key)
            // An edit may now fail a different check. Keep its current
            // diagnosis while the earlier, rejected mutation remains held.
            if (here?.blocked) continue
            if (equal(here?.value,job.value)) {
              blocked.set(key,{kind:job.kind,reason:'size'})
              continue
            }
            state.rejectedSize.delete(key)
          } else if (!journalIssue(job.kind,job.id,job.op === 'put' ? job.value : null,
              state.largeNoteJobs?.has(job.key)===true || state.largeCanvasJobs?.has(job.key)===true,
              state.largeCanvasJobs?.has(job.key)===true)) continue
          retire(key)
        }
        for (const key of new Set([...local.keys(), ...state.base.keys()])) {
          if (held.has(key) || blocked.has(key) || state.pending.has(key) || state.conflicts.has(key) || state.waitingForSource?.has(key)) continue
          const base = state.base.get(key)
          const value = local.get(key)?.value ?? null
          if (equal(base?.value ?? null,value)) continue
          if (state.highWater!==undefined && generatedOccurrence(key,value,local,state)) continue
          const sep = key.indexOf(':')
          const idempotencyKey=crypto.randomUUID()
          state.unattempted ??= new Set()
          state.unattempted.add(idempotencyKey)
          if (large && value && key.startsWith('note:') && journalIssue('note',key.slice(sep+1),value)==='size') {
            state.largeNoteJobs ??= new Set()
            state.largeNoteJobs.add(idempotencyKey)
          }
          if (boards && value && key.startsWith('canvas:') && journalIssue('canvas',key.slice(sep+1),value)==='size') {
            state.largeCanvasJobs ??= new Set()
            state.largeCanvasJobs.add(idempotencyKey)
          }
          state.pending.set(key, {kind:key.slice(0,sep) as Kind, id:key.slice(sep+1),
            key:idempotencyKey, baseVersion:base?.version ?? 0,
            ...(value ? {op:'put' as const,value} : {op:'delete' as const})})
        }
        return local
      }
      if (decision) {
        const {key,version,keepLocal} = decision
        // Never apply a cached resolution after loss of authorization, a restore
        // or a newer server page. Reload the decision from current data first.
        const probe = await pull()
        guard()
        if (probe.highWater !== state.sequence || probe.changes.length) throw new Error('stale')
        const remote = state.conflicts.get(key)
        if (!remote || remote.version!==version) throw new Error('stale')
        // Do not discard an edit made while the user was reading the choice.
        const fresh = snapshot(store,large,boards)
        const entry = fresh.get(key)
        const shown=choices.get(key)
        if (uncertain(fresh,key) || entry?.blocked || !shown || shown.localRevision!==decision.localRevision ||
            !equal(shown.value,entry?.value ?? null)) {
          throw new Error('stale')
        }
        if (!keepLocal) {
          const sep = key.indexOf(':')
          if (key.slice(0,sep)==='reminderOccurrence' && remote.value) {
            const waiting=state.waitingForSource ??= new Map()
            waiting.set(key,remote)
          } else {
            state.waitingForSource?.delete(key)
            change(store,key.slice(0,sep) as Kind,key.slice(sep+1),remote.value)
            downloaded++
          }
          if (!await flush()) throw new Error('storage')
        }
        state.base.set(key,remote)
        state.conflicts.delete(key)
        retire(key)
        state.rejectedSize?.delete(key)
      }
      queue()
      await save()
      // Verify the journal generation before writing after restore or re-pairing.
      async function pull() {
        try {
          const page=await client.pull(state.cursor,50)
          if (large!== (page.noteBytes===largeNoteBytes) || boards!== (page.canvasBytes===largeCanvasBytes)) {
            large=page.noteBytes===largeNoteBytes
            boards=page.canvasBytes===largeCanvasBytes
            // A previously rejected record may be retried under the larger
            // negotiated limit. Keep the original operation and exact key.
            if (large) for (const key of state.rejectedSize?.keys() ?? []) {
              if (key.startsWith('note:') || (boards && key.startsWith('canvas:'))) state.rejectedSize?.delete(key)
            }
          }
          return page
        }
        catch (e) {
          if (e instanceof CloudError && e.code === 'conflict') throw new CloudError('expired')
          throw e
        }
      }
      // Only a confirmed byte refusal can leave room for other changes. Keep
      // the original job, never replay it automatically, and keep the normal
      // pause for legacy 429s and an exhausted change count.
      const bytesOnly=()=>state.quota?.detail.reason==='workspace_bytes' || state.quota?.detail.reason==='account_bytes'
      const mayWrite = !state.quotaFull || retryUpload || bytesOnly()
      const deferred=new Set<string>()
      const linked=new Set<string>()
      function references(job:Mutation) {
        const ids=new Set<string>()
        function collect(value:unknown, field='') {
          if (typeof value==='string') {
            if (/(?:ids?|backlinks|dependencies|dependsOn)$/i.test(field)) ids.add(value)
          } else if (Array.isArray(value)) {
            for (const child of value) collect(child,field)
          } else if (value && typeof value==='object') {
            for (const [k,v] of Object.entries(value)) collect(v,k)
          }
        }
        // Include old references, e.g. a deferred unlink before deleting its target.
        collect(state.base.get(job.kind+':'+job.id)?.value)
        if (job.op==='put') collect(job.value)
        return ids
      }
      function hold(job:Mutation) {
        deferred.add(job.id)
        for(const ref of references(job)) linked.add(ref)
      }
      function fits(job:Mutation) {
        if (!state.quotaFull || (retryUpload && !deferred.size)) return true
        const refusal=state.quota
        if (!refusal || !bytesOnly()) return false
        if (refusal.job===job.key || deferred.has(job.id) || linked.has(job.id)) return false
        if (job.op==='put' && new TextEncoder().encode(JSON.stringify(job.value)).length>=refusal.detail.added) return false
        for(const ref of references(job)) if(deferred.has(ref)) return false
        return true
      }
      const pendingExtended = [...state.pending.values()].some(job =>
        ((job.kind==='note' && !large) || (job.kind==='canvas' && !boards)) && job.op==='put' && journalIssue(job.kind,job.id,job.value)==='size')
      if (mayWrite && state.pending.size && (state.cursor !== '0' || pendingExtended)) {
        const previousLimit=large, previousBoards=boards
        const probe = await pull()
        guard()
        assertValid(probe.highWater >= state.sequence && (probe.changes[0]?.seq ?? state.sequence+1) === state.sequence+1)
        if (previousLimit!==large || previousBoards!==boards) queue()
      }
      // Mark only this slice as potentially sent before making any POST. A
      // crash must never allow changing an ambiguous idempotency key.
      const slice=new Map<string,Mutation>()
      const reserved=new Set<string>()
      if (!retryUpload && state.quota) {
        const prior=state.pending.get(state.quota.key)
        if (prior) hold(prior)
      }
      if (mayWrite) for (const [key,job] of state.pending) {
        if (!fits(job)) { hold(job); continue }
        if (held.has(key) || state.conflicts.has(key) || blocked.has(key) ||
            journalIssue(job.kind,job.id,job.op==='put'?job.value:null,large,boards)) continue
        slice.set(key,job)
        if (state.unattempted?.delete(job.key)) reserved.add(job.key)
        if (slice.size===12) break
      }
      if (reserved.size) await save()
      try {
        for (const [key,job] of slice) {
          guard()
          // A prior POST in this very slice may just have exhausted a byte budget.
          if (!fits(job)) { hold(job); continue }
          if (reserved.has(job.key)) {
            // The generation check or an earlier POST may have overlapped
            // an edit. Do not publish a retired draft or a restored deletion.
            const fresh=snapshot(store,large,boards,job)
            const item=fresh.get(key)
            if (uncertain(fresh,key) || item?.blocked || !equal(item?.value ?? null,job.value ?? null)) continue
            reserved.delete(job.key)
          }
          try {
            const ack = await client.push(job,large,boards)
            guard()
            state.acknowledgedThrough=Math.max(state.acknowledgedThrough??0,ack.seq)
            state.base.set(key,{ version:ack.version,value:job.op === 'put' ? job.value : null })
            retire(key)
            state.lastUpload=now()
            if (!state.quota) delete state.quotaFull
            uploaded++
          } catch (e) {
            if (e instanceof CloudError && e.code==='full') {
              // This is a refusal to write, not a refusal to read. Preserve
              // the exact pending mutation and continue with every GET page.
              state.quotaFull=true
              if (!e.quota) { delete state.quota; break }
              state.quota={key,job:job.key,detail:e.quota}
              if (!bytesOnly()) break
              // A structured rejection confirms that this exact mutation was
              // not committed. An edit may supersede it on the next queue pass.
              reserved.add(job.key)
              hold(job)
              continue
            }
            if (e instanceof CloudError && e.code === 'entry_too_large' && job.op === 'put') {
              (state.rejectedSize ??= new Map()).set(key,job.key)
              blocked.set(key,{kind:job.kind,reason:'size'})
            } else if (!(e instanceof CloudError && e.code === 'conflict')) throw e
            // Keep a conflicting job until the corresponding remote version arrives.
          }
        }
      } finally {
        for (const id of reserved) state.unattempted?.add(id)
        if (slice.size) await save()
      }
      let more = true
      for (let pages=0; more && pages<4; pages++) {
        guard()
        const page = await pull()
        guard()
        assertValid(page.highWater >= state.sequence && (state.highWater === undefined || state.highWater === page.highWater))
        if (page.hasMore) state.highWater = page.highWater
        else delete state.highWater
        const updates = new Map<string, Change>()
        for (const row of page.changes) {
          assertValid(row.seq === ++state.sequence)
          decode(row)
          updates.set(row.kind+':'+row.id,row)
        }
        assertValid(page.hasMore || page.highWater === state.sequence)
        const local = snapshot(store,large,boards)
        for (const [key,row] of updates) {
          const base = state.base.get(key)
          if (row.version <= (base?.version ?? 0)) continue
          const remote = {version:row.version,value:row.op === 'put' ? row.value : null}
          if (local.get(key)?.blocked || state.rejectedSize?.has(key) ||
              (uncertain(local,key) && (base || state.pending.has(key)))) {
            state.waitingForSource?.delete(key)
            state.conflicts.set(key,remote)
            continue
          }
          const here = local.get(key)?.value ?? null
          // Waiting for the parent is not a local deletion. Retain the newest
          // cloud revision even when it arrives on a different journal page.
          const waitingOnly = here === null && state.waitingForSource?.has(key)
          // Different installations seed the same collection with local labels and
          // timestamps. Only a still-untouched initial object may yield to a real row.
          // Persistence normalizes the generated collection by copying the object.
          // Compare its complete canonical payload, including creation time and item lists.
          const initial = key === 'collection:default' && !base && row.op === 'put' && store.initialDefault?.()
          let seed = false
          if (initial) {
            const { id, ...fields } = initial
            seed = id === row.id && equal(here, canonical('collection', id, fields)) &&
              equal(here, state.pending.get(key)?.value)
          }
          const generated = row.kind==='reminderOccurrence' && row.op==='put' &&
            generatedOccurrence(key,here,local,state) && here &&
            ['repeat','datetime','done','snoozeUntil'].every(k=>here[k]===row.value[k])
          if (state.conflicts.has(key) || (!seed && !waitingOnly && !generated && !equal(here,remote.value) &&
              (state.pending.has(key) || !equal(here,base?.value ?? null)))) {
            state.waitingForSource?.delete(key)
            state.conflicts.set(key,remote)
            continue
          }
          if (row.kind === 'reminderOccurrence' && remote.value) {
            // An occurrence can cross a page boundary before its source reminder.
            // Retain the exact version, never infer a deletion from an absent source.
            const waiting = state.waitingForSource ??= new Map()
            waiting.set(key,remote)
          } else {
            state.waitingForSource?.delete(key)
            if (!equal(here,remote.value)) {
              change(store,row.kind as Kind,row.id,remote.value)
              downloaded++
            }
          }
          state.base.set(key,remote)
          retire(key)
        }
        for (const [key,revision] of state.waitingForSource ?? []) {
          if (uncertain(local,key) || local.get(key)?.blocked || blocked.has(key)) continue
          const value=revision.value
          const id=key.slice(key.indexOf(':')+1)
          const source=store.getState().reminders.find(r=>r?.id===id)
          if (source && value && ['repeat','datetime','done','snoozeUntil'].every(k=>source[k]===value[k])) {
            change(store,'reminderOccurrence',id,value)
            downloaded++
            state.waitingForSource?.delete(key)
          }
        }
        if (!await flush()) throw new Error('storage')
        state.cursor = page.cursor
        if ((state.acknowledgedThrough??0)<=state.sequence) delete state.acknowledgedThrough
        // A pinned read can end behind a write acknowledged in this slice.
        // Leave the pinned cursor intact and fetch a new window before ready.
        more = page.hasMore || state.acknowledgedThrough!==undefined
        await save()
      }
      const latest = queue()
      if (!state.pending.size) { delete state.quotaFull; delete state.quota }
      await save()
      const conflicts = [...state.conflicts].filter(([key]) => !held.has(key) && !blocked.has(key))
      choices = new Map(conflicts.map(([key]) => {
        const value=latest.get(key)?.value ?? null
        const previous=choices.get(key)
        return [key,previous && equal(value,previous.value) ? previous : {value,localRevision:crypto.randomUUID()}]
      }))
      const pending=[...state.pending.keys()].filter(k=>!held.has(k) && !blocked.has(k) && !state.conflicts.has(k)).length
      // Count active remote identities, not journal operations. A conflict
      // supersedes the last shared revision, including a remote deletion.
      const remoteByKind:Partial<Record<Kind,number>> = {}
      let remoteCount=0
      const countRemote = (key:string, revision:Revision) => {
        if (revision.value===null) return
        const kind=key.slice(0,key.indexOf(':')) as Kind
        assertValid(kinds.includes(kind))
        remoteByKind[kind]=(remoteByKind[kind] ?? 0)+1
        remoteCount++
      }
      for (const [key,revision] of state.base) {
        if (!state.conflicts.has(key)) countRemote(key,revision)
      }
      for (const [key,revision] of state.conflicts) countRemote(key,revision)
      locations=new Map()
      function locate(key:string) {
        const position=latest.positions.get(key), entry=latest.get(key)
        if (position && entry && entry.blocked!=='id') locations.set(entry.kind+':'+position,entry.id)
        return position
      }
      const detail=[...blocked.entries()].map(([key,row])=>{
        const {imagePosition,measure}=latest.get(key) ?? {}
        // A server-side size refusal carries no measured limit. Count only the
        // rejected journal value, excluding the request envelope and local ID.
        const refused=row.reason==='size' && !measure ? state.pending.get(key) : undefined
        const refusedBytes=refused?.op==='put' && state.rejectedSize?.get(key)===refused.key
          ? new TextEncoder().encode(JSON.stringify(refused.value)).length : undefined
        return {...row,position:locate(key),...(imagePosition ? {imagePosition} : {}),
          ...(refusedBytes ? {refusedBytes} : {}),
          ...(row.reason==='size' && measure ? {measure} : {})}
      })
      const refusal=state.quota
      const refusedJob=refusal && state.pending.get(refusal.key)
      const quota=refusal && refusedJob && refusedJob.key===refusal.job
        ? {...refusal.detail,kind:refusedJob.kind,position:locate(refusal.key)} : undefined
      last = { pending, waiting:state.waitingForSource?.size ?? 0, more, retryAfterMs:cooldown()>1980 ? cooldown() : 0,
        uploaded:posted, downloaded:received, lastUpload:state.lastUpload, quotaFull:state.quotaFull===true, ...(quota ? {quota} : {}), remoteCount, remoteByKind:Object.freeze(remoteByKind),
        sequence:state.sequence, highWater:Math.max(state.highWater??state.sequence,state.acknowledgedThrough??0),
        blocked:[...detail,...latest.missing], conflicts:conflicts.map(([key,v]) =>
          ({key,version:v.version,localRevision:choices.get(key)!.localRevision,title:v.value?.title ?? v.value?.name ?? (v.value ? key : 'Gelöschter Eintrag')})) }
      posted=received=0
      return last
    } catch (error) {
      if (error instanceof CloudError && error.code==='rate_limited') serverWait=now()+(error.retryAfterMs ?? 60000)
      throw error
    } finally { busy = false }
  }
  return Object.assign(sync,{recover,localLabel,retryUpload:()=>sync(undefined,true)})
}
