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
