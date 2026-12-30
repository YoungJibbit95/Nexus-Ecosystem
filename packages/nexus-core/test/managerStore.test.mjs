import test from 'node:test'
import assert from 'node:assert/strict'
import { createApplicationCommandOwner } from '../src/application/applicationCommands.ts'
import { emptyPlanningDocument } from '../src/planning/domain.ts'
import { bindManagerRuntime, managerApply, managerItems } from '../src/cloud/managerStore.ts'
import { createReplica } from '../src/cloud/replica.ts'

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
