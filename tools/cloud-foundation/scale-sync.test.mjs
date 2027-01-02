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
    if (f.reject) {
      const denied=f.reject(r)
      if (denied) return denied
    }
    if (r.method==='POST') {
      const {id,op,kind,value,baseVersion}=r.body
      const ack={kind,id,op,version:baseVersion+1,seq:rows.length+1}
      rows.push(op==='put' ? {...ack,value} : ack)
      return ok({...ack,replayed:false})
    }
    const p=new URLSearchParams(r.path.split('?')[1])
    const offset=Number(p.get('cursor'))
    const changes=rows.slice(offset,offset+(f.short ? 1 : Number(p.get('limit'))))
    const cursor=String(offset+changes.length)
    return ok({cursor,...(f.large ? {noteBytes:2097152} : {}),...(f.boards ? {canvasBytes:1048576} : {}),
      ...(f.short && Number(cursor)<rows.length ? {byteLimited:true} : {}),changes:structuredClone(changes),hasMore:Number(cursor)<rows.length,highWater:rows.length})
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
  assert.ok(result.blocked.every(row=>row.measure?.used>row.measure?.limit))
  assert.deepEqual(result.blocked.map(({measure,...row})=>row),[1,2,3].map(position=>({kind:'canvas',reason:'size',position})))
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
  assert.deepEqual(result.blocked,[{kind:'note',reason:'schema',position:1},{kind:'note',reason:'id',position:2}])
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
  assert.deepEqual(result.blocked,[{kind:'note',reason:'size',position:1,
    measure:{unit:'bytes',used:Buffer.byteLength(JSON.stringify({...value,content:original.content})),limit:32768}}])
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
  const bytes = Buffer.byteLength(JSON.stringify(f.calls[0].req.body.value))
  assert.deepEqual(first.blocked,[{kind:'note',reason:'size',position:1,refusedBytes:bytes}])
  assert.deepEqual(f.rows.map(r=>r.id),['ok'])
  const sync=f.restart()
  assert.deepEqual((await sync()).blocked,first.blocked)
  assert.equal(f.rows.length,1)
  // A new local format error takes precedence over a stale size refusal.
  f.state.notes[0].extraField='Private'
  assert.deepEqual((await sync()).blocked,[{kind:'note',reason:'schema',position:1}])
  delete f.state.notes[0].extraField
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

const full={status:429,body:{ok:false,error:{code:'full'}}}
function received(f,id,content='remote',version=1) {
  const {id:_,...fields}=note(id)
  f.rows.push({kind:'note',op:'put',id,seq:f.rows.length+1,version,value:{...fields,content}})
}

test('quota pauses only writes across pages and restarts, then resumes with the same idempotent key',async()=>{
  const f=fixture()
  f.state.notes=[note('local')]
  for (let n=0;n<215;n++) received(f,'note'+n)
  f.reject=r=>r.method==='POST'?full:undefined
  const first=await f.sync()
  assert.equal(first.quotaFull,true)
  assert.equal(first.pending,1)
  assert.equal(first.uploaded,0)
  assert.equal(first.lastUpload,undefined)
  assert.equal(first.downloaded,200)
  assert.equal(first.highWater,215)
  assert.equal(first.sequence,200)
  assert.equal(first.more,true)
  assert.equal(f.state.notes.length,201)
  const job=structuredClone(f.calls[0].req.body)
  assert.deepEqual(f.disk().pending.get('note:local'),job)
  const sync=f.restart()
  const second=await sync()
  assert.equal(second.downloaded,15)
  assert.equal(second.remoteCount,215)
  assert.equal(second.more,false)
  assert.equal(second.quotaFull,true)
  received(f,'last')
  const later=await sync()
  assert.equal(later.downloaded,1)
  assert.equal(later.sequence,216)
  assert.equal(f.calls.filter(c=>c.req.method==='POST').length,1)
  assert.deepEqual(f.disk().pending.get('note:local'),job)
  delete f.reject
  const done=await sync.retryUpload()
  assert.equal(done.quotaFull,false)
  assert.equal(done.pending,0)
  assert.equal(done.uploaded,1)
  assert.equal(done.downloaded,0)
  assert.equal(done.remoteCount,217)
  assert.equal(done.lastUpload,10_000)
  assert.deepEqual(f.calls.filter(c=>c.req.method==='POST').map(c=>c.req.body),[job,job])
  const restored=await f.restart()()
  assert.equal(restored.lastUpload,done.lastUpload)
  assert.equal(restored.uploaded,0)
  assert.equal(f.rows.filter(r=>r.id==='local').length,1)
})

