import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createReplica} from '../../packages/nexus-core/src/cloud/replica.ts'
import {connectDevice} from '../../packages/nexus-core/src/cloud/nativeChannel.ts'
import {createAccountClient} from './client.mts'
import host from '../../Nexus Main/electron/cloud-acceptance.cjs'

// Called by the disposable DB integration harness, never by a release build.
export async function exerciseReplicas(control, service) {
  const account=randomUUID(), test={account}
  const owner=control.issue({userId:account,role:'owner'})
  const second=control.issue({userId:account,role:'owner'})
  const origin='http://127.0.0.1:'+service.port
  assert.equal(new URL(control.origin).hostname,'127.0.0.1')
  const call=async(method,path,token,payload)=>{
    const dest=path==='/api/v1/session'?control.origin:origin
    const response=await fetch(dest+path,{method,headers:{Authorization:'Bearer '+token,
      ...(payload?{'Content-Type':'application/json'}:{})},redirect:'error',signal:AbortSignal.timeout(6000),
      body:payload?JSON.stringify(payload):undefined})
    return {status:response.status,body:await response.json()}
  }
  const access=(bearer)=>createAccountClient(r=>call(r.method,r.path,bearer,r.body))
  for (const role of ['member','developer']) {
    const token=control.issue({role})
    if (role === 'developer') assert.deepEqual(await access(token).workspaces(), [])
    else await assert.rejects(access(token).workspaces(),/forbidden/)
    // Only the legacy bearer-only acceptance host remains admin/owner-only.
    await assert.rejects(host.createHost(token,call)('authenticate',{account:control.sessions.get(token).userId}))
  }
  const invoke=host.createHost(owner,call)
  const desktop=new Proxy({},{get:(_,op)=>input=>invoke(op,input)})
  const auth=await desktop.authenticate(test)
  const {id:remote}=await desktop.createWorkspace({...test,name:'Two clients'})
  assert.equal((await desktop.workspaces(test)).items[0].id,remote)
  assert.deepEqual(await access(control.issue({role:'admin'})).workspaces(),[])
  const stale=control.issue({userId:account,role:'admin'})
  await assert.rejects(access(stale).workspaces(),/forbidden/)
  const ac=new AbortController()
  const main=await connectDevice(desktop,randomUUID(),remote,auth,ac.signal,()=>{},'main')
  const peer=await access(second).pairDevice(remote,'mobile','Mobile fixture')
  const handle=randomUUID()
  let revoked=false
  const simulated={
    open:async()=>({session:handle,device:peer.id}),
    close:async()=>{},
    pull:({device,cursor,session,limit})=>{
      assert.equal(session,handle);assert.equal(device,peer.id)
      return call('GET','/api/cloud/v1/changes?cursor='+encodeURIComponent(cursor)+'&limit='+limit,peer.token)
    },
    push:({mutation,device})=>{
      assert.equal(device,peer.id)
      return call('POST','/api/cloud/v1/changes',peer.token,mutation)
    }
  }
  const mobile=await connectDevice(simulated,randomUUID(),remote,auth,new AbortController().signal,()=>{revoked=true})
  const make=link=>{
    const data={notes:[],tasks:[],reminders:[],events:[],folders:[],codes:[],workspaces:[],
      canvases:[],blocks:[],availabilityRows:[],occurrences:[],openNoteIds:[],activeNoteId:null}
    let disk, offline=false
    const store={getState:()=>data,setState:patch=>Object.assign(data,patch)}
    const journal={read:async()=>structuredClone(disk),write:async s=>{disk=structuredClone(s)}}
    const sync=createReplica(store,journal,r=>{
      if(offline) throw Error('offline')
      return link.channel.request(r)
    },async()=>true,()=>true)
    return {data,sync,offline:v=>{offline=v},disk:()=>disk}
  }
  const a=make(main), b=make(mobile)
  const now=new Date().toISOString()
  a.data.notes=[{id:'one',title:'original',content:'synthetic',created:now,updated:now,tags:[]}]
  a.data.folders=[{id:'group',name:'Folder',parentId:null,created:now}]
  await a.sync()
  await b.sync()
  assert.equal(b.data.notes[0].title,'original')
  assert.deepEqual(b.data.folders,a.data.folders)
  b.offline(true)
  b.data.notes[0].title='offline'
  await assert.rejects(b.sync(),/transport/)
  assert.equal(b.disk().pending.size,1)
  a.data.notes[0].title='concurrent'
  await a.sync()
  b.offline(false)
  const state=await b.sync()
  assert.equal(state.conflicts.length,1)
  assert.equal(b.data.notes[0].title,'offline')
  await b.sync({...state.conflicts[0],keepLocal:true})
  await a.sync()
  assert.equal(a.data.notes[0].title,'offline')
  a.data.notes=[]
  await a.sync()
  await b.sync()
  assert.equal(b.data.notes.length,0)
  assert.equal(b.disk().base.get('note:one').value,null)
  await access(second).revokeDevice(remote,peer.id)
  b.data.folders[0].name='local change'
  await assert.rejects(b.sync(),/unauthorized|forbidden/)
  assert.equal(revoked,true)
  assert.equal(b.disk().pending.size,1)
  control.sessions.delete(owner)
  await assert.rejects(a.sync(),/unauthorized|forbidden/)
  ac.abort()
}
