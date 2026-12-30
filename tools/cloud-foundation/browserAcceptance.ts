import { getSyncStatus } from '../../packages/nexus-core/src/cloud/syncStatus'
import { startWorkspaceSync } from '../../packages/nexus-core/src/cloud/workspaceSync'
import { emptyReminderLedger, reconcileReminderSources } from '../../packages/nexus-core/src/reminders/reminderDomain'

// Run in an empty local browser profile. Real IndexedDB and Web Locks, synthetic stores and transport.
export async function browserAcceptance() {
  const cases:string[]=[]
  const check=(v:unknown,caseName:string)=>{if(!v)throw Error(caseName);cases.push(caseName)}
  const wait=async(test:()=>boolean)=>{
    for(let i=0;i<150;i++){ if(test())return;await new Promise(r=>setTimeout(r,30)) }
    throw Error('timeout '+(document.querySelector('[role=status]')?.textContent||'no status'))
  }
  const status=(s:string)=>document.querySelector('[role=status]')?.textContent?.includes(s)===true
  const slice=(state:any)=>{
    const fns=new Set<()=>void>()
    return {getState:()=>state,setState:(p:any)=>{Object.assign(state,p);for(const fn of fns)fn()},
      subscribe:(fn:()=>void)=>{fns.add(fn);return()=>fns.delete(fn)}}
  }
  const app=slice({notes:[],codes:[],tasks:[],folders:[],reminders:[],openNoteIds:[],activeNoteId:null})
  const plan=slice({events:[],blocks:[],availability:null,revision:0})
  const planning={getSnapshot:plan.getState,getError:()=>null,subscribe:plan.subscribe,
    restorePlanning:plan.setState,commandOwner:{drain:async()=>{}}}
  const local={canvas:slice({canvases:[]}),collections:slice({workspaces:[]}),
    reminders:{captureLocalLedger:async()=>reconcileReminderSources(emptyReminderLedger(),app.getState().reminders),
      replaceLocalLedger:async()=>{}}}
  const scope=crypto.randomUUID(),remote=crypto.randomUUID()
  const date='2026-03-01T10:00:00Z', until='2026-03-01T10:45:00Z'
  const changes:any[]=[
    {kind:'availability',id:'availability',value:{horizon:{start:date,end:until},windows:[],timeZone:'UTC',
      sourceIds:[],coverage:'unknown',updatedAt:date}},
    {kind:'canvas',id:'board',value:{name:'Board',nodes:[],connections:[],created:date,updated:date}},
    {kind:'code',id:'file',value:{name:'file',content:'test',lang:'ts',created:date,updated:date}},
  ].map((row,i)=>({...row,seq:i+1,op:'put',version:1}))
  const sent:any[]=[]
  let requests=0, drop=true
  let identity={id:'A'}
  let switchNow=false, quota=false
  const mount=(id:string,target=remote)=>startWorkspaceSync('mobile',{user:identity={id},expiresAt:Date.now()+60000},
    scope,app,{account:id,client:'mobile',device:crypto.randomUUID(),workspace:scope,remote:target,
      request:async r=>{
        requests++
        if (switchNow) {
          identity.id='B'
          return {status:200,body:{ok:true,item:{changes:[{seq:changes.length+1,version:2,op:'delete',kind:'code',id:'file'}],
            cursor:String(changes.length+1),hasMore:false,highWater:changes.length+1}}}
        }
        if(r.method==='POST') {
          const job=r.body as any
          sent.push(job)
          if (drop) throw Error('offline')
          if (quota) return {status:429,body:{ok:false,error:{code:'full'}}}
          const row={...job,seq:changes.length+1,version:job.baseVersion+1}
          changes.push(row)
          return {status:200,body:{ok:true,item:{...row,replayed:false}}}
        }
        const cursor=new URL(r.path,'https://test.invalid').searchParams.get('cursor')||'0'
        return {status:200,body:{ok:true,item:{changes:changes.slice(Number(cursor)),cursor:String(changes.length),
          hasMore:false,highWater:changes.length}}}
      }},planning as any,local)
  let stop=mount('A')
  await wait(()=>status('Synchronisiert'))
  check(local.canvas.getState().canvases[0].name==='Board','canvas store')
  check(plan.getState().availability.coverage==='unknown','planning store')
  check(app.getState().codes[0].dirty===false,'code store')
  app.setState({folders:[{id:'one',name:'Test',created:date,parentId:null}]})
  await wait(()=>status('offline'))
  check(sent.length===1,'queued on change')
  stop()
  const before=requests
  stop=mount('B')
  await wait(()=>status('getrennt'))
  check(requests===before,'account isolation before request')
  stop()
  stop=mount('A',crypto.randomUUID())
  await wait(()=>status('getrennt'))
  check(requests===before,'workspace isolation before request')
  stop()
  drop=false
  stop=mount('A')
  await wait(()=>status('Synchronisiert'))
  check(sent.length===2 && sent[0].key===sent[1].key,'immutable retry after restart')
  const count=requests
  window.dispatchEvent(new Event('online'))
  await wait(()=>requests>count && status('Synchronisiert'))
  check(sent.length===2,'no duplicate writes after reconnect')
  switchNow=true
  window.dispatchEvent(new Event('online'))
  await wait(()=>status('getrennt') || app.getState().codes.length===0)
  check(app.getState().codes.length===1 && status('getrennt'),'ignore reply during in-place account switch')
  stop()
  switchNow=false
  quota=true
  const fields={title:'Local',content:'Plan',tags:[],created:date,updated:date}
  app.setState({notes:[fields,{id:'draft',...fields}]})
  const receive=(id:string)=>changes.push({kind:'note',id,op:'put',seq:changes.length+1,version:1,
    value:{...fields,title:'Remote'}})
  receive('page-a')
  stop=mount('A')
  await wait(()=>status('Upload pausiert'))
  check(sent.length===3 && app.getState().notes[0].id==='page-a','quota still accepts incoming records')
  check(getSyncStatus().quotaFull && getSyncStatus().pending===1 && getSyncStatus().downloaded===1,
    'upload pause and successful download are distinct')
  check(getSyncStatus().blockedRecords?.[0]?.position===2 && status('ID fehlt'),'missing ID stays local with a position')
  stop()
  receive('page-b')
  stop=mount('A')
  await wait(()=>status('Upload pausiert'))
  check(sent.length===3 && app.getState().notes[0].id==='page-b','read-only syncing survives reconnect')
  quota=false
  const retry=Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Upload erneut versuchen')
  check(retry,'explicit upload retry available')
  retry!.click()
  await wait(()=>!getSyncStatus().quotaFull && status('Nur lokal'))
  check(sent.length===4 && sent[2].key===sent[3].key && getSyncStatus().pending===0,
    'exact outbox key retried once')
  const lastUpload=getSyncStatus().lastUpload
  stop()
  stop=mount('A')
  await wait(()=>status('Nur lokal'))
  check(!!lastUpload && lastUpload===getSyncStatus().lastUpload && sent.length===4,
    'last upload survives restart without another write')
  stop()
  check(!document.querySelector('[role=status]'),'teardown')
  return cases
}