test('quota after a partial upload retains later edits, read errors and the server retry delay',async()=>{
  const f=fixture()
  f.state.notes=[note('a'),note('b')]
  received(f,'x')
  f.reject=r=>{
    if(r.method==='GET')throw Error('offline')
    if(r.body.id==='b')return full
  }
  await assert.rejects(f.sync(),{code:'transport'})
  assert.equal(f.disk().sequence,0)
  assert.equal(f.disk().quotaFull,true)
  assert.equal(f.disk().base.get('note:a').version,1)
  const job=structuredClone(f.disk().pending.get('note:b'))
  f.state.notes[1].content='new edit'
  const sync=f.restart()
  f.reject=()=>({status:429,body:{ok:false,error:{code:'rate_limited',retryAfterSeconds:8}}})
  await assert.rejects(sync(),{code:'rate_limited',retryAfterMs:8000})
  assert.equal(f.calls.at(-1).req.method,'GET')
  f.next(1000)
  delete f.reject
  await assert.rejects(sync.retryUpload(),{code:'rate_limited',retryAfterMs:7000})
  f.next(7000)
  const result=await sync()
  assert.equal(result.quotaFull,true)
  assert.equal(result.downloaded,1)
  assert.deepEqual(f.disk().pending.get('note:b'),job)
  const sent=await sync.retryUpload()
  assert.equal(sent.pending,1)
  assert.equal(f.rows.at(-1).value.content,job.value.content)
  assert.equal(f.disk().pending.get('note:b').value.content,'new edit')
  assert.notEqual(f.disk().pending.get('note:b').key,job.key)
  f.next(5000)
  await sync()
  assert.equal(f.rows.at(-1).value.content,'new edit')
  assert.equal(f.rows.at(-1).version,2)
})

test('quota never authorizes overwriting a divergent record or silently choosing the cloud version',async()=>{
  const f=fixture()
  f.state.notes=[note('both')]
  received(f,'both')
  received(f,'independent')
  f.reject=r=>r.method==='POST'?full:undefined
  const result=await f.sync()
  assert.equal(result.conflicts.length,1)
  assert.equal(result.remoteCount,2)
  assert.equal(result.downloaded,1)
  assert.equal(f.state.notes.find(row=>row.id==='both').content,'x')
  const job=structuredClone(f.disk().pending.get('note:both'))
  delete f.reject
  await f.sync.retryUpload()
  assert.deepEqual(f.disk().pending.get('note:both'),job)
  assert.equal(f.calls.filter(c=>c.req.method==='POST').length,1)
})

test('missing, numeric and empty identities stay local; valid uploads and downloads still work',async()=>{
  const f=fixture()
  const {id,...missing}=note('private')
  const broken=[missing,{...missing,id:42},{...missing,id:''},null]
  f.state.notes=[...broken,note('good')]
  received(f,'remote')
  const result=await f.sync()
  assert.deepEqual(result.blocked,[2,3,4,5].map(position=>({kind:'note',reason:'id',position})))
  assert.equal(result.pending,0)
  assert.equal(result.uploaded,1)
  assert.equal(result.downloaded,1)
  assert.deepEqual(f.state.notes.slice(1,5),broken)
  assert.equal(f.state.notes[0].id,'remote')
  assert.deepEqual(f.calls.filter(c=>c.req.method==='POST').map(c=>c.req.body.id),['good'])
  assert.deepEqual([...f.disk().base.keys()].sort(),['note:good','note:remote'])
  assert.equal(JSON.stringify(result).includes('Plan'),false)
})

test('lost identity cannot produce a tombstone, even over restart or reassignment',async()=>{
  const f=fixture()
  f.state.notes=[note('tracked')]
  await f.sync()
  delete f.state.notes[0].id
  received(f,'remote')
  const sync=f.restart()
  assert.equal((await sync()).blocked.length,1)
  assert.equal(f.disk().pending.size,0)
  assert.equal(f.disk().unassigned.has('note:tracked'),true)
  f.state.notes.find(item=>!item.id).id='repaired'
  const result=await f.restart()()
  assert.equal(result.blocked.length,0)
  assert.equal(result.conflicts[0].key,'note:tracked')
  assert.equal(f.rows.some(r=>r.op==='delete'),false)
  assert.equal(f.rows.at(-1).id,'repaired')
})

