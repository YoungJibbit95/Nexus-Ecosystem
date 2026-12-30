import type { Store } from './replica'
import type { createBrowserPlanningStore } from '../planning/browserPlanningStore'
import { prepareReminderHandoff } from '../workspace/reminderHandoff'
import { exportReminderPortable, validateReminder, type ReminderSource, type ReminderDeliveryLedger, type ReminderPortableOccurrence } from '../reminders/reminderDomain'
import { persistenceRegistry } from '../storage/browserPersistence'

type Planning = ReturnType<typeof createBrowserPlanningStore>
type Slice = Pick<Store,'subscribe'|'setState'> & {getState(): any, getInitialState?(): any}
type Occurrence = ReminderPortableOccurrence & {id:string}
export type LocalStores = {
  canvas: Slice
  collections: Slice
  reminders: {
    captureLocalLedger(): Promise<ReminderDeliveryLedger>
    replaceLocalLedger(value:ReminderDeliveryLedger): Promise<void>
  }
}

// Never turn an unhydrated store into a page of deletions.
export async function readyForSync(stores:{persist:{
  hasHydrated():boolean
  onFinishHydration(fn:()=>void):()=>void
}}[], signal:AbortSignal) {
  await Promise.all(stores.map(({persist}) => new Promise<void>((resolve,reject) => {
    if (signal.aborted) return reject(new Error('cancelled'))
    if (persist.hasHydrated()) return resolve()
    const cancel = () => { off(); reject(new Error('cancelled')) }
    const finish = () => { off(); signal.removeEventListener('abort',cancel); resolve() }
    const off = persist.onFinishHydration(finish)
    signal.addEventListener('abort',cancel,{once:true})
    if (persist.hasHydrated()) finish()
  })))
}

// A malformed reminder cannot be reconciled with the local dispatch ledger.
// Never substitute an empty ledger or infer removal of a delivery record.
function damagedSources(sources: ReminderSource[]) {
  const ids=new Set<string>()
  for (const source of sources) {
    try { validateReminder(source) } catch { return true }
    if (ids.has(source.id)) return true
    ids.add(source.id)
  }
  return false
}

export function workspaceStore(app:Slice, planning:Planning, local:LocalStores, check:()=>void) {
  const {canvas,collections,reminders} = local
  let occurrences:Occurrence[]=[]
  let received=false
  const store: Store = {
    holdOccurrences: () => damagedSources(app.getState().reminders),
    initialDefault() {
      return collections.getInitialState?.().workspaces?.find((w:{id:string}) => w.id === 'default')
    },
    getState() {
      const doc = planning.getSnapshot()
      const {canvases,activeCanvasId}=canvas.getState()
      const {workspaces,activeWorkspaceId}=collections.getState()
      return {...app.getState(),canvases,activeCanvasId,workspaces,activeWorkspaceId,occurrences,
        events:doc.events,blocks:doc.blocks,
        availabilityRows:doc.availability ? [{...doc.availability,id:'availability'}] : []}
    },
    subscribe(fn) {
      const subscriptions=[app.subscribe(fn),planning.subscribe(fn),canvas.subscribe(fn),collections.subscribe(fn)]
      return () => subscriptions.forEach(off => off())
    },
    setState(change) {
      check()
      if (change.events || change.blocks || change.availabilityRows) {
        const doc=planning.getSnapshot()
        const item=change.availabilityRows?.[0]
        const availability=item ? {...item} : null
        if (availability) delete availability.id
        planning.restorePlanning({...doc,revision:doc.revision+1,
          ...(change.events ? {events:change.events} : {}),
          ...(change.blocks ? {blocks:change.blocks} : {}),
          ...(change.availabilityRows ? {availability} : {})})
      } else if (change.canvases) {
        const history=canvas.getState().canvasHistory
        const fresh=new Map(change.canvases.map((row:{id:string}) => [row.id,row]))
        const keep=history ? Object.fromEntries(canvas.getState().canvases
          .filter((row:{id:string}) => fresh.get(row.id)===row && history[row.id])
          .map((row:{id:string}) => [row.id,history[row.id]])) : undefined
        canvas.setState({...change,...(history ? {canvasHistory:keep} : {})})
      } else if (change.workspaces) collections.setState(change)
      else if (change.occurrences) { occurrences=change.occurrences; received=true }
      else app.setState(change)
    }
  }
  async function flush() {
    check()
    await planning.commandOwner.drain()
    check()
    if (!await persistenceRegistry.flush()) return false
    check()
    if (damagedSources(app.getState().reminders)) {
      // If the sources changed during a page, replay it before advancing
      // the cursor. A later tick can defer the occurrence until repair.
      if (received) { received=false; throw new Error('applying') }
      return true
    }
    const ledger=await reminders.captureLocalLedger()
    check()
    const sources=app.getState().reminders
    let effective=ledger
    if (received) {
      const imported=new Set<string>()
      const selected=occurrences.filter(row => {
        const source=sources.find((r:{id:string}) => r.id===row.id)
        if (!source || !['repeat','datetime','done','snoozeUntil'].every(k => source[k] === (row as any)[k])) return false
        imported.add(row.id)
        return true
      }).map(({id:_,...row}) => row)
      const portable=exportReminderPortable(ledger,sources)
      // Keep local notification IDs and local dispatch evidence for unchanged occurrences.
      for (const row of portable.occurrences) {
        const peer=selected.find(item=>item.reminderId===row.reminderId)
        if (peer && Object.keys({...peer,...row}).every(k => (peer as any)[k]===(row as any)[k])) imported.delete(row.reminderId)
      }
      if (imported.size) {
        effective=prepareReminderHandoff(ledger,sources,sources,{...portable,occurrences:selected},imported)
        check()
        await reminders.replaceLocalLedger(effective)
        check()
      }
      received=false
    }
    occurrences=exportReminderPortable(effective,sources).occurrences.map(row=>({...row,id:row.reminderId}))
    return persistenceRegistry.flush()
  }
  return {store,flush}
}
