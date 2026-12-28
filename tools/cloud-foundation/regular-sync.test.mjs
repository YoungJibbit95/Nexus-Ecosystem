import {test} from 'node:test'
import assert from 'node:assert/strict'
import { createReplica } from '../../packages/nexus-core/src/cloud/replica.ts'

const value = title => ({title, content:'test', tags:[], created:'2026-01-05T00:00:00Z', updated:'2026-01-05T00:00:00Z'})
function fixture() {
  let disk
  let live = true
  const store = {
    data:{notes:[], reminders:[], openNoteIds:[], activeNoteId:null},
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