test('an old pending deletion cannot be sent when an unassigned record might be its source',async()=>{
  const f=fixture()
  f.state.notes=[note('a')]
  await f.sync()
  f.state.notes=[]
  f.reject=r=>r.method==='POST'?full:undefined
  await f.sync()
  const stale=structuredClone(f.disk().pending.get('note:a'))
  assert.equal(stale.op,'delete')
  delete f.reject
  const {id,...missing}=note('a')
  f.state.notes=[missing]
  const count=f.calls.length
  const sync=f.restart()
  await sync.retryUpload()
  assert.deepEqual(f.disk().pending.get('note:a'),stale)
  assert.ok(f.calls.slice(count).every(c=>c.req.method==='GET'))
  assert.deepEqual(f.state.notes,[missing])
  missing.id='a'
  const repaired=await f.restart().retryUpload()
  assert.equal(repaired.conflicts[0].key,'note:a')
  assert.ok(f.calls.slice(count).every(c=>c.req.method==='GET'))
  assert.deepEqual(f.disk().pending.get('note:a'),stale)
})

test('transfer breakdown counts active remote identities per kind, including conflicts, not edits or tombstones', async () => {
  const f=fixture()
  assert.deepEqual((await f.sync()).remoteByKind,{})
  const {id,...value}=note('same')
  const {id:canvasId,...canvas}=board(id,2,1)
  f.rows.push({kind:'note',id,op:'put',seq:1,version:1,value},
    {kind:'canvas',id:canvasId,op:'put',seq:2,version:1,value:canvas},
    {kind:'note',id,op:'put',seq:3,version:2,value:{...value,title:'Version 2'}},
    {kind:'note',id:'trash',op:'put',seq:4,version:1,value},
    {kind:'note',id:'trash',op:'delete',seq:5,version:2})
  f.next(8000)
  const first=await f.sync()
  assert.deepEqual(first.remoteByKind,{note:1,canvas:1})
  assert.equal(first.remoteCount,2)
  f.state.notes[0].content='local'
  f.rows.push({kind:'note',id,op:'delete',seq:6,version:3})
  f.reject=r=>r.method==='POST'?full:undefined
  const blocked=await f.restart()()
  assert.equal(blocked.conflicts.length,1)
  assert.deepEqual(blocked.remoteByKind,{canvas:1})
  assert.equal(blocked.remoteCount,1)
  assert.equal(f.state.notes[0].content,'local')
  assert.deepEqual((await f.restart()()).remoteByKind,{canvas:1})
})

// #554. Compare the Windows producer with a fixed wire sample, then import those
// rows on the target platform with separate checkpoints and no shared objects.
test('#554 synthetic Windows journal imports on a fresh replica and survives reopening', async () => {
  const source = fixture()
  source.state.notes = [{...note('n554'), title:'Übergabe', content:'Absatz eins\r\nZwei ✨'}]
  source.state.tasks = [{id:'t554',title:'Gegenlesen',desc:'',linkedNoteId:'n554',status:'todo',
    priority:'high',tags:[],subtasks:[],created:stamp,updated:stamp}]
  source.state.canvases = [board('c554',2,1)]
  const sent = await source.sync()
  assert.equal(sent.pending,0)
  assert.deepEqual(sent.blocked,[])
  const rows = JSON.parse(JSON.stringify(source.rows))
  // Captured on Windows with the synthetic source above. No auth or device data.
  const windowsJournal = [
    {kind:'note',id:'n554',op:'put',version:1,seq:1,value:{
      title:'Übergabe',
      content:'Absatz eins\r\nZwei ✨',
      tags:[],
      created:stamp, updated:stamp
    }},
    {kind:'task',id:'t554',op:'put',version:1,seq:2,value:{
      title:'Gegenlesen',
      desc:'',
      status:'todo',
      priority:'high',
      tags:[],
      subtasks:[],
      created:stamp, updated:stamp,
      linkedNoteId:'n554'
    }},
    {kind:'canvas',id:'c554',op:'put',version:1,seq:3,value:{
      connections:[{fromId:'0',id:'c0',toId:'1'}],
      created:stamp,
      name:'Canvas',
      nodes:[
        {content:'# Idee',height:80,id:'0',title:'Text',type:'text',width:160,x:0,y:1},
        {content:'# Idee',height:80,id:'1',title:'Text',type:'text',width:160,x:15,y:1},
      ],
      updated:stamp
    }},
  ]
  assert.deepEqual(rows,windowsJournal)

  const target = fixture()
  target.rows.push(...structuredClone(windowsJournal))
  const imported = await target.sync()
  assert.deepEqual(imported.remoteByKind,{note:1,task:1,canvas:1})
  assert.equal(imported.sequence,3)
  assert.equal(imported.more,false)
  assert.equal(imported.pending,0)
  assert.equal((await target.restart()()).remoteCount,3)
  for (const kind of ['notes','tasks','canvases']) {
    assert.deepEqual(target.state[kind].map(row=>row.id),source.state[kind].map(row=>row.id))
  }
  assert.equal(target.state.notes[0].content,source.state.notes[0].content)
  assert.equal(target.state.tasks[0].linkedNoteId,'n554')
  assert.deepEqual(target.state.canvases[0].connections,source.state.canvases[0].connections)
  assert.deepEqual(target.state.canvases[0].nodes,source.state.canvases[0].nodes)
  assert.equal(target.calls.some(({req})=>req.method==='POST'),false)
})

