import test from 'node:test'
import assert from 'node:assert/strict'
import { createApplicationCommandOwner } from '../src/application/applicationCommands.ts'
import { emptyPlanningDocument } from '../src/planning/domain.ts'
import { bindManagerRuntime, managerApply, managerItems } from '../src/cloud/managerStore.ts'
import { createReplica } from '../src/cloud/replica.ts'

import { applySelection as applyBatch } from '../src/cloud/managerBatch.ts'
import { contextFor } from '../src/cloud/managerContext.ts'
import { parsePlan } from '../src/cloud/managerProtocol.ts'

const key = () => crypto.randomUUID()
const enabled = () => true
const start = '2098-04-04T10:00:00Z'
const end = '2098-04-04T11:00:00Z'
const later = '2098-04-04T12:00:00Z'
const reference = item => item.kind+':'+item.id
function fixture() {
  let snapshot = {
    planning:emptyPlanningDocument(key()),
    state:{ notes:[], codes:[], folders:[], tasks:[], reminders:[], workspaces:[], canvases:[],
      openNoteIds:[], openCodeIds:[], activeNoteId:null, activeCodeId:null, activeCanvasId:null, activeWorkspaceId:null },
  }
  const f = { current:() => snapshot }
  const owner = createApplicationCommandOwner({
    expected:() => ({ generation:snapshot.planning.generation,revision:snapshot.planning.revision }),
    id:key, isFrozen:() => false, now:() => new Date().toISOString(),
    async transaction(builder) {
      f.beforeWrite?.()
      const next = builder(snapshot)
      await f.journal?.(next)
      snapshot = next
    },
  })
  const runtime = bindManagerRuntime({ save:async () => true },owner,f.current)
  const items = () => managerItems(runtime)
  const apply = (change,before,target,unknown=false) =>
    managerApply(runtime,change,key(),before,enabled,target,unknown)
  const save = async (...args) => {
    const result = await apply(...args)
    assert.equal(result.ok,true,JSON.stringify(result))
    const row = items().find(v => v.id === result.id)
    assert.ok(row)
    return row
  }
  return Object.assign(f,{runtime,items,apply,save})
}

test('project work is journaled and all nine document types reach another replica',async () => {
  const f = fixture()
  const folder = await f.save({kind:'folder',title:'Projekt'})
  const note = await f.save({kind:'note',title:'Plan',content:'Fragen',tags:['Sprint'],target:reference(folder)},undefined,folder)
  const updated = await f.save({kind:'note',id:note.id,content:'Antwort'},note)
  const task = await f.save({kind:'task',title:'Entwurf',status:'doing',priority:'high',content:'Details',
    start:'2098-04-05',minutes:30,subtasks:['Mockup'],target:reference(updated)},undefined,updated)
  const reminder = await f.save({kind:'reminder',title:'Review',content:'Notiz',start:later,target:reference(task)},undefined,task)
  const event = await f.save({kind:'event',title:'Termin',start,end})
  const block = await f.save({kind:'block',start:end,target:reference(task)},undefined,task,true)
  const code = await f.save({kind:'code',title:'Ansicht.nexus-visual.json',lang:'json',content:'{}'})
  const board = await f.save({kind:'canvas',title:'Übersicht',content:'A',target:reference(code)},undefined,code)
  const linked = await f.save({kind:'canvas',id:board.id,content:'B',target:reference(task)},board,task)
  const collection = await f.save({kind:'collection',title:'Sprint',target:reference(linked)},undefined,linked)
  assert.deepEqual(updated.links,[reference(folder)])
  assert.deepEqual(task.links,[reference(note)])
  assert.deepEqual(task.subtasks,['[ ] Mockup'])
  assert.deepEqual(reminder.links,[reference(task)])
  assert.deepEqual(collection.links,[reference(linked)])
  assert.deepEqual(linked.links,[reference(code),reference(task)])
  assert.match(linked.content,/A\n.*B/)
  assert.equal(block.minutes,30)
  assert.equal(block.title,task.title)
  assert.equal(task.priority,'high')
  assert.equal(task.start,'2098-04-05')
  assert.equal(event.end,end)
  assert.equal(f.current().planning.revision,11)
  assert.ok(!JSON.stringify(f.current().planning.receipts).includes('Antwort'))

  // Exercise the real transport validators with a local acknowledgement stream.
  const changes = []
  const ok = item => ({ status:200,body:{ok:true,item} })
  const transport = async request => {
    if (request.method === 'GET') return ok({ changes:structuredClone(changes),cursor:'end',hasMore:false,highWater:changes.length })
    const {kind,id,op,value} = request.body
    const ack = {kind,id,op,version:1,seq:changes.length+1}
    changes.push({...ack,value})
    return ok({...ack,replayed:false})
  }
  async function sync({state,planning}) {
    const data = {...state,events:planning.events,blocks:planning.blocks}
    const run = createReplica({getState:() => data,setState:patch => Object.assign(data,patch)},
      {read:async () => undefined,write:async () => {}},transport,async () => true,enabled)
    assert.equal((await run()).pending,0)
    return data
  }
  await sync(f.current())
  assert.equal(changes.length,9)
  const pulled = await sync(fixture().current())
  assert.deepEqual(pulled.tasks,f.current().state.tasks)
  assert.deepEqual(pulled.canvases,f.current().state.canvases)
  assert.deepEqual(pulled.reminders,f.current().state.reminders)
  assert.deepEqual(pulled.blocks,f.current().planning.blocks)
  assert.deepEqual(pulled.events,f.current().planning.events)
})

