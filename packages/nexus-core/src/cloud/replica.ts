import { createDeviceClient, CloudError, type Change, type Mutation, type Transport } from '../../../../tools/cloud-foundation/client.mts'

type Kind = 'note' | 'reminder'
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
  getState(): { notes: any[], reminders: any[], openNoteIds: string[], activeNoteId: string | null }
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
function canonical(kind: Kind, value: RecordValue) {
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
  for (const kind of ['note','reminder'] as const) {
    for (const { id, dirty, ...fields } of store.getState()[kind === 'note' ? 'notes' : 'reminders']) {
      const key = kind + ':' + id
      assertValid(typeof id === 'string' && !items.has(key))
      items.set(key, { kind, id, value: canonical(kind, fields) })
    }
  }
  return items
}
const equal = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function change(store: Store, kind: Kind, id: string, value: RecordValue | null) {
  const s = store.getState()
  const field = kind === 'note' ? 'notes' : 'reminders'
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
          if (row.kind !== 'note' && row.kind !== 'reminder') throw new CloudError('protocol')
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