test('a resumed download distinguishes a partial import from an empty project', async () => {
  const f=fixture()
  for (let n=0;n<207;n++) received(f,'transfer'+n)
  const partial=await f.sync()
  assert.equal(partial.more,true)
  assert.equal(partial.sequence,200)
  assert.deepEqual(partial.remoteByKind,{note:200})
  const complete=await f.restart()()
  assert.equal(complete.more,false)
  assert.deepEqual(complete.remoteByKind,{note:207})
  assert.equal(complete.remoteCount,207)
  assert.equal(f.state.notes.length,207)
  assert.equal(f.calls.some(c=>c.req.method==='POST'),false)
})

test('24 large UTF-8 notes negotiate first, drain across slices and restore without truncation',async()=>{
  const f=fixture()
  f.state.notes=Array.from({length:24},(_,i)=>({...note('n'+i),content:'über die Cloud 🌱'.repeat(2500)+i}))
  f.large=true
  let result=await f.sync()
  assert.equal(f.calls[0].req.method,'GET')
  for(let n=0;n<8 && (result.pending||result.more);n++) {
    f.next(5000)
    result=await f.sync()
  }
  assert.equal(f.rows.length,24)
  assert.equal(result.blocked.length,0)
  const target=fixture()
  target.large=true
  target.short=true
  target.rows.push(...f.rows)
  for(let i=0;i<8;i++){
    const r=await target.sync()
    target.next(5000)
    if(!r.more)break
  }
  assert.equal(target.disk().sequence,24)
  assert.equal(target.state.notes.length,24)
  for (const n of f.state.notes) assert.ok(target.state.notes.find(v=>v.id===n.id)?.content===n.content)
  assert.equal(target.calls.some(c=>c.req.method==='POST'),false)
})

test('the extended limit applies only to note text with a negotiated capability',async()=>{
  const f=fixture()
  f.large=true
  await f.sync()
  f.state.notes=[{...note('title'),title:'y'.repeat(33000)},{...note('huge'),content:'ü'.repeat(1048576)}]
  f.state.canvases=[board('c',550,535)]
  const r=await f.sync()
  assert.equal(r.blocked.length,3)
  assert.equal(f.rows.length,0)
  const old=fixture()
  old.state.notes=[{...note('n'),content:'abc'.repeat(12000)}]
  assert.equal((await old.sync()).blocked.length,1)
  assert.equal(old.rows.length,0)
})

test('canvas negotiation is independent of notes, bounded and preserved across a restart',async()=>{
  const f=fixture()
  f.large=true
  f.state.canvases=[board('a',805,794),board('b',535,529),board('c',465,452)]
  const huge=board('big',2,1)
  huge.nodes[0].content='ü'.repeat(524288)
  f.state.canvases.push(huge)
  assert.equal((await f.sync()).blocked.length,4)
  assert.equal(f.rows.length,0)
  f.boards=true
  for(let i=0;i<4;i++){ f.next(8000); await f.sync() }
  assert.equal(f.rows.length,3)
  assert.equal((await f.restart()()).blocked.length,1)
  const target=fixture()
  target.boards=target.large=true
  target.rows.push(...f.rows)
  await target.sync()
  assert.deepEqual(target.state.canvases.map(c=>c.nodes.length).sort(),[465,535,805])
  assert.equal(target.calls.some(c=>c.req.method==='POST'),false)
})