test('unknown coverage requires permission and never overrides deadline, dependencies or occupied time',async () => {
  const f = fixture()
  const dep = await f.save({kind:'task',title:'Vorbereitung'})
  const task = await f.save({kind:'task',title:'Plan',target:reference(dep),start:later},undefined,dep)
  const proposal = {kind:'block',start,minutes:60,target:reference(task)}
  assert.equal((await f.apply(proposal,undefined,task,true)).code,'conflict')
  await f.save({kind:'task',id:dep.id,status:'done'},dep)
  assert.equal((await f.apply(proposal,undefined,task)).code,'unknown')
  assert.equal((await f.apply({...proposal,start:later},undefined,task,true)).code,'conflict')
  const block = await f.save(proposal,undefined,task,true)
  assert.equal((await f.apply({kind:'event',title:'Kollision',start,end})).code,'conflict')
  const moved = await f.save({kind:'block',id:block.id,start:end},block,undefined,true)
  const event = await f.save({kind:'event',title:'Termin',start,end})
  assert.equal(moved.start,end)
  assert.equal((await f.apply({kind:'event',id:event.id,start:end},event)).code,'conflict')
  await f.save({kind:'task',id:task.id,status:'done',priority:'low',subtasks:['Prüfen']},task)
  assert.equal(f.current().planning.blocks[0].state,'inactive')
  assert.equal(f.current().state.tasks[1].priority,'low')
  assert.equal(f.current().state.tasks[1].deadline,later)
  assert.equal(f.current().state.tasks[1].subtasks[0].done,false)
})

test('private preimages prevent stale, forged, cross-runtime and truncated overwrites',async () => {
  const f = fixture()
  const note = await f.save({kind:'note',title:'Original',content:'Text'})
  const edit = {kind:'note',id:note.id,content:'Ersatz'}
  assert.equal((await f.apply(edit,{...note})).code,'stale')
  assert.equal((await fixture().apply(edit,note)).code,'stale')
  const raw = f.current().state.notes[0]
  raw.privateMetadata = { token:'unrelated' }
  assert.equal((await f.apply(edit,note)).code,'stale')
  raw.content = 'Beleg data:image/png;base64,AAAA'
  const excerpt = f.items()[0]
  assert.equal(excerpt.truncated,true)
  assert.equal(excerpt.content,'Beleg ')
  assert.doesNotMatch(JSON.stringify(excerpt),/unrelated|AAAA/)
  assert.equal((await f.apply(edit,excerpt)).code,'conflict')
  const retitled = await f.save({kind:'note',id:note.id,title:'Neu'},excerpt)
  assert.deepEqual(f.current().state.notes[0].privateMetadata,raw.privateMetadata)
  assert.equal(f.current().state.notes[0].content,raw.content)
  f.current().planning.generation = key()
  assert.equal((await f.apply(edit,retitled)).code,'stale')
  assert.equal((await f.apply({kind:'task',title:'Test',target:reference(note)},undefined,retitled)).code,'stale')
})

