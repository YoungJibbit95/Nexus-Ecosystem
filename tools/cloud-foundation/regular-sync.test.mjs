import {test} from 'node:test'
import assert from 'node:assert/strict'
import { createReplica } from '../../packages/nexus-core/src/cloud/replica.ts'

const value = title => ({title, content:'test', tags:[], created:'2026-01-05T00:00:00Z', updated:'2026-01-05T00:00:00Z'})
function fixture() {
  let disk
  let live = true
  const store = {
    data:{notes:[], tasks:[], events:[], reminders:[], openNoteIds:[], activeNoteId:null},
    getState(){ return this.data },
    setState(patch){ Object.assign(this.data,patch) }
  }
  const journal = {read:async()=>structuredClone(disk), write:async s=>{disk=structuredClone(s)}}
  const create = (request, flush=async()=>true) => createReplica(store,journal,request,flush,()=>live)
  return {store,create,read:journal.read,stop:()=>{live=false}}
}
const ok = item => ({status:200,body:{ok:true,item}})
const page = (v, title) => ok({changes:[{kind:'note',id:'n1',op:'put',version:v,seq:v,value:value(title)}],cursor:'page'+v,hasMore:false,highWater:v})
test('lost acknowledgements keep their immutable key and retain a later local edit',async()=>{
  const f=fixture()
  f.store.data.notes=[{id:'n1',...value('original')}]
  const before = f.create(async()=>{throw Error('offline')})
  await assert.rejects(before(), /transport/)
  const job = (await f.read()).pending.get('note:n1')
  f.store.data.notes[0].title='later'
  const next=f.create(async r=>{
    if(r.method==='GET')return page(1,'original')
    assert.deepEqual(r.body,job)
    return ok({kind:'note',id:'n1',seq:1,version:1,op:'put',replayed:true})
  })
  assert.equal((await next()).pending,1)
  const pending=(await f.read()).pending.get('note:n1')
  assert.notEqual(pending.key,job.key)
  assert.equal(pending.baseVersion,1)
  assert.equal(pending.value.title,'later')
})
test('late response after account change cannot update the store',async()=>{
  const f=fixture()
  await assert.rejects(f.create(async()=>{f.stop();return page(1,'late')})(),/unauthorized/)
  assert.equal(f.store.data.notes.length,0)
  assert.equal((await f.read()).cursor,'0')
})
test('the cursor remains replayable when a storage flush fails',async()=>{
  const f=fixture()
  let calls=0
  await assert.rejects(f.create(async()=>page(1,'local'),async()=>++calls===1)(),/storage/)
  assert.equal((await f.read()).cursor,'0')
})
test('malformed records do not advance the journal',async()=>{
  const f=fixture()
  await assert.rejects(f.create(async()=>page(1,{}))(),/protocol/)
  assert.equal((await f.read()).cursor,'0')
  assert.equal(f.store.data.notes.length,0)
})
test('a replaced stream suspends the pending queue before writing',async()=>{
  const f=fixture()
  await f.create(async()=>page(1,'cloud'))()
  f.store.data.notes[0].title='local'
  let writes=0
  await assert.rejects(f.create(async r=>{
    if(r.method==='POST')writes++
    return {status:409,body:{ok:false,error:{code:'conflict'}}}
  })(),/expired/)
  assert.equal(writes,0)
  assert.equal((await f.read()).pending.size,1)
})

const task = {title:'One', desc:'Draft', status:'doing', priority:'high', tags:['local'],
  created:'2026-03-01T00:00:00Z',updated:'2026-03-02T00:00:00Z',
  subtasks:[{id:'sub1',title:'Review',done:false}],dependsOnTaskIds:['t2'],linkedNoteId:'n1'}
const taskPage = fields => ok({changes:[{kind:'task',id:'t1',op:'put',version:1,seq:1,value:fields}],
  cursor:'page1',hasMore:false,highWater:1})

