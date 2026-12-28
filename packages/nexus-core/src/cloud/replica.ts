import { createDeviceClient, CloudError, type Change, type Mutation, type Transport } from '../../../../tools/cloud-foundation/client.mts'

type Kind = 'note' | 'reminder' | 'task' | 'event'
const tables = { note:'notes', reminder:'reminders', task:'tasks', event:'events' } as const
type RecordValue = Record<string, any>
type Revision = { version: number, value: RecordValue | null }
type Entry = { kind: Kind, id: string, value: RecordValue | null }
type State = {
  cursor: string
  sequence: number
  base: Map<string, Revision>
  pending: Map<string, Mutation>
  conflicts: Map<string, Revision>
}
export type Store = {
  getState(): { notes: any[], reminders: any[], tasks: any[], events: any[], openNoteIds: string[], activeNoteId: string | null }
  setState(update: any): void
  subscribe(fn: () => void): () => void
}
export type Journal = {
  read(): Promise<State | undefined>
  write(value: State): Promise<void>
}
const tags = (x: unknown) => Array.isArray(x) && x.every(v => typeof v === 'string')
const stamp = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x))
const assertValid: (ok: unknown) => asserts ok = ok => { if (!ok) throw new CloudError('protocol') }
function timezone(zone: unknown) {
  if (typeof zone !== 'string' || !zone) return false
  try { new Intl.DateTimeFormat('en',{timeZone: zone}); return true } catch { return false }
}
function canonical(kind: Kind, value: RecordValue) {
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
  for (const kind of ['note','reminder','task','event'] as const) {
    for (const { id, dirty, ...fields } of store.getState()[tables[kind]]) {
      const key = kind + ':' + id
      assertValid(typeof id === 'string' && !items.has(key))
      items.set(key, { kind, id, value: structuredClone(canonical(kind, fields)) })
    }
  }
  return items
}
const equal = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function change(store: Store, kind: Kind, id: string, value: RecordValue | null) {
  const s = store.getState()
  const field = tables[kind]
  const rows = [...s[field]]
  const i = rows.findIndex(row => row.id === id)
  if (value) {
    const row = { ...value, id, ...(kind === 'note' ? {dirty:false} : {}) }
    if (i < 0) rows.unshift(row)
    else rows[i] = row
  } else if (i >= 0) rows.splice(i,1)
  const open = s.openNoteIds.filter(v => v !== id)
  store.setState({ [field]: rows, ...(!value && kind === 'note'
    ? { openNoteIds: open, activeNoteId: s.activeNoteId === id ? open[0] ?? null : s.activeNoteId } : {}) })
}

// A queued write is immutable until acknowledged, including after process loss.
// The durable app store is flushed before the cursor. Replaying a page is idempotent.
export function createReplica(store: Store, journal: Journal, request: Transport,
    flush: () => Promise<boolean>, current: () => boolean) {
  const client = createDeviceClient(request)
  const guard = () => { if (!current()) throw new CloudError('unauthorized') }
  let busy = false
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
          if (state.pending.has(key) || state.conflicts.has(key)) continue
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
        const remote = state.conflicts.get(key)
        assertValid(remote && remote.version === version)
        if (!keepLocal) {
          const sep = key.indexOf(':')
          change(store,key.slice(0,sep) as Kind,key.slice(sep+1),remote.value)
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
      if (state.pending.size && state.cursor !== '0') await pull()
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
        if (page.highWater < state.sequence || (page.hasMore && !page.changes.length)) throw new CloudError('protocol')
        const updates = new Map<string, Change>()
        for (const row of page.changes) {
          assertValid(row.seq === ++state.sequence)
          if (row.kind !== 'note' && row.kind !== 'reminder' && row.kind !== 'task' && row.kind !== 'event') throw new CloudError('protocol')
          if (row.op === 'put') row.value = canonical(row.kind,row.value)
          updates.set(row.kind+':'+row.id,row)
        }
        const local = snapshot(store)
        for (const [key,row] of updates) {
          const base = state.base.get(key)
          if (row.version <= (base?.version ?? 0)) continue
          const remote = {version:row.version,value:row.op === 'put' ? row.value : null}
          const here = local.get(key)?.value ?? null
          if (state.conflicts.has(key) || (!equal(here,remote.value) &&
              (state.pending.has(key) || !equal(here,base?.value ?? null)))) {
            state.conflicts.set(key,remote)
            continue
          }
          if (!equal(here,remote.value)) change(store,row.kind as Kind,row.id,remote.value)
          state.base.set(key,remote)
          state.pending.delete(key)
        }
        if (!await flush()) throw new Error('storage')
        state.cursor = page.cursor
        more = page.hasMore
        await save()
      }
      queue()
      await save()
      return { pending:state.pending.size, more, conflicts:[...state.conflicts].map(([key,v]) =>
        ({key,version:v.version,title:v.value?.title ?? 'Gelöschter Eintrag'})) }
    } finally { busy = false }
  }
  return sync
}
