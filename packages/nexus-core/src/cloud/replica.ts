import { createDeviceClient, CloudError, type Change, type Mutation, type Transport } from '../../../../tools/cloud-foundation/client.mts'

import { kinds, tables, otherRecord } from './catalog.ts'
import type { Kind } from '../../../../tools/cloud-foundation/client.mts'
type RecordValue = Record<string, any>
type Revision = { version: number, value: RecordValue | null }
type Entry = { kind: Kind, id: string, value: RecordValue | null }
type State = {
  cursor: string
  sequence: number
  highWater?: number
  waitingForSource?: Map<string, Revision>
  base: Map<string, Revision>
  pending: Map<string, Mutation>
  conflicts: Map<string, Revision>
}
export type Store = {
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
      'linkedNoteId','folderId','notes']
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
    assertValid(typeof value.msg === 'string' && stamp(value.datetime) && typeof value.done === 'boolean')
    assertValid(['none','daily','weekly','monthly'].includes(value.repeat))
    assertValid(value.snoozeUntil === undefined || stamp(value.snoozeUntil))
    for (const k of ['notes','linkedNoteId','linkedTaskId']) assertValid(value[k] === undefined || typeof value[k] === 'string')
  }
  assertValid(value.folderId == null || typeof value.folderId === 'string')
  return Object.fromEntries(keys.filter(k => value[k] !== undefined).map(k => [k, value[k]]))
}
function snapshot(store: Store) {
  const items = new Map<string, Entry>()
  const current = store.getState()
  for (const kind of kinds) {
    for (const { id, dirty, ...fields } of current[tables[kind]] ?? []) {
      const key = kind + ':' + id
      assertValid(typeof id === 'string' && !items.has(key))
      items.set(key, { kind, id, value: structuredClone(canonical(kind, id, fields)) })
    }
  }
  return items
}
const equal = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function change(store: Store, kind: Kind, id: string, value: RecordValue | null) {
  const s = store.getState()
  const field = tables[kind]
  const previous = s[field]
  assertValid(previous)
  const rows = [...previous]
  const i = rows.findIndex(row => row.id === id)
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
    flush: () => Promise<boolean>, current: () => boolean) {
  const client = createDeviceClient(request)
  const guard = () => { if (!current()) throw new CloudError('unauthorized') }
  let busy = false
  let choices = new Map<string, RecordValue|null>()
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
        const page = await client.pull(next.cursor,50)
        guard()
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
      const local = snapshot(store)
      for (const key of new Set([...local.keys(),...next.base.keys()])) {
        const remote = next.base.get(key) ?? {version:0,value:null}
        if (!equal(local.get(key)?.value ?? null,remote.value)) next.conflicts.set(key,remote)
      }
      await journal.replace(previous,next)
      guard()
    } finally { busy=false }
  }
  async function sync(decision?: { key:string, version:number, keepLocal:boolean }) {
    if (busy) throw new CloudError('unavailable')
    busy = true
    try {
      guard()
      if (!await flush()) throw new Error('storage')
      const state: State = await journal.read() ?? {
        cursor:'0', sequence:0, base:new Map(), pending:new Map(), conflicts:new Map()
      }
      guard()
      const save = async () => { guard(); await journal.write(state); guard() }
      const queue = () => {
        const local = snapshot(store)
        for (const key of new Set([...local.keys(), ...state.base.keys()])) {
          if (state.pending.has(key) || state.conflicts.has(key) || state.waitingForSource?.has(key)) continue
          const base = state.base.get(key)
          const value = local.get(key)?.value ?? null
          if (equal(base?.value ?? null,value)) continue
          const sep = key.indexOf(':')
          state.pending.set(key, {kind:key.slice(0,sep) as Kind, id:key.slice(sep+1),
            key:crypto.randomUUID(), baseVersion:base?.version ?? 0,
            ...(value ? {op:'put' as const,value} : {op:'delete' as const})})
        }
      }
      if (decision) {
        const {key,version,keepLocal} = decision
        // Never apply a cached resolution after loss of authorization, a restore
        // or a newer server page. Reload the decision from current data first.
        const probe = await pull()
        guard()
        if (probe.highWater !== state.sequence || probe.changes.length) throw new Error('stale')
        const remote = state.conflicts.get(key)
        assertValid(remote && remote.version === version)
        // Do not discard an edit made while the user was reading the choice.
        if (!choices.has(key) || !equal(choices.get(key),snapshot(store).get(key)?.value ?? null)) {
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
          }
          if (!await flush()) throw new Error('storage')
        }
        state.base.set(key,remote)
        state.conflicts.delete(key)
        state.pending.delete(key)
      }
      queue()
      await save()
      // Verify the journal generation before writing after restore or re-pairing.
      async function pull() {
        try { return await client.pull(state.cursor,50) }
        catch (e) {
          if (e instanceof CloudError && e.code === 'conflict') throw new CloudError('expired')
          throw e
        }
      }
      if (state.pending.size && state.cursor !== '0') {
        const probe = await pull()
        guard()
        assertValid(probe.highWater >= state.sequence && (probe.changes[0]?.seq ?? state.sequence+1) === state.sequence+1)
      }
      for (const [key,job] of state.pending) {
        guard()
        if (state.conflicts.has(key)) continue
        try {
          const ack = await client.push(job)
          guard()
          state.base.set(key,{ version:ack.version,value:job.op === 'put' ? job.value : null })
          state.pending.delete(key)
          await save()
        } catch (e) {
          if (!(e instanceof CloudError && e.code === 'conflict')) throw e
          // Keep the exact rejected job until the corresponding remote version arrives.
        }
      }
      let more = true
      for (let pages=0; more && pages<20; pages++) {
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
        const local = snapshot(store)
        for (const [key,row] of updates) {
          const base = state.base.get(key)
          if (row.version <= (base?.version ?? 0)) continue
          const remote = {version:row.version,value:row.op === 'put' ? row.value : null}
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
          if (state.conflicts.has(key) || (!seed && !waitingOnly && !equal(here,remote.value) &&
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
            if (!equal(here,remote.value)) change(store,row.kind as Kind,row.id,remote.value)
          }
          state.base.set(key,remote)
          state.pending.delete(key)
        }
        for (const [key,revision] of state.waitingForSource ?? []) {
          const value=revision.value
          const id=key.slice(key.indexOf(':')+1)
          const source=store.getState().reminders.find(r=>r.id===id)
          if (source && value && ['repeat','datetime','done','snoozeUntil'].every(k=>source[k]===value[k])) {
            change(store,'reminderOccurrence',id,value)
            state.waitingForSource?.delete(key)
          }
        }
        if (!await flush()) throw new Error('storage')
        state.cursor = page.cursor
        more = page.hasMore
        await save()
      }
      queue()
      await save()
      const latest = snapshot(store)
      choices = new Map([...state.conflicts.keys()].map(k => [k,latest.get(k)?.value ?? null]))
      return { pending:state.pending.size, waiting:state.waitingForSource?.size ?? 0, more, conflicts:[...state.conflicts].map(([key,v]) =>
        ({key,version:v.version,title:v.value?.title ?? v.value?.name ?? (v.value ? key : 'Gelöschter Eintrag')})) }
    } finally { busy = false }
  }
  return Object.assign(sync,{recover})
}