test('task retries retain a snapshot and relationships, even after nested edits',async()=>{
  const f=fixture()
  f.store.data.tasks=[{id:'t1',...structuredClone(task)}]
  await assert.rejects(f.create(async()=>{throw Error('offline')})(),/transport/)
  f.store.data.tasks[0].subtasks[0].done=true
  const job=(await f.read()).pending.get('task:t1')
  assert.deepEqual(job.value,task)
  const sync=f.create(async r=>{
    if(r.method==='GET')return taskPage(task)
    assert.deepEqual(r.body,job)
    return ok({version:1,seq:1,kind:'task',id:'t1',op:'put',replayed:true})
  })
  await sync()
  const pending=(await f.read()).pending.get('task:t1')
  assert.equal(pending.baseVersion,1)
  assert.equal(pending.value.subtasks[0].done,true)
  assert.notEqual(pending.key,job.key)
})
test('task pull and versioned removal do not close a note with the same id',async()=>{
  const f=fixture()
  f.store.data.openNoteIds=['t1']
  await f.create(async()=>taskPage(task))()
  assert.deepEqual(f.store.data.tasks,[{...task,id:'t1'}])
  await f.create(async()=>ok({changes:[{id:'t1',kind:'task',op:'delete',version:2,seq:2}],
    cursor:'page2',hasMore:false,highWater:2}))()
  assert.deepEqual(f.store.data.tasks,[])
  assert.deepEqual(f.store.data.openNoteIds,['t1'])
})
test('malformed tasks never advance a local cursor or create partial rows',async()=>{
  for(const partial of [{status:'unknown'},{deadline:'bad'},{subtasks:[...task.subtasks,...task.subtasks]},
      {subtasks:[{id:'s',title:'a',done:false,url:'bad'}]},{tags:[true]},{extra:'private'}]){
    const f=fixture()
    await assert.rejects(f.create(async()=>taskPage({...task,...partial}))(),/protocol/)
    assert.equal((await f.read()).cursor,'0')
    assert.deepEqual(f.store.data.tasks,[])
  }
})

const event = {title:'Appointment', start:'2026-03-20T13:00:00Z',end:'2026-03-20T14:00:00Z',
  timeZone:'Europe/Berlin',allDay:false,revision:1,source:{kind:'manual'}}
const eventPage = fields => ok({changes:[{kind:'event',id:'e1',op:'put',version:1,seq:1,value:fields}],
  cursor:'page1',hasMore:false,highWater:1})
test('calendar sync retains the time zone, ID and explicit conflicts',async()=>{
  const f=fixture()
  await f.create(async()=>eventPage(event))()
  assert.deepEqual(f.store.data.events,[{...event,id:'e1'}])
  f.store.data.events[0].title='Local'
  const result=await f.create(async r=>r.method==='POST' ? {status:409,body:{ok:false,error:{code:'conflict'}}} :
    ok({changes:[{kind:'event',id:'e1',op:'put',version:2,seq:2,value:{...event,title:'Remote',revision:2}}],
      cursor:'page2',hasMore:false,highWater:2}))()
  assert.equal(result.conflicts[0].key,'event:e1')
  assert.equal(f.store.data.events[0].title,'Local')
})
test('calendar sync excludes raw archives, location metadata and invalid intervals',async()=>{
  for (const partial of [{end:event.start},{timeZone:'Invalid/Unknown'},{source:{kind:'ics',raw:'private'}},
      {raw:'private'},{location:'private'}]){
    const f=fixture()
    await assert.rejects(f.create(async()=>eventPage({...event,...partial}))(),/protocol/)
    assert.equal((await f.read()).cursor,'0')
    assert.deepEqual(f.store.data.events,[])
  }
})

const now = '2026-03-01T10:00:00Z'
const slot = {start:now,end:'2026-03-01T11:00:00Z'}
const records = {
  code:{name:'example',lang:'ts',content:'export {}',created:now,updated:now,folderId:'folder'},
  folder:{name:'Group',created:now,parentId:null},
  collection:{name:'Work',icon:'F',color:'blue',created:now,lastAccessed:now,
    noteIds:[],codeIds:['code'],taskIds:[],reminderIds:[],canvasIds:['canvas']},
  canvas:{name:'Board',created:now,updated:now,nodes:[{id:'item',type:'text',x:0,y:0,
    width:200,height:100,title:'A',content:'B',pm:{owner:'Synthetic',status:'review'}}],connections:[]},
  block:{...slot,taskId:'task',timeZone:'UTC',revision:1,locked:false,provenance:'manual',state:'active',acceptedIssues:[]},
  availability:{horizon:slot,windows:[slot],timeZone:'UTC',coverage:'complete',sourceIds:[],updatedAt:now},
  reminderOccurrence:{reminderId:'reminderOccurrence',anchor:now,repeat:'none',index:0,datetime:now,done:false,skipped:0,outcome:'idle'}
}
const slots = {code:'codes',folder:'folders',collection:'workspaces',canvas:'canvases',
  block:'blocks',availability:'availabilityRows',reminderOccurrence:'occurrences'}
