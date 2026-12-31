// The linked workspace owns this process-local snapshot. Never retain a
// credential, conflict title, entity ID or document content here.
import type { Kind } from '../../../../tools/cloud-foundation/client.mts'
import { kinds } from './catalog.ts'
type Phase = 'idle'|'working'|'ready'|'pending'|'offline'|'paused'|'conflict'|'waiting'|'retrying'
type Counts = { pending:number, waiting:number, more:boolean }
type BlockedRecord = Readonly<{ kind:Kind, reason:'size'|'schema'|'id', position?:number, imagePosition?:number }>
type ConflictAction = Readonly<{title:string,keepLocal:()=>void,takeRemote:()=>void}>
// Ephemeral UI actions belong only to the active runtime, never to the journal.
let action:ConflictAction|undefined
export const getSyncConflict = () => current.state==='conflict' ? action : undefined
type Transfer = {
  nextAttemptAt?:number
  quotaFull?:boolean, uploaded?:number, downloaded?:number, lastUpload?:number
  remoteCount?:number, sequence?:number, highWater?:number
  remoteByKind?:Readonly<Partial<Record<Kind,number>>>
}
export type SyncStatus = Readonly<Counts & Transfer & {
  pauseReason?:'storage'|'stopped'|'update'|'account'|'recovery', state:Phase, conflicts:number, lastSync?:number, blocked?:number, oversized?:number
  blockedRecords?:readonly BlockedRecord[]
}>
const idle:SyncStatus = Object.freeze({ state:'idle', pending:0, waiting:0, more:false, conflicts:0 })
let current = idle
let owner:symbol|undefined
let manual:(()=>boolean)|undefined
export function requestSyncNow(snapshot:SyncStatus) {
  if (snapshot !== current || current.state==='idle' || current.state==='working' ||
      current.state==='offline' || (current.nextAttemptAt ?? 0)>Date.now() ||
      (current.pauseReason && current.pauseReason!=='storage')) return false
  return manual?.() === true
}
const listeners = new Set<()=>void>()
export const getSyncStatus = () => current
export function onSyncStatus(listener:()=>void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// Keep only known counters from a complete journal. Missing data on older
// clients must not be interpreted as an empty workspace.
function breakdown({remoteByKind,remoteCount,sequence,highWater}:Transfer) {
  if (!remoteByKind || sequence===undefined || sequence!==highWater) return
  const result:Partial<Record<Kind,number>>={}
  let total=0
  for (const kind of kinds) {
    const n=remoteByKind[kind]
    if (n===undefined) continue
    if (!Number.isSafeInteger(n) || n<=0) return
    result[kind]=n
    total+=n
  }
  if (total===remoteCount) return Object.freeze(result)
}

function update(next:SyncStatus) {
  current=Object.freeze(next)
  for (const listener of listeners) listener()
}

// A previous runtime must never inherit the next workspace's ready state.
export const scopedSyncStatus = (token:symbol) => token===owner ? current : idle
export function beginSyncStatus(token=Symbol(), request?:()=>boolean) {
  manual=request
  action=undefined
  owner=token
  update({ ...idle, state:'working' })
  return {
    phase(state:'working'|'offline'|'paused'|'retrying'|'pending', nextAttemptAt?:number, pauseReason?:SyncStatus['pauseReason']) {
      if (token!==owner || (current.state===state && current.nextAttemptAt===nextAttemptAt && current.pauseReason===pauseReason)) return
      update({ ...current, state, nextAttemptAt, pauseReason })
    },
    complete(result:Counts & Transfer & {conflicts:readonly unknown[], blocked?:readonly BlockedRecord[]}, choice?:ConflictAction) {
      if (token!==owner) return
      const {pending,waiting,conflicts,blocked=[],quotaFull=false,remoteCount,sequence,highWater,lastUpload}=result
      const more=result.more || (sequence!==undefined && highWater!==undefined && sequence<highWater)
      const state=conflicts.length ? 'conflict' : blocked.length||quotaFull ? 'paused' : waiting ? 'waiting' : pending||more ? 'pending' : 'ready'
      action=conflicts.length && choice ? Object.freeze(choice) : undefined
      const records=blocked.map(({kind,reason,position,imagePosition})=>Object.freeze({
        kind,reason,...(position?{position}:{}),
        ...(kind==='canvas' && reason==='schema' && imagePosition!==undefined && Number.isSafeInteger(imagePosition) && imagePosition>0 ? {imagePosition} : {})
      }))
      update({ state, pending, waiting, more, nextAttemptAt:result.nextAttemptAt, conflicts:conflicts.length, quotaFull, remoteCount, sequence, highWater, lastUpload,
        remoteByKind:more ? undefined : breakdown(result),
        uploaded:(current.uploaded??0)+(result.uploaded??0), downloaded:(current.downloaded??0)+(result.downloaded??0),
        ...(blocked.length?{blocked:blocked.length,blockedRecords:Object.freeze(records),
          oversized:blocked.filter(row=>row.reason==='size').length}:{}),
        lastSync:state==='ready' ? Date.now() : current.lastSync })
    },
    end() {
      if (token!==owner) return
      action=undefined
      owner=undefined
      manual=undefined
      update(idle)
    },
  }
}