test('cycles, unsupported fields, invalid times, unknown targets and read-only documents cannot be modified',async () => {
  const f = fixture()
  const folder = await f.save({kind:'folder',title:'Start'})
  const child = await f.save({kind:'folder',title:'Kind',target:reference(folder)},undefined,folder)
  const code = await f.save({kind:'code',title:'demo.ts',content:'export {}'})
  f.current().state.codes[0].readonly = true
  const snapshot = structuredClone(f.current())
  assert.equal((await f.apply({kind:'folder',id:folder.id,target:reference(child)},folder,child)).code,'conflict')
  assert.equal((await f.apply({kind:'code',id:code.id,content:'Text'},f.items().find(i => i.id === code.id))).code,'conflict')
  for (const change of [
    {kind:'note',title:'A',readonly:false}, {kind:'folder',title:'../test'}, {kind:'note',title:'A',content:'ü'.repeat(9000)},
    {kind:'reminder',title:'A',start:'2001-01-01T10:00:00Z'}, {kind:'task',title:'A',start:'2098-02-31'},
    {kind:'event',title:'B',start:end,end:start}, {kind:'task',title:'B',minutes:-1}, {kind:'canvas',title:'A',nodes:[]},
    {kind:'task',title:'C',target:'note:missing'}, {kind:'code',title:'demo',run:true},
  ]) assert.equal((await f.apply(change)).ok,false,JSON.stringify(change))
  assert.deepEqual(f.current(),snapshot)
})

test('revocation, journal rollback, replay and duplicate clicks cannot create extra rows',async () => {
  const f = fixture()
  const token = key()
  const write = (valid=enabled) => managerApply(f.runtime,{kind:'note',title:'Test'},token,undefined,valid)
  let live = true
  f.beforeWrite = () => { live = false }
  assert.equal((await write(() => live)).code,'inactive')
  assert.equal(f.items().length,0)
  f.journal = async () => { throw Error('disk full') }
  assert.equal((await write()).code,'storage')
  assert.equal(f.current().planning.revision,0)
  let resolve
  f.journal = () => new Promise(done => { resolve = done })
  const first = write()
  assert.equal((await write()).code,'duplicate')
  await new Promise(done => setImmediate(done))
  assert.equal(f.items().length,0)
  resolve()
  assert.equal((await first).ok,true)
  assert.equal((await write()).code,'duplicate')
  assert.equal(f.items().length,1)
})

const step = (change,before,target) => ({key:key(),change,before,target})
const followUp = task => step({kind:'reminder',title:'Farbcheck',start:later,repeat:'none',target:reference(task)},undefined,task)
const update = task => step({kind:'task',id:task.id,status:'doing',minutes:35},task)
async function select(f,steps,{selected,receipt,valid,verify}={}) {
  const results=[]
  await applyBatch({
    access:{linked:{runtime:f.runtime}}, permit:{valid:valid??enabled,verify:verify??(async()=>true)},
    steps,selected:selected??steps.map(enabled),allowUnknown:steps.map(()=>false),active:enabled,
    receipt:(index,result)=>{results[index]=result;receipt?.(index,result)},
  })
  return results
}

test('B79 task edit and linked reminder use the same reviewed plan and two durable receipts',async()=>{
  const f=fixture()
  const task=await f.save({kind:'task',title:'Farbprobe',priority:'high',minutes:20})
  const context=contextFor(f.items(),{coverage:'details',kind:'task',query:'Farbprobe'})
  const plan=parsePlan(JSON.stringify({answer:'Plan',changes:[
    {kind:'task',ref:'r1',status:'doing',minutes:35},
    {kind:'reminder',title:'Farbcheck',target:'r1',start:later,repeat:'none'},
  ]}),context)
  let checks=0
  const result=await select(f,plan.steps,{verify:async()=>{checks++;return true}})
  assert.equal(checks,2)
  assert.deepEqual(result.map(r=>r.state),['saved','saved'])
  assert.deepEqual(result[0],{state:'saved',id:task.id})
  assert.equal(f.current().state.tasks[0].durationMinutes,35)
  assert.equal(f.current().state.tasks[0].status,'doing')
  assert.equal(f.current().state.reminders[0].linkedTaskId,task.id)
  assert.equal(f.current().state.reminders[0].id,result[1].id)
  assert.equal(f.current().planning.revision,3)
  assert.equal((await select(f,plan.steps))[0].state,'error')
  assert.equal(f.current().state.reminders.length,1)
  assert.equal((await select(f,[followUp(task)]))[0].state,'error')
})

test('only approved successors for the exact reviewed object are used for later edits and links',async()=>{
  const f=fixture()
  const task=await f.save({kind:'task',title:'Erster Stand'})
  const alternate=f.items()[0]
  const result=await select(f,[
    update(task),step({kind:'task',id:task.id,priority:'high'},task),followUp(task),followUp(alternate),
  ])
  assert.deepEqual(result.map(r=>r.state),['saved','saved','saved','error'])
  assert.match(result[3].message,/Original wurde geändert/)
  assert.equal(f.current().state.tasks[0].durationMinutes,35)
  assert.equal(f.current().state.tasks[0].priority,'high')
  assert.equal(f.current().state.reminders.length,1)
  assert.equal(task.title,'Erster Stand')
  assert.equal(task.status,'todo')
})

