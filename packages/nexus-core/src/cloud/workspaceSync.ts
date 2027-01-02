import { quotaLabel } from './transferUi.ts'
import { beginSyncStatus, getSyncConflict } from './syncStatus.ts'
import { followChanges, idleDelay, onFollowChange } from './syncCadence.ts'
import { workspaceOperation } from '../storage/workspaceOperation'
import type { createBrowserPlanningStore } from '../planning/browserPlanningStore'
import { createReplica, type Journal, type Store } from './replica'
import { workspaceStore, type LocalStores } from './workspaceStore'
import { quotaHint, type Transport } from '../../../../tools/cloud-foundation/client.mts'

// Only an already paired, user-approved workspace can supply this adapter.
// A transport is scoped to one device. Neither credentials nor origins enter the store.
export type Channel = {
  account: string, workspace: string, client: 'main'|'mobile', device: string,
  request: Transport
  remote: string
  revoked?: () => void
  openSettings?: () => void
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
  return {
    read:() => transaction(false),
    write:async value => { await transaction(true,value) },
    replace:(before,next) => new Promise<void>((resolve,reject) => {
      const tx=db.transaction('sync','readwrite',{durability:'strict'})
      const table=tx.objectStore('sync')
      table.add(before,scope+':restore:'+crypto.randomUUID())
      table.put(next,scope)
      tx.oncomplete=() => resolve()
      tx.onabort=() => reject(new Error('storage'))
    })
  }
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
    channel:Channel, planning:ReturnType<typeof createBrowserPlanningStore>, local:LocalStores, owner?:symbol) {
  const isOffline = () => navigator.onLine === false
  function ensureReady() {
    if (!valid()) throw new Error('unauthorized')
    if (planning.getError() || workspaceOperation.getSnapshot().kind==='recovery') throw new Error('storage')
    if (workspaceOperation.isActive()) throw new Error('applying')
  }
  const {store,flush}=workspaceStore(app,planning,local,ensureReady)
  const account = session.user.id
  const remote=channel.remote, device=channel.device
  if (!account || !remote || !workspace || workspace === 'local' || channel.workspace !== workspace ||
      channel.account !== account || channel.client !== client || !channel.device ||
      !Number.isSafeInteger(session.expiresAt)) return () => {}
  const report=beginSyncStatus(owner,manualSync)
  let active = true
  const valid = () => active && session.user.id === account && channel.account === account && channel.workspace === workspace &&
    channel.remote === remote && channel.device === device && channel.client === client && Date.now() < session.expiresAt
  const panel = document.createElement('aside')
  panel.setAttribute('aria-label','Nexus Cloud')
  panel.className = 'nxb-sync-panel'
  panel.dataset.client = client
  const status = document.createElement('span')
  status.setAttribute('role','status')
  panel.append(status)
  document.body.append(panel)
  const button = (label:string, fn:()=>void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'nxb-sync-action'
    b.textContent = label
    b.onclick = fn
    panel.append(b)
  }
  const scope = JSON.stringify([client,workspace])
  let timer:number, busy=false, again=false, failures=0, stopped=false
  let handle:IDBDatabase|undefined
  let replica:ReturnType<typeof createReplica>|undefined
  let storagePaused=false
  const key = JSON.stringify([client,workspace,account])
  const destination = key+':remote'
  async function connectJournal() {
    const db = await openJournal()
    if (!valid()) { db.close(); throw new Error('unauthorized') }
    handle=db
    // First association is permanent. Switching accounts needs another local workspace.
    const owner = await new Promise<string>((resolve,reject) => {
      const tx = db.transaction('sync','readwrite',{durability:'strict'})
      const table = tx.objectStore('sync')
      const req = table.get(scope)
      req.onsuccess = () => {
        if (!valid() || (req.result !== undefined && req.result !== account)) { tx.abort(); return }
        const binding=table.get(destination)
        binding.onsuccess=() => {
          if (!valid() || (binding.result !== undefined && binding.result !== remote)) { tx.abort(); return }
          // Older journals used the same UUID locally and remotely.
          if (binding.result === undefined && req.result !== undefined && workspace !== remote) { tx.abort(); return }
          if (req.result === undefined) table.add(account,scope)
          if (binding.result === undefined) table.add(remote,destination)
        }
      }
      tx.oncomplete = () => resolve(req.result ?? account)
      tx.onabort = () => reject(new Error(tx.error ? 'storage' : 'owner'))
    })
    if (!valid() || owner !== account) throw new Error('owner')
    return createReplica(store,journal(db,key), r => { ensureReady(); return channel.request(r) },flush,valid)
  }
  let resumeAt=0
  let choice:{key:string,version:number,localRevision:string,action:NonNullable<ReturnType<typeof getSyncConflict>>}|undefined
  // Recheck the live scope and the exact conflict on click. The replica also
  // verifies the current server version and the unmodified local record.
  function choose(key:string,version:number,title:string,localRevision:string) {
    if (choice?.key===key && choice.version===version && choice.localRevision===localRevision && choice.action.title===title) return choice.action
    const select=(keepLocal:boolean) => {
      if (!valid() || busy || stopped || resumeAt>Date.now() || getSyncConflict()!==action) return
      void tick({key,version,localRevision,keepLocal})
    }
    const action={title,keepLocal:()=>select(true),takeRemote:()=>select(false)}
    choice={key,version,localRevision,action}
    return action
  }
  const schedule = (ms=450) => {
    if (!active || stopped) return
    clearTimeout(timer)
    timer = window.setTimeout(() => void tick(),Math.max(ms,resumeAt-Date.now()))
  }
  const wake = () => schedule(0)
  function manualSync() {
    if (!valid() || busy || isOffline() || resumeAt>Date.now() || (stopped && !storagePaused)) return false
    stopped=storagePaused=false
    void tick()
    return true
  }
  let uploadRequested=false
  const retryUpload = () => {
    if (!active || stopped) return
    uploadRequested=true
    if (busy) again=true
    else wake()
  }
  const offline = () => {
    clearTimeout(timer)
    panel.dataset.state='warning'
    if (!stopped) report.phase('offline')
    if (!stopped) status.textContent='Cloud offline · lokale Änderungen bleiben erhalten'
  }
  async function tick(decision?: {key:string,version:number,localRevision:string,keepLocal:boolean}, recover=false) {
    if (!active || stopped) return
    if (busy) { again=true; return }
    if (isOffline()) { offline(); return }
    if (resumeAt>Date.now()) { schedule(0); return }
    busy=true
    const retry=uploadRequested
    uploadRequested=false
    report.phase('working')
    clearTimeout(timer)
    panel.dataset.state='working'
    panel.replaceChildren(status)
    status.textContent='Nexus Cloud · Abgleich läuft'
    try {
      // A failed open or bind is not a permanent rejected promise. Reopen
      // only on explicit retry and always recheck the account and remote.
      const sync = replica ??= await connectJournal()
      if (!valid()) throw new Error('unauthorized')
      const result = await navigator.locks.request('nx-cloud:'+scope, async () => {
        ensureReady()
        if (recover) await sync.recover()
        return sync(decision,retry)
      })
      if (!valid()) throw new Error('unauthorized')
      failures=0
      resumeAt=result.retryAfterMs>0 ? Date.now()+result.retryAfterMs : 0
      const first=result.conflicts[0]
      if (!first) choice=undefined
      const selected=first ? choose(first.key,first.version,first.title,first.localRevision) : undefined
      report.complete({...result,nextAttemptAt:resumeAt||undefined},selected,sync.localLabel)
      if (isOffline()) report.phase('offline')
      const counts=new Map<string,number>()
      const labels:Record<string,string>={note:'Notizen',task:'Aufgaben',event:'Termine',reminder:'Erinnerungen',canvas:'Canvas',
        folder:'Ordner',code:'Code',collection:'Sammlungen',block:'Zeitblöcke',availability:'Verfügbarkeit',reminderOccurrence:'Wiederholungen'}
      for (const {kind} of result.blocked) counts.set(kind,(counts.get(kind)??0)+1)
      const blocked=[...counts].map(([kind,n])=>(labels[kind]??'Einträge')+' '+n).join(', ')
      const oversized=result.blocked.filter(row=>row.reason==='size').length
      const refusal=quotaHint(result.quota)
      const limit=quotaLabel(refusal?.reason)+(refusal ? ' · '+refusal.limit.toLocaleString('de-DE')+
        (refusal.reason==='workspace_changes'?'':' Byte') : '')
      panel.dataset.state=result.conflicts.length || blocked || result.quotaFull ? 'warning' : 'ready'
      status.textContent = result.conflicts.length ? 'Konflikt · '+result.conflicts[0].title
        : result.quotaFull ? 'Upload pausiert · '+limit+' erreicht · Downloads laufen weiter'+
          (result.pending?' · '+result.pending+' ausstehend':'')+(blocked?' · Nur lokal · '+blocked:'')
        : blocked ? 'Nur lokal · '+blocked+(oversized?' · '+oversized+' über der Übertragungsgrenze':'')+
          (oversized<result.blocked.length?' · Format prüfen':'')+(result.pending?' · '+result.pending+' ausstehend':'')
        : result.waiting ? 'Nexus Cloud · Zugehörige Erinnerung steht aus'
        : result.pending ? 'Nexus Cloud · '+result.pending+' ausstehend'
        : result.more ? 'Nexus Cloud · Änderungen ausstehend' : 'Nexus Cloud · Synchronisiert'
      if (selected) {
        for (const [label,apply] of [['Lokale Fassung behalten',selected.keepLocal],['Cloud-Fassung übernehmen',selected.takeRemote]] as const) {
          button(label,()=>{
            if (resumeAt>Date.now()) { status.textContent='Abgleich läuft · bitte kurz warten'; return }
            if (window.confirm(label+'? Die andere Fassung wird ersetzt.')) apply()
          })
        }
      }
      if (result.quotaFull) button('Upload erneut versuchen',retryUpload)
      const damaged=result.blocked.filter(row=>row.reason==='id' && row.position)
      if (damaged.length) {
        const first=damaged[0]
        status.textContent+=' · ID fehlt · '+labels[first.kind]+' Nr. '+first.position+
          (damaged.length>1?' und '+(damaged.length-1)+' weitere':'')
      }
      schedule(Math.max(result.retryAfterMs, result.more || (result.pending && !result.quotaFull) ? 250 :
        idleDelay(document.hidden, Boolean(result.conflicts.length || result.waiting))))
    } catch (e) {
      if (!active) return
      panel.dataset.state='warning'
      const failure = e instanceof Error ? e.message : ''
      const code = (!replica && !['owner','unauthorized'].includes(failure)) ||
        (e instanceof DOMException && ['QuotaExceededError','InvalidStateError','UnknownError'].includes(e.name))
        ? 'storage' : failure
      if (!replica) { handle?.close(); handle=undefined }
      storagePaused=code==='storage' && !recover
      if (storagePaused && e instanceof DOMException && e.name==='InvalidStateError') {
        handle?.close(); handle=undefined; replica=undefined
      }
      if(retry && ['rate_limited','transport','unavailable','applying'].includes(code)) uploadRequested=true
      if(code==='rate_limited'){
        const delay=Number((e as {retryAfterMs?:number}).retryAfterMs)
        resumeAt=Date.now()+(Number.isFinite(delay)?Math.max(1000,Math.min(60000,delay)):60000)
      }
      const denied = ['unauthorized','forbidden','owner'].includes(code)
      stopped = denied || ['expired','protocol','invalid','storage','update_required'].includes(code)
      const delay=code==='applying' ? 600 : Math.min(60000,1000*2**Math.min(6,failures++))
      report.phase(stopped ? 'paused' : isOffline() ? 'offline' : 'retrying',
        stopped ? undefined : Math.max(resumeAt,Date.now()+delay),
        !stopped ? undefined : storagePaused ? 'storage' : denied ? 'account' : code==='update_required' ? 'update'
        : code==='expired' ? 'recovery' : 'stopped')
      status.textContent = denied ? 'Cloud getrennt · Konto und Gerätefreigabe prüfen'
        : code === 'expired' ? 'Wiederherstellung erkannt · lokale Änderungen vor neuem Abgleich sichern'
        : code === 'rate_limited' ? 'Viele Änderungen · Nexus setzt den Abgleich gleich fort.'
        : code === 'full' ? 'Cloud-Limit erreicht · Download wird später erneut versucht.'
        : code === 'applying' ? 'Lokale Änderung wird abgeschlossen · Abgleich folgt'
        : code === 'storage' ? 'Cloud pausiert · Lokales Speichern fehlgeschlagen. Prüfe den Gerätespeicher.'
        : code === 'update_required' ? 'Nexus aktualisieren · Dieser Workspace enthält größere Notizen oder Canvas-Boards.'
        : code === 'invalid' ? 'Cloud pausiert · Ein Eintrag passt nicht zum Datenformat. Sichere den Workspace lokal.'
        : code === 'protocol' ? 'Cloud pausiert · Datenformat beim Abgleich nicht erkannt. Prüfe die App-Version.'
        : 'Cloud offline · erneuter Versuch folgt'
      if (code==='unauthorized' || code==='forbidden') channel.revoked?.()
      if (code==='expired') button('Cloud neu einlesen und lokale Fassungen behalten',()=>{
        if (!valid()) return
        stopped=false
        void tick(undefined,true)
      })
      if (code==='stale') status.textContent='Lokale Fassung geändert · Konflikt wird neu geladen'
      if (!stopped) schedule(delay)
    } finally {
      busy=false
      if (again) { again=false; schedule() }
      if (channel.openSettings) {
        status.tabIndex = 0
        status.setAttribute('role','button')
        status.setAttribute('aria-label',status.textContent+' · Cloud-Einstellungen öffnen')
        status.style.cursor = 'pointer'
        status.onclick = channel.openSettings
        status.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); channel.openSettings?.() }
        }
        if (!stopped && resumeAt<=Date.now() && failures) button('Erneut versuchen',wake)
      } else if (storagePaused) button('Jetzt abgleichen',manualSync)
      else if (!stopped) button('Jetzt abgleichen',wake)
    }
  }
  let previous = store.getState()
  const unsubscribe = store.subscribe(() => {
    const next = store.getState()
    if (previous.events !== next.events || previous.blocks !== next.blocks || previous.notes !== next.notes ||
        previous.tasks !== next.tasks || previous.reminders !== next.reminders || previous.codes !== next.codes ||
        previous.folders !== next.folders || previous.workspaces !== next.workspaces || previous.canvases !== next.canvases ||
        previous.availabilityRows?.[0]?.updatedAt !== next.availabilityRows?.[0]?.updatedAt) schedule()
    previous = next
  })
  const stopFollowing = onFollowChange(() => { if (!failures && !document.hidden) wake() })
  window.addEventListener('nexus-cloud-sync',wake)
  window.addEventListener('nexus-cloud-retry-upload',retryUpload)
  window.addEventListener('offline',offline)
  window.addEventListener('online',wake)
  window.addEventListener('pageshow',wake)
  document.addEventListener('visibilitychange',wake)
  void tick()
  return () => {
    active=false
    report.end()
    stopFollowing()
    followChanges(false)
    clearTimeout(timer)
    unsubscribe()
    window.removeEventListener('nexus-cloud-sync',wake)
    window.removeEventListener('nexus-cloud-retry-upload',retryUpload)
    window.removeEventListener('offline',offline)
    window.removeEventListener('online',wake)
    window.removeEventListener('pageshow',wake)
    document.removeEventListener('visibilitychange',wake)
    panel.remove()
    handle?.close()
  }
}