function fullStore() {
  const x = fixture()
  for (const field of Object.values(slots)) x.store.data[field]=[]
  return x
}
const reply = rows => ok({changes:rows,highWater:rows.length,cursor:'stream'+rows.length,hasMore:false})
const put = (kind,v,seq=1) => ({kind,id:kind,version:1,seq,op:'put',value:v})
for (const [kind,v] of Object.entries(records)) {
  test(kind+': pull, edit on another client, acknowledge, remove',async()=>{
    const x=fullStore()
    const field=slots[kind]
    const first=put(kind,v)
    const source={...put('reminder',{title:'Test',msg:'',repeat:'none',done:false,datetime:now},2),id:kind}
    const initial=kind==='reminderOccurrence'?[first,source]:[first]
    await x.create(async()=>reply(initial))()
    const received = x.store.data[field][0]
    assert.equal(received.id,kind)
    for(const k of Object.keys(v)) assert.deepEqual(received[k],v[k])
    if(kind==='code')assert.equal(received.dirty,false)
    const y=fullStore()
    y.store.data[field]=structuredClone(x.store.data[field])
    let writes=0
    await y.create(async r=>{
      if(r.method==='GET')return reply([first])
      assert.equal(r.body.kind,kind)
      assert.deepEqual(r.body.value,v)
      writes++
      return ok({...first,replayed:false})
    })()
    assert.equal(writes,1)
    const seq=initial.length+1
    await x.create(async()=>ok({changes:[{kind,id:kind,op:'delete',seq,version:2}],
      highWater:seq,cursor:'stream'+seq,hasMore:false}))()
    assert.deepEqual(x.store.data[field],[])
  })
  test(kind+': unsupported private fields leave the entire page unapplied',async()=>{
    const f=fullStore()
    await assert.rejects(f.create(async()=>reply([put('note',value('first')),put(kind,{...v,deviceToken:'fixture'},2)]))(),/protocol/)
    assert.equal((await f.read()).cursor,'0')
    assert.deepEqual(f.store.data.notes,[])
  })
}
test('a late conflict decision must not discard a newer edit',async()=>{
  const f=fixture()
  f.store.data.notes=[{...value('draft'),id:'n1'}]
  const sync=f.create(async r=>r.method==='GET'?
    (r.path.includes('cursor=0') ? page(1,'theirs') : ok({changes:[],cursor:'page1',highWater:1,hasMore:false})) :{status:409,body:{ok:false,error:{code:'conflict'}}})
  const [choice]=(await sync()).conflicts
  f.store.data.notes[0].title='later'
  await assert.rejects(sync({...choice,keepLocal:false}),/stale/)
  assert.equal(f.store.data.notes[0].title,'later')
  assert.equal((await f.read()).conflicts.size,1)
})
test('recovery replaces the cursor only after validation and retains both versions',async()=>{
  const f=fixture()
  f.store.data.notes=[{...value('my draft'),id:'n1'}]
  let disk,backup,writes=0,broken=true
  const journal={read:async()=>structuredClone(disk),write:async s=>{disk=structuredClone(s)},
    replace:async (old,next)=>{backup=structuredClone(old);disk=structuredClone(next)}}
  const run=createReplica(f.store,journal,async r=>{
    if(r.method!=='GET') {writes++;throw new Error('offline')}
    if(r.path.includes('cursor=0'))return broken?page(1,{}):page(1,'restored')
    return ok({cursor:'page1',changes:[],hasMore:false,highWater:1})
  },async()=>true,()=>true)
  await assert.rejects(run(),/transport/)
  writes=0
  const original=structuredClone(disk)
  await assert.rejects(run.recover(),/protocol/)
  assert.deepEqual(disk,original)
  broken=false
  await run.recover()
  assert.deepEqual(backup,original)
  const [choice]=(await run()).conflicts
  assert.equal(writes,0)
  assert.equal(f.store.data.notes[0].title,'my draft')
  await run({...choice,keepLocal:false})
  assert.equal(f.store.data.notes[0].title,'restored')
  assert.equal(writes,0)
})
test('an incomplete last page never moves the durable cursor',async()=>{
  const f=fixture()
  await f.create(async()=>page(1,'first'))()
  await assert.rejects(f.create(async()=>ok({changes:[],highWater:2,cursor:'page1',hasMore:false}))(),/protocol/)
  assert.equal((await f.read()).cursor,'page1')
})
test('a failed account check does not send an offline mutation',async()=>{
  const f=fixture()
  await f.create(async()=>page(1,'first'))()
  f.store.data.notes[0].title='changed'
  let sends=0
  await assert.rejects(f.create(async r=>{
    if(r.method!=='GET')sends++
    return {status:403,body:{ok:false,error:{code:'forbidden'}}}
  })(),/forbidden/)
  assert.equal(sends,0)
  assert.equal((await f.read()).pending.size,1)
})

