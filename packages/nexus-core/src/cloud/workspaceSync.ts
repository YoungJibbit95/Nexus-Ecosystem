import { workspaceOperation } from '../storage/workspaceOperation'
import type { createBrowserPlanningStore } from '../planning/browserPlanningStore'
import { createReplica, type Journal, type Store } from './replica'
import { persistenceRegistry } from '../storage/browserPersistence'
import type { Transport } from '../../../../tools/cloud-foundation/client.mts'

// Only an already paired, user-approved workspace can supply this adapter.
// A transport is scoped to one device. Neither credentials nor origins enter the store.
type Channel = {
  account: string, workspace: string, client: 'main'|'mobile', device: string,
  request: Transport
}
type State = Awaited<ReturnType<Journal['read']>>
function journal(db: IDBDatabase, scope: string): Journal {
  function transaction(write: boolean, value?: State) {
    return new Promise<State>((resolve,reject) => {
      const tx = db.transaction('sync',write?'readwrite':'readonly',{durability:'strict'})
      const table = tx.objectStore('sync')
      const req = write ? table.put(value, scope) : table.get(scope)
      tx.oncomplete = () => resolve(write ? undefined : req.result)
      tx.onabort = () => reject(new Error('storage'))
    })
  }
  return { read:() => transaction(false), write:async value => { await transaction(true,value) } }
}

function openJournal() {
  return new Promise<IDBDatabase>((resolve,reject) => {
    const req = indexedDB.open('nx-workspace-sync',1)
    req.onupgradeneeded = () => req.result.createObjectStore('sync')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(new Error('storage'))
  })
}

export function startWorkspaceSync(client:Channel['client'], session:{user:{id:string},expiresAt:number},
    workspace:string, app:Omit<Store,'getState'> & {getState():Omit<ReturnType<Store['getState']>,'events'>},
    channel:Channel, planning:ReturnType<typeof createBrowserPlanningStore>) {
  const store: Store = {
    getState: () => ({ ...app.getState(), events:planning.getSnapshot().events }),
    subscribe: fn => {
      const offApp = app.subscribe(fn)
      const offPlan = planning.subscribe(fn)
      return () => { offApp(); offPlan() }
    },
    setState: update => {
      if (workspaceOperation.isActive() || planning.getError()) throw new Error('storage')
      if (update.events) {
        const document = planning.getSnapshot()
        planning.restorePlanning({...document,revision:document.revision+1,events:update.events})
      } else app.setState(update)
    }
  }
  const account = session.user.id
  if (!account || workspace === 'local' || channel.workspace !== workspace ||
      channel.account !== account || channel.client !== client || !channel.device ||
      !Number.isSafeInteger(session.expiresAt)) return () => {}
  let active = true
  const valid = () => active && channel.account === account && channel.workspace === workspace &&
    Date.now() < session.expiresAt
  const panel = document.createElement('aside')
  panel.setAttribute('aria-label','Nexus Cloud')
  panel.style.cssText = 'position:fixed;bottom:max(16px,env(safe-area-inset-bottom));right:16px;z-index:10000;max-width:min(360px,90vw);border-radius:12px;padding:10px 14px;background:#172333;color:#fff;font:14px system-ui;box-shadow:0 2px 12px #0003'
  const status = document.createElement('span')
  status.setAttribute('role','status')
  panel.append(status)
  document.body.append(panel)
  const button = (label:string, fn:()=>void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.style.cssText='display:block;color:inherit;text-decoration:underline;padding:6px;cursor:pointer'
    b.textContent = label
    b.onclick = fn
    panel.append(b)
  }
  const scope = JSON.stringify([client,workspace])
  let timer:number, busy=false, again=false, failures=0, stopped=false
  const db = openJournal()
  const run = db.then(async db => {
    // First association is permanent. Switching accounts needs another local workspace.
    const owner = await new Promise<string>((resolve,reject) => {
      const tx = db.transaction('sync','readwrite',{durability:'strict'})
      const table = tx.objectStore('sync')
      const req = table.get(scope)
      req.onsuccess = () => { if (req.result === undefined && valid()) table.add(account,scope) }
      tx.oncomplete = () => resolve(req.result ?? account)
      tx.onabort = () => reject(new Error('storage'))
    })
    if (!valid() || owner !== account) throw new Error('owner')
    const key = JSON.stringify([client,workspace,account])
    const ensureReady = () => {
      if (!valid()) throw new Error('unauthorized')
      if (workspaceOperation.isActive() || planning.getError()) throw new Error('storage')
    }
    return createReplica(store,journal(db,key), r => { ensureReady(); return channel.request(r) },
      async () => { ensureReady(); return persistenceRegistry.flush() },valid)
  })
  const schedule = (ms=450) => {
    if (!active || stopped) return
    clearTimeout(timer)
    timer = window.setTimeout(() => void tick(),ms)
  }
  const wake = () => schedule(0)
  async function tick(decision?: {key:string,version:number,keepLocal:boolean}) {
    if (!active || stopped) return
    if (busy) { again=true; return }
    busy=true
    clearTimeout(timer)
    panel.replaceChildren(status)
    status.textContent='Nexus Cloud · Abgleich läuft'
    try {
      const sync = await run
      if (!valid()) throw new Error('unauthorized')
      const result = await navigator.locks.request('nx-cloud:'+scope, () => sync(decision))
      if (!valid()) throw new Error('unauthorized')
      failures=0
      status.textContent = result.conflicts.length ? 'Konflikt · '+result.conflicts[0].title
        : result.pending || result.more ? 'Nexus Cloud · Änderungen ausstehend' : 'Nexus Cloud · Synchronisiert'
      if (result.conflicts.length) {
        const {key,version} = result.conflicts[0]
        button('Lokale Fassung behalten',()=>void tick({key,version,keepLocal:true}))
        button('Cloud-Fassung übernehmen',()=>void tick({key,version,keepLocal:false}))
      }
      schedule(result.more || (result.pending && !result.conflicts.length) ? 250 : 30000)
    } catch (e) {
      if (!active) return
      const code = e instanceof Error ? e.message : ''
      const denied = ['unauthorized','forbidden','owner'].includes(code)
      stopped = denied || ['expired','protocol','invalid','storage','full'].includes(code)
      status.textContent = denied ? 'Cloud getrennt · Konto und Gerätefreigabe prüfen'
        : code === 'expired' ? 'Wiederherstellung erkannt · lokale Änderungen vor neuem Abgleich sichern'
        : stopped ? 'Cloud pausiert · Daten oder Speicher prüfen'
        : 'Cloud offline · erneuter Versuch folgt'
      if (!stopped) schedule(Math.min(60000,1000*2**Math.min(6,failures++)))
    } finally {
      busy=false
      if (again) { again=false; schedule() }
      if (!stopped) button('Jetzt abgleichen',wake)
    }
  }
  let previous = store.getState()
  const unsubscribe = store.subscribe(() => {
    const next = store.getState()
    if (previous.events !== next.events || previous.notes !== next.notes || previous.tasks !== next.tasks || previous.reminders !== next.reminders) schedule()
    previous = next
  })
  window.addEventListener('online',wake)
  window.addEventListener('pageshow',wake)
  document.addEventListener('visibilitychange',wake)
  void tick()
  return () => {
    active=false
    clearTimeout(timer)
    unsubscribe()
    window.removeEventListener('online',wake)
    window.removeEventListener('pageshow',wake)
    document.removeEventListener('visibilitychange',wake)
    panel.remove()
    void db.then(handle=>handle.close(),()=>{})
  }
}