test('metadata changed after the first commit cannot be endorsed by a second write or link',async()=>{
  for (const edit of [false,true]) {
    const f=fixture()
    const task=await f.save({kind:'task',title:'Plan'})
    const next=edit ? step({kind:'task',id:task.id,priority:'high'},task) : followUp(task)
    const result=await select(f,[update(task),next,step({kind:'note',title:'Nicht senden'})],{
      receipt(index){if(index===0) f.current().state.tasks[0].metadata={revision:'other-device'}},
    })
    assert.deepEqual(result.map(r=>r.state),['saved','error'])
    assert.match(result[1].message,/Original wurde geändert/)
    assert.equal(f.current().state.tasks[0].metadata.revision,'other-device')
    assert.equal(f.current().state.tasks[0].priority,'mid')
    assert.equal(f.current().state.reminders.length,0)
    assert.equal(f.current().state.notes.length,0)
  }
})

test('new entries are linked only at their own acknowledged revision, even if changed before the receipt',async()=>{
  for(const changed of [false,true]){
    const f=fixture()
    const first=step({kind:'task',title:'Neu'})
    const second={...step({kind:'reminder',title:'Prüfen',start:later}),dependsOn:0}
    if(changed) f.journal=async next=>{next.state.tasks[0].title='Änderung eines anderen Geräts'}
    const result=await select(f,[first,second])
    assert.equal(result[0].state,'saved')
    assert.equal(result[1].state,changed?'error':'saved')
    assert.equal(f.current().state.reminders.length,changed?0:1)
    if(!changed) assert.equal(f.current().state.reminders[0].linkedTaskId,result[0].id)
  }
})

test('permission loss and replacement of a workspace stop a batch after its last approved write',async()=>{
  for (const issue of ['permit','verify','generation','tamper']) {
    const f=fixture()
    const task=await f.save({kind:'task',title:'Plan'})
    let first=true
    const result=await select(f,[update(task),followUp(task)],{
      valid:()=>issue!=='permit'||first, verify:async()=>issue!=='verify'||first,
      receipt(index){
        if(index!==0)return
        first=false
        if(issue==='generation') f.current().planning.generation=key()
        if(issue==='tamper') task.title='Geänderte Vorschau'
      },
    })
    assert.deepEqual(result.map(r=>r.state),['saved','error'])
    assert.equal(f.current().state.reminders.length,0)
  }
})

test('a renamed excerpt and a newly redacted postimage remain protected from whole-text replacement',async()=>{
  for (const cropped of [false,true]) {
    const f=fixture()
    const media='Anhang data:image/png;base64,AAAA'
    const note=await f.save({kind:'note',title:'Start',content:cropped?media:'Text'})
    const first=step({kind:'note',id:note.id,...(cropped?{title:'Neu'}:{content:media})},note)
    const replace=step({kind:'note',id:note.id,content:'Ersatz'},note)
    const result=await select(f,[first,replace])
    assert.deepEqual(result.map(r=>r.state),['saved','error'])
    assert.equal(f.current().state.notes[0].content,media)
  }
})

test('unrelated creates cannot jump to a replacement generation or runtime mid-selection',async()=>{
  for (const reset of ['generation','binding','runtime']) {
    const f=fixture(), other=fixture()
    const linked={runtime:f.runtime}
    const results=[]
    let replacementAccessed=false
    await applyBatch({
      access:{linked}, permit:{valid:enabled,verify:async()=>true},
      selected:[true,true],allowUnknown:[false,false],active:enabled,
      steps:[step({kind:'note',title:'Erste'}),step({kind:'note',title:'Zweite'})],
      receipt(index,result){
        results.push(result.state)
        if(index!==0)return
        if(reset==='generation')f.current().planning.generation=key()
        if(reset==='runtime')linked.runtime=other.runtime
        if(reset==='binding')bindManagerRuntime(f.runtime,{
          expected:()=>{replacementAccessed=true;throw Error('replacement owner accessed')},
        },other.current)
      },
    })
    assert.deepEqual(results,['saved','error'])
    assert.equal(replacementAccessed,false)
    assert.equal(f.current().state.notes.length,1)
    assert.equal(other.current().state.notes.length,0)
  }
})
