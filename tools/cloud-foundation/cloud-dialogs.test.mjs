import test from 'node:test'
import assert from 'node:assert/strict'
import { connectionOverview } from '../../packages/nexus-core/src/cloud/connectionOverview.ts'
import { confirmWorkspaceSwitch } from '../../packages/nexus-core/src/cloud/workspaceSwitch.ts'
import { wholeWorkspaceRequest } from '../../packages/nexus-core/src/cloud/betaAccount.ts'

const now = 100
const full = { ...wholeWorkspaceRequest(), id:'original', status:'connected', expiresAt:new Date(200).toISOString() }
const read = { ...full, id:'recent', scopes:['notes:read'] }
const request = { id:read.id, collaborate:true }

test('#593 a new grant reports its own effective rights, independent of order and earlier grants', () => {
  for (const items of [[full, read], [read, full]]) {
    const current = connectionOverview(items, request, now)
    assert.match(current.label, /Nur lesen/)
    assert.doesNotMatch(current.label, /Alle vier|bereit/i)
    assert.equal(current.reduced, true)
    assert.equal(current.hasFull, true)
    assert.equal(connectionOverview(items, undefined, now).label, '2 Freigaben · 1 nur lesend')
  }
  assert.equal(connectionOverview([read], undefined, now).label, 'Workspace · Nur lesen')
  assert.equal(connectionOverview([read], {...request, collaborate:false}, now).reduced, false)
  assert.equal(connectionOverview([read], undefined, now).limited, true)
})

test('#593 only the exact full scope set represents full collaboration', () => {
  const extra = ['notes:create', 'notes:write', 'planning:propose']
  for (let mask=0; mask<8; mask++) {
    const scopes = ['notes:read', ...extra.filter((_,i)=>mask & (1<<i))]
    const result = connectionOverview([{...read,scopes}], request, now)
    assert.equal(result.reduced, mask!==7)
    assert.equal(result.hasFull, mask===7)
    assert.equal(result.label.includes('Notizen erstellen'), mask!==7 && !!(mask&1))
    assert.equal(result.label.includes('Notizen bearbeiten'), mask!==7 && !!(mask&2))
    assert.equal(result.label.includes('Planung vorschlagen'), mask!==7 && !!(mask&4))
    assert.equal(result.label.includes('Alle vier Rechte'), mask===7)
  }
  for(const scopes of [[],['notes:read','notes:read'],['notes:write'],['notes:read','invalid']]) {
    const bad=connectionOverview([{...read,scopes}],request,now)
    assert.match(bad.label,/Rechte prüfen/)
    assert.equal(bad.hasFull,false)
  }
  const note=connectionOverview([{...read,workspaceWide:false}], undefined, now)
  assert.doesNotMatch(note.label,/Workspace/)
  assert.equal(note.limited,false)
})

test('#593 no success for pending, expired, missing or malformed grants beside a live one', () => {
  for (const [other,label] of [
    [{...read,status:'pending'},/ausstehend/],
    [{...read,expiresAt:new Date(now).toISOString()},/abgelaufen/],
    [{...read,expiresAt:'invalid'},/abgelaufen/],
    [undefined,/nicht mehr aktiv/],
  ]) {
    const current=connectionOverview(other ? [full,other] : [full], request, now)
    assert.match(current.label,label)
    assert.equal(current.reduced,false)
    assert.equal(current.limited,false)
  }
  assert.match(connectionOverview([{...read,status:'pending'}],undefined,now).label,/ausstehend/)
  assert.equal(connectionOverview([read],undefined,200).connected,false)
})

function fixture() {
  const events=[]
  const linked={signal:new AbortController().signal}
  const session={client:'mobile',isLinked:value=>value===linked,exit:reason=>events.push(reason)}
  const storage={setItem:(key,value)=>events.push([key,value])}
  return {events,args:{linked,session,busy:false,project:true,hint:'synthetic-scope',storage}}
}

test('#592 confirmation preserves the project binding and only selects the current scoped picker', () => {
  const {events,args}=fixture()
  assert.equal(confirmWorkspaceSwitch(args),undefined)
  assert.deepEqual(events,[['nx-pick-cloud','synthetic-scope'],'switch'])
  events.length=0
  confirmWorkspaceSwitch({...args,project:false})
  assert.deepEqual(events,['switch'])
})

test('#592 recheck busy, session, platform and storage after the user opened the dialog', async () => {
  const {events,args}=fixture()
  const {workspaceOperation}=await import('../../packages/nexus-core/src/storage/workspaceOperation.ts')
  await workspaceOperation.run(async()=>assert.match(confirmWorkspaceSwitch(args),/arbeitet/))
  for (const change of [{busy:true},{linked:{}},{hint:''},{session:{...args.session,client:'main'}},
    {storage:{setItem(){throw Error('locked')}}}]) {
    assert.ok(confirmWorkspaceSwitch({...args,...change}))
    assert.deepEqual(events,[])
  }
})

test('a second decision closes a stale proposal but a transport failure stays retryable', async () => {
  const { decideReview } = await import('../../packages/nexus-core/src/cloud/betaAccount.ts')
  const input={ account:'A', workspace:'W', connectionId:'link', requestId:'task-1', decision:'accept' }
  const writes=[]
  let requests=0
  const native={connections: async request=>{
    requests++
    assert.deepEqual(request,input)
    if(writes.includes(request.requestId))throw Error('missing')
    writes.push(request.requestId)
    return {items:[]}
  }}
  assert.equal(await decideReview(native,input),'recorded')
  assert.equal(await decideReview(native,input),'closed')
  assert.equal(requests,2)
  assert.deepEqual(writes,['task-1'])
  for (const code of ['offline','conflict','forbidden','rate_limited']) {
    await assert.rejects(decideReview({connections:async()=>{throw Error(code)}},input),{message:code})
  }
})
