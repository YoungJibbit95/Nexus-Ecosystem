import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createReplica} from '../../packages/nexus-core/src/cloud/replica.ts'

const stamp='2026-03-01T10:00:00Z'
const note=id=>({id,title:'Plan',content:'x',tags:[],created:stamp,updated:stamp})
const board=(id,n,links)=>({
  id,name:'Canvas',created:stamp,updated:stamp,
  nodes:Array.from({length:n},(_,i)=>({id:String(i),type:'text',x:i*15,y:1,width:160,height:80,title:'Text',content:'# Idee'})),
  connections:Array.from({length:links},(_,i)=>({id:'c'+i,fromId:String(i),toId:String(i+1)})),
})
function fixture() {
  let disk,time=10_000
  const calls=[],rows=[]
  const f={calls,rows,next:ms=>{time+=ms},disk:()=>disk,setDisk:value=>{disk=value}}
  const state={notes:[],tasks:[],canvases:[],events:[],reminders:[],openNoteIds:[],activeNoteId:null}
  const store={getState:()=>state,setState:p=>Object.assign(state,p)}
  const journal={read:async()=>structuredClone(disk),write:async data=>{disk=structuredClone(data)}}
  const ok=item=>({status:200,body:{ok:true,item}})
  async function request(r) {
    calls.push({time,req:structuredClone(r)})
    if (f.reject) return f.reject(r)
    if (r.method==='POST') {
      const {id,op,kind,value,baseVersion}=r.body
      const ack={kind,id,op,version:baseVersion+1,seq:rows.length+1}
      rows.push({...ack,value})
      return ok({...ack,replayed:false})
    }
    const p=new URLSearchParams(r.path.split('?')[1])
    const offset=Number(p.get('cursor'))
    const changes=rows.slice(offset,offset+Number(p.get('limit')))
    const cursor=String(offset+changes.length)
    return ok({cursor,changes:structuredClone(changes),hasMore:Number(cursor)<rows.length,highWater:rows.length})
  }
  const restart=()=>createReplica(store,journal,request,async()=>true,()=>true,()=>time)
  return Object.assign(f,{state,restart,sync:restart()})
}

test('first association paces 558 linked tasks and 25 notes independently of large canvases',async()=>{
  const f=fixture()
  f.state.notes=Array.from({length:25},(_,i)=>({...note('n'+i),content:'# Markdown\nÜbersicht\n'.repeat(100)}))
  f.state.tasks=Array.from({length:558},(_,i)=>({
    id:'task-'+i,title:'Aufgabe '+i,desc:'# Planung\n'+('x'.repeat(64)+'\n').repeat(5),
    blocked:i<517,blockedReason:'Offen',priority:'high',status:'todo',created:stamp,updated:stamp,
    linkedNoteId:'n'+(i%25),tags:['Aktuell','Planung'],dependsOnTaskIds:i<517?['task-'+(i+1)]:[],
    subtasks:[{id:'s'+i,title:'Testen',done:false}],
  }))
  f.state.canvases=[board('large',805,794),board('b',550,535),board('c',429,418),board('d',20,18),board('e',17,16)]
  const before=structuredClone(f.state.canvases)
  let result=await f.sync()
  assert.equal(result.pending,585-12)
  assert.ok(result.retryAfterMs>0)
  assert.deepEqual(result.blocked,Array(3).fill({kind:'canvas',reason:'size'}))
  const count=f.calls.length
  assert.ok((await f.sync()).retryAfterMs>0)
  assert.equal(f.calls.length,count)
  let iterations=0
  while (result.pending||result.more) {
    assert.ok(++iterations<=55)
    f.next(Math.max(250,result.retryAfterMs))
    result=await f.sync()
  }
  assert.equal(f.rows.length,585)
  assert.equal(f.disk().sequence,585)
  assert.equal(f.disk().pending.size,0)
  assert.deepEqual(f.state.canvases,before)
  assert.equal(f.rows.filter(r=>r.kind==='canvas').length,2)
  assert.equal(f.rows.filter(r=>r.kind==='task'&&r.value.blocked).length,517)
  assert.ok(f.rows.every(r=>r.op==='put'))
  for (const {time} of f.calls) assert.ok(f.calls.filter(c=>c.time>=time && c.time<time+60000).length<240)
})

test('incompatible local metadata and malformed IDs remain private and never become tombstones',async()=>{
  const f=fixture()
  f.state.notes=[note('a')]
  await f.sync()
  f.state.notes[0].localMetadata='private'
  f.state.notes.push(note('invalid id'),note('good'))
  const result=await f.sync()
  assert.deepEqual(result.blocked,[{kind:'note',reason:'schema'},{kind:'note',reason:'id'}])
  assert.doesNotMatch(JSON.stringify(result),/private|invalid id/)
  assert.deepEqual(f.rows.map(r=>[r.op,r.id]),[['put','a'],['put','good']])
  assert.equal(f.disk().base.get('note:a').version,1)
  assert.equal(f.state.notes[0].localMetadata,'private')
})

