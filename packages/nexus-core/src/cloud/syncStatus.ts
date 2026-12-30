// The linked workspace owns this process-local snapshot. Never retain a
// credential, conflict title, entity ID or any other workspace data here.
type Phase = 'idle'|'working'|'ready'|'pending'|'offline'|'paused'|'conflict'|'waiting'|'retrying'
type Counts = { pending:number, waiting:number, more:boolean }
export type SyncStatus = Readonly<Counts & { state:Phase, conflicts:number, lastSync?:number, blocked?:number, oversized?:number }>
const idle:SyncStatus = Object.freeze({ state:'idle', pending:0, waiting:0, more:false, conflicts:0 })
let current = idle
let owner:symbol|undefined
const listeners = new Set<()=>void>()
export const getSyncStatus = () => current
export function onSyncStatus(listener:()=>void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function update(next:SyncStatus) {
  current=Object.freeze(next)
  for (const listener of listeners) listener()
}

// A previous runtime must never inherit the next workspace's ready state.
export const scopedSyncStatus = (token:symbol) => token===owner ? current : idle
export function beginSyncStatus(token=Symbol()) {
  owner=token
  update({ ...idle, state:'working' })
  return {
    phase(state:'working'|'offline'|'paused'|'retrying'|'pending') {
      if (token!==owner || current.state===state) return
      update({ ...current, state })
    },
    complete({pending,waiting,more,conflicts,blocked=[]}:Counts & {conflicts:readonly unknown[],blocked?:readonly {reason:string}[]}) {
      if (token!==owner) return
      const state=conflicts.length ? 'conflict' : blocked.length ? 'paused' : waiting ? 'waiting' : pending||more ? 'pending' : 'ready'
      update({ state, pending, waiting, more, conflicts:conflicts.length,
        ...(blocked.length?{blocked:blocked.length,oversized:blocked.filter(row=>row.reason==='size').length}:{}),
        lastSync:state==='ready' ? Date.now() : current.lastSync })
    },
    end() {
      if (token!==owner) return
      owner=undefined
      update(idle)
    },
  }
}
