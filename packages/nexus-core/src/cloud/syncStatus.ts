// The linked workspace owns this process-local snapshot. Never retain a
// credential, conflict title, entity ID or document content here.
import { quotaHint, type Kind, type Quota, type EntryLimit } from '../../../../tools/cloud-foundation/client.mts'
import { kinds } from './catalog.ts'
type Phase = 'idle'|'working'|'ready'|'pending'|'offline'|'paused'|'conflict'|'waiting'|'retrying'
type Counts = { pending:number, waiting:number, more:boolean }
type BlockedRecord = Readonly<{ kind:Kind, reason:'size'|'schema'|'id', position?:number, imagePosition?:number, measure?:EntryLimit, refusedBytes?:number }>
type ConflictAction = Readonly<{title:string,keepLocal:()=>void,takeRemote:()=>void}>
// Ephemeral UI actions belong only to the active runtime, never to the journal.
let action:ConflictAction|undefined
export const getSyncConflict = () => current.state==='conflict' ? action : undefined
type Transfer = {
  nextAttemptAt?:number
  quota?: Quota & {kind:Kind,position?:number}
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
type Lookup = (kind:Kind,position:number)=>string|undefined
let lookup:Lookup|undefined
export function localTransferLabel(status:SyncStatus,kind:Kind,position?:number) {
  if (status===current && position && !status.pauseReason &&
      (status.blockedRecords?.some(row=>row.kind===kind && row.position===position) ||
       (status.quota?.kind===kind && status.quota.position===position))) return lookup?.(kind,position)
}
function positive(n?:number):n is number {
  return typeof n==='number' && Number.isSafeInteger(n) && n>0
}
function measuredSize(measure?:EntryLimit) {
  if (!measure) return
  const {unit,used,limit}=measure
  if (!Number.isSafeInteger(used) || used<=limit) return
  if (unit==='bytes' && [32768,1048576,2097152].includes(limit) ||
      unit==='metadata' && limit===32768 ||
      unit==='nodes' && (limit===4096 || limit===32768)) return Object.freeze({unit,used,limit})
}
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
  lookup=undefined
  manual=request
  action=undefined
  owner=token
  update({ ...idle, state:'working' })
  return {
    phase(state:'working'|'offline'|'paused'|'retrying'|'pending', nextAttemptAt?:number, pauseReason?:SyncStatus['pauseReason']) {
      if (token!==owner || (current.state===state && current.nextAttemptAt===nextAttemptAt && current.pauseReason===pauseReason)) return
      update({ ...current, state, nextAttemptAt, pauseReason })
    },
    complete(result:Counts & Transfer & {conflicts:readonly unknown[], blocked?:readonly BlockedRecord[]}, choice?:ConflictAction, labels?:Lookup) {
      if (token!==owner) return
      const {pending,waiting,conflicts,blocked=[],quotaFull=false,remoteCount,sequence,highWater,lastUpload}=result
      const more=result.more || (sequence!==undefined && highWater!==undefined && sequence<highWater)
      const state=conflicts.length ? 'conflict' : blocked.length||quotaFull ? 'paused' : waiting ? 'waiting' : pending||more ? 'pending' : 'ready'
      action=conflicts.length && choice ? Object.freeze(choice) : undefined
      lookup=labels
      const quota=quotaFull && quotaHint(result.quota)
      const basis=result.quota
      const records=blocked.map(({kind,reason,position,imagePosition,measure,refusedBytes})=>Object.freeze({
        ...(reason==='size' && measure ? {measure:measuredSize(measure)} : {}),
        ...(reason==='size' && !measure && positive(refusedBytes) ? {refusedBytes} : {}),
        kind,reason,...(positive(position)?{position}:{}),
        ...(kind==='canvas' && reason==='schema' && positive(imagePosition) ? {imagePosition} : {})
      }))
      update({ state, pending, waiting, more, nextAttemptAt:result.nextAttemptAt, conflicts:conflicts.length, quotaFull, remoteCount, sequence, highWater, lastUpload,
        ...(quota && basis && kinds.includes(basis.kind)
          ? {quota:Object.freeze({...quota,kind:basis.kind,position:positive(basis.position)?basis.position:undefined})} : {}),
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
      lookup=undefined
      manual=undefined
      update(idle)
    },
  }
}