test('oversized UTF-8 data preserve new remote edits as conflicts until locally repaired',async()=>{
  const f=fixture()
  const original=note('a')
  f.state.notes=[original]
  await f.sync()
  f.next(5000)
  original.content='ü'.repeat(17_000)
  const {id,...value}=note('a')
  f.rows.push({kind:'note',id,op:'put',seq:2,version:2,value:{...value,content:'remote'}})
  const result=await f.sync()
  assert.deepEqual(result.blocked,[{kind:'note',reason:'size'}])
  assert.deepEqual(result.conflicts,[])
  assert.equal(f.disk().conflicts.get('note:a').value.content,'remote')
  assert.equal(f.state.notes[0].content,'ü'.repeat(17_000))
  original.content='edited'
  const repaired=await f.sync()
  assert.equal(repaired.conflicts.length,1)
  assert.equal(repaired.pending,0)
  assert.equal(f.rows.length,2)
  f.next(5000)
  await f.sync({...repaired.conflicts[0],keepLocal:true})
  assert.equal(f.rows[2].value.content,'edited')
  assert.equal(f.rows[2].version,3)
})

test('old unsendable queue entries do not strand a corrected record',async()=>{
  const f=fixture()
  f.state.notes=[note('a')]
  const {id,...value}=note('a')
  const old={kind:'note',id,op:'put',key:crypto.randomUUID(),baseVersion:0,value:{...value,content:'x'.repeat(33_000)}}
  f.setDisk({cursor:'0',sequence:0,pending:new Map([['note:a',old]]),base:new Map(),conflicts:new Map()})
  await f.sync()
  assert.equal(f.rows.length,1)
  assert.equal(f.rows[0].value.content,'x')
  assert.notEqual(f.calls[0].req.body.key,old.key)
})

test('an explicit size refusal is isolated, remembered over restart and released on correction',async()=>{
  const f=fixture()
  f.state.notes=[note('rejected'),note('ok')]
  f.reject=()=>{
    delete f.reject
    return {status:400,body:{ok:false,error:{code:'invalid',reason:'entry_too_large'}}}
  }
  const first=await f.sync()
  assert.deepEqual(first.blocked,[{kind:'note',reason:'size'}])
  assert.deepEqual(f.rows.map(r=>r.id),['ok'])
  const sync=f.restart()
  assert.equal((await sync()).blocked.length,1)
  assert.equal(f.rows.length,1)
  f.state.notes[0].content='new'
  assert.equal((await sync()).blocked.length,0)
  assert.equal(f.rows[1].value.content,'new')
})

test('429 rate limit delays attempts with the exact key, while legacy full stays a quota error',async()=>{
  const f=fixture()
  f.state.notes.push(note('first'))
  f.reject=()=>({status:429,body:{ok:false,error:{code:'rate_limited',retryAfterSeconds:8}}})
  await assert.rejects(f.sync(),{code:'rate_limited',retryAfterMs:8000})
  const key=f.calls[0].req.body.key
  delete f.reject
  f.next(1000)
  await assert.rejects(f.sync(),{code:'rate_limited',retryAfterMs:7000})
  assert.equal(f.calls.length,1)
  f.next(7000)
  await f.sync()
  assert.equal(f.calls[1].req.body.key,key)
  f.reject=()=>({status:429,body:{ok:false,error:{code:'full'}}})
  await assert.rejects(f.sync(),{code:'full'})
})

test('a late throttle checkpoints earlier acknowledgements and resumes the remaining mutations only',async()=>{
  const f=fixture()
  f.state.notes=[note('a'),note('b'),note('c')]
  f.reject=request=>{
    const {id,kind,op,value}=request.body
    if(id==='a'){
      const ack={id,kind,op,version:1,seq:1}
      f.rows.push({...ack,value})
      return {status:200,body:{ok:true,item:{...ack,replayed:false}}}
    }
    return {status:429,body:{ok:false,error:{code:'rate_limited',retryAfterSeconds:3}}}
  }
  await assert.rejects(f.sync(),{code:'rate_limited',retryAfterMs:3000})
  assert.equal(f.disk().base.get('note:a').version,1)
  assert.equal(f.disk().pending.size,2)
  const key=f.calls[1].req.body.key
  delete f.reject
  f.next(3000)
  assert.equal((await f.sync()).pending,0)
  assert.equal(f.calls[2].req.body.key,key)
  assert.deepEqual(f.rows.map(row=>row.id),['a','b','c'])
})

test('repairing a currently blocked row never blindly accepts a stale conflict decision',async()=>{
  const f=fixture()
  const {id,...value}=note('same')
  f.rows.push({kind:'note',id,op:'put',seq:1,version:1,value})
  f.state.notes=[{...note(id),content:'changed'}]
  f.reject=()=>{
    delete f.reject
    return {status:409,body:{ok:false,error:{code:'conflict'}}}
  }
  const decision=(await f.sync()).conflicts[0]
  assert.ok(decision)
  f.state.notes[0].content='x'.repeat(32768)
  await assert.rejects(f.sync({...decision,keepLocal:false}),/stale/)
  assert.equal(f.state.notes[0].content.length,32768)
  assert.equal((await f.sync()).blocked.length,1)
  assert.equal(f.rows.length,1)
})