test('a remote image blocks only that board and identifies the card without exposing the URL',async()=>{
  const f=fixture()
  f.large=f.boards=true
  const draft=board('bad',3,2)
  const image=draft.nodes[1]
  image.type='image'
  image.content='https://example.org/private.png'
  f.state.canvases.push(draft,board('ok',2,1))
  const result=await f.sync()
  assert.deepEqual(result.blocked,[{kind:'canvas',reason:'schema',position:1,imagePosition:2}])
  assert.deepEqual(f.rows.map(row=>row.id),['ok'])
  assert.doesNotMatch(JSON.stringify([result,f.calls,f.disk()]),/private\.png/)
  draft.nodes[0].content='Updated while blocked'
  image.content='data:image/png;base64,QQ=='
  f.next(60000)
  assert.deepEqual((await f.sync()).blocked,[])
  assert.equal(f.rows.at(-1).value.nodes[0].content,'Updated while blocked')
})

test('live Main board, handoff and reopening agree on project columns and owners without echo writes',async()=>{
  const {planningNodes,layoutNodes}=await import('../../Nexus Mobile/src/views/canvas/boardModel.ts')
  const {projectCanvasPlanning}=await import('../../packages/nexus-core/src/canvas/planningCompatibility.ts')
  const f=fixture()
  f.large=f.boards=true
  const {id,...value}=board('projects',3,0)
  Object.assign(value.nodes[0],{type:'project',status:'doing',owner:'Alice',effort:3})
  Object.assign(value.nodes[1],{type:'project',status:'done',owner:'Bob'})
  Object.assign(value.nodes[2],{type:'project',status:'doing',pm:{status:'review',owner:'Chris'}})
  f.rows.push({kind:'canvas',id,version:1,op:'put',seq:1,value})
  assert.equal((await f.sync()).downloaded,1)
  const expected=projectCanvasPlanning([value],'mobile')[0].nodes
  for (const raw of [f.state.canvases[0].nodes,structuredClone(expected)]) {
    const cards=planningNodes(raw)
    assert.deepEqual(cards.map(n=>n.pm.owner),['Alice','Bob','Chris'])
    assert.equal(cards[0].pm.estimate,3)
    assert.deepEqual(cards.map(n=>n.pm.status),['doing','done','review'])
    const layout=layoutNodes(raw,'board')
    assert.notEqual(layout[0].x,layout[1].x)
    assert.deepEqual(layout.map(n=>n.x),layoutNodes(expected,'board').map(n=>n.x))
  }
  assert.equal(f.state.canvases[0].nodes[0].pm,undefined)
  f.next(60000)
  assert.equal((await f.restart()()).uploaded,0)
  assert.equal(f.rows.length,1)
})