test('an occurrence preceding its reminder survives a restart without creating a tombstone',async()=>{
  const f=fullStore()
  const id='reminderOccurrence'
  const first=put(id,records.reminderOccurrence)
  const pending=await f.create(async()=>reply([first]))()
  assert.equal(pending.waiting,1)
  assert.equal(f.store.data.occurrences.length,0)
  const next=await f.create(async r=>{
    assert.equal(r.method,'GET')
    return ok({cursor:'stream2',highWater:2,hasMore:false,changes:[
      {...put('reminder',{title:'Test',msg:'',repeat:'none',done:false,datetime:now},2),id}
    ]})
  })()
  assert.equal(next.waiting,0)
  assert.equal(f.store.data.occurrences[0].reminderId,id)
  assert.equal((await f.read()).pending.size,0)
})
test('revocation while reviewing a conflict preserves the local document',async()=>{
  const f=fixture()
  f.store.data.notes=[{...value('unsent'),id:'n1'}]
  let revoked=false
  const run=f.create(async r=>revoked?{status:401,body:{ok:false,error:{code:'unauthorized'}}}:
    r.method==='GET'?page(1,'server'):{status:409,body:{ok:false,error:{code:'conflict'}}})
  const [decision]=(await run()).conflicts
  revoked=true
  await assert.rejects(run({...decision,keepLocal:false}),/unauthorized/)
  assert.equal(f.store.data.notes[0].title,'unsent')
  assert.equal((await f.read()).conflicts.size,1)
})

test('while awaiting a reminder, newer remote versions replace the waiting occurrence',async()=>{
  const f=fullStore()
  const id='reminderOccurrence'
  const first=put(id,records.reminderOccurrence)
  const next=async (seq,row)=>f.create(async r=>{
    assert.equal(r.method,'GET')
    return ok({cursor:'g'+seq,highWater:seq,hasMore:false,changes:[{...row,seq}]})
  })()
  await next(1,first)
  const updated=await next(2,{...first,version:2,value:{...first.value,outcome:'native-observed'}})
  assert.equal(updated.conflicts.length,0)
  assert.equal(updated.waiting,1)
  await next(3,{...put('reminder',{title:'Test',msg:'',repeat:'none',done:false,datetime:now}),id})
  assert.equal(f.store.data.occurrences[0].outcome,'native-observed')
  assert.equal((await f.read()).pending.size,0)
})
test('restoring an occurrence before its reminder cannot enqueue a deletion',async()=>{
  const f=fullStore()
  const id='reminderOccurrence'
  let disk={cursor:'previous'}
  const journal={read:async()=>structuredClone(disk),write:async s=>{disk=structuredClone(s)},
    replace:async (old,next)=>{disk=structuredClone(next)}}
  const run=createReplica(f.store,journal,async r=>{
    assert.equal(r.method,'GET')
    return r.path.includes('cursor=0') ? reply([put(id,records.reminderOccurrence),
      {...put('reminder',{title:'Test',msg:'',repeat:'none',done:false,datetime:now},2),id}])
      : ok({changes:[],cursor:'stream2',highWater:2,hasMore:false})
  },async()=>true,()=>true)
  await run.recover()
  const choice=(await run()).conflicts.find(c=>c.key.startsWith('reminderOccurrence:'))
  const pending=await run({...choice,keepLocal:false})
  assert.equal(pending.waiting,1)
  assert.equal(pending.pending,0)
  const result=await run({...pending.conflicts[0],keepLocal:false})
  assert.equal(result.waiting,0)
  assert.equal(result.pending,0)
  assert.equal(f.store.data.occurrences[0].reminderId,id)
})

test('initial pairing adopts the server collection only while the generated local seed is pristine', async () => {
  for (const edited of [false, true]) {
    const f = fixture()
    const seed = { id: 'default', name: 'Personal', color: '#007AFF', icon: 'home',
      created: '2026-01-05T00:00:00Z', lastAccessed: '2026-01-05T00:00:00Z',
      noteIds: [], codeIds: [], taskIds: [], reminderIds: [], canvasIds: [] }
    f.store.data.workspaces = [structuredClone(seed)]
    f.store.initialDefault = () => seed
    const { id, ...fields } = seed
    const sync = f.create(async r => {
      if (r.method === 'POST') {
        if (edited) f.store.data.workspaces = [{ ...seed, name: 'My edits' }]
        return { status: 409, body: { ok: false, error: { code: 'conflict' } } }
      }
      return ok({ changes: [{ kind: 'collection', id, version: 1, seq: 1, op: 'put', value: { ...fields, name: 'Shared' } }],
        cursor: 'page1', highWater: 1, hasMore: false })
    })
    const result = await sync()
    assert.equal(result.conflicts.length, edited ? 1 : 0)
    assert.equal(f.store.data.workspaces[0].name, edited ? 'My edits' : 'Shared')
  }
})