test('byte quota leaves smaller independent writes and free deletes runnable without replaying the refused edit', async()=>{
  for (const [reason,limit] of [['workspace_bytes',268435456],['account_bytes',1073741824]]) {
    const f=fixture()
    f.state.notes=[note('obsolete')]
    await f.sync()
    f.next(8000)
    const large={...note('large'),content:'ö'.repeat(1024)}
    f.state.notes=[large,note('small'),{...note('linked'),backlinks:['large']}]
    let remaining=1024
    f.reject=r=>{
      if (r.method!=='POST') return
      const added=r.body.op==='put' ? Buffer.byteLength(JSON.stringify(r.body.value)) : 0
      if (added>remaining) return {status:429,body:{ok:false,error:{code:'full',reason,added,limit,extra:'private'}}}
      remaining-=added
    }
    const result=await f.sync()
    assert.equal(result.quotaFull,true)
    assert.equal(result.uploaded,2)
    assert.equal(result.pending,2)
    assert.deepEqual(f.rows.slice(1).map(r=>[r.id,r.op]),[['small','put'],['obsolete','delete']])
    const job=structuredClone(f.disk().pending.get('note:large'))
    assert.deepEqual(result.quota,{reason,added:Buffer.byteLength(JSON.stringify(job.value)),limit,kind:'note',position:1})
    assert.equal(f.sync.localLabel('note',1),'Plan')
    const reboot=f.restart()
    f.state.notes.push(note('newer'))
    const second=await reboot()
    assert.equal(second.uploaded,1)
    assert.equal(second.quotaFull,true)
    assert.equal(f.rows.at(-1).id,'newer')
    assert.deepEqual(f.disk().pending.get('note:large'),job)
    assert.equal(f.calls.filter(c=>c.req.body?.id==='large').length,1)
    assert.equal(f.calls.filter(c=>c.req.body?.id==='linked').length,0)
    delete f.reject
    f.next(10000)
    const done=await reboot.retryUpload()
    assert.equal(done.pending,0)
    assert.equal(done.quotaFull,false)
    assert.equal(done.quota,undefined)
    assert.deepEqual(f.calls.filter(c=>c.req.body?.id==='large').at(-1).req.body,job)
  }
})
test('unverified and count limits never authorize passing a refused write',async()=>{
  for(const detail of [{reason:'workspace_changes',limit:10000,added:1},{reason:'account_bytes',limit:1,added:88},{}]){
    const f=fixture()
    f.state.notes=[{...note('large'),content:'x'.repeat(1200)},note('small')]
    f.reject=r=>r.method==='POST'?{status:429,body:{ok:false,error:{code:'full',...detail}}}:undefined
    const result=await f.sync()
    assert.equal(result.quota?.reason,detail.limit===10000?'workspace_changes':undefined)
    await f.restart()()
    assert.equal(f.calls.filter(c=>c.req.method==='POST').length,1)
    assert.equal(f.rows.length,0)
  }
})
test('recover after editing the blocked value, keep labels scoped to the unchanged position',async()=>{
  const f=fixture()
  f.large=true
  f.state.notes=[{...note('original'),title:'Private',content:'ö'.repeat(1048576)},note('ok')]
  const result=await f.sync()
  assert.equal(result.blocked[0].measure.limit,2097152)
  assert.equal(result.blocked[0].measure.unit,'bytes')
  assert.equal(f.sync.localLabel('note',1),'Private')
  assert.ok(!JSON.stringify(result).includes('Private'))
  f.state.notes.reverse()
  assert.equal(f.sync.localLabel('note',1),undefined)
  f.state.notes[1].content='ok'
  f.next(5000)
  assert.equal((await f.sync()).blocked.length,0)
  assert.equal(f.rows.length,2)
})

test('journal counts, refused bytes and a local note limit remain separate in the same transfer',async()=>{
  for (const [reason,limit] of [['workspace_changes',10000],['workspace_bytes',268435456],['account_bytes',1073741824]]) {
    const f=fixture()
    f.large=true
    const a={...note('private-id'),title:'Private title',content:'ö'.repeat(1048576)}
    const b={...note('refused-id'),title:'Refused title',content:'ü'.repeat(128)}
    const {id,...fields}=a
    f.state.notes=[a,b]
    f.reject=req=>req.method==='POST' ? {status:429,body:{ok:false,error:{code:'full',reason,limit,
      added:reason==='workspace_changes'?1:Buffer.byteLength(JSON.stringify(req.body.value)),other:'Private title'}}} : undefined
    const result=await f.sync()
    assert.equal(result.pending,1)
    assert.equal(result.quota.reason,reason)
    assert.equal(result.quota.position,2)
    assert.equal(result.quota.added,reason==='workspace_changes'?1:Buffer.byteLength(JSON.stringify(f.calls[0].req.body.value)))
    assert.equal(f.sync.localLabel('note',2),'Refused title')
    assert.equal(f.sync.localLabel('note',1),'Private title')
    assert.deepEqual(result.blocked,[{kind:'note',reason:'size',position:1,
      measure:{unit:'bytes',used:Buffer.byteLength(JSON.stringify(fields)),limit:2097152}}])
    assert.doesNotMatch(JSON.stringify(result),/refused-id|private-id|title|öö|üü/i)
    f.state.notes.reverse()
    assert.equal(f.sync.localLabel('note',1),undefined)
    assert.equal(f.sync.localLabel('note',2),undefined)
  }
})
