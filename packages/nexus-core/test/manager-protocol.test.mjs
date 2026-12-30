import test from 'node:test'
import assert from 'node:assert/strict'
import { managerPermit, fullGrant } from '../src/cloud/managerPermission.ts'
import { contextFor } from '../src/cloud/managerContext.ts'
import { managerPrompt, parsePlan } from '../src/cloud/managerProtocol.ts'
import { beginSyncStatus, getSyncStatus } from '../src/cloud/syncStatus.ts'

const filters = { kind:'all', coverage:'details', query:'' }
const item = { kind:'note', id:crypto.randomUUID(), title:'Konzept', content:'Entwurf' }
const ctx = contextFor([item],filters)
const parse = (changes,c=ctx) => parsePlan(JSON.stringify({ answer:'Entwurf', changes }),c)

test('manager session needs a current full grant and account, and stops on lost access', async () => {
  const agent = { id:'linked', name:'ChatGPT', status:'connected', agentEligible:true,
    workspaceWide:true, scopes:['notes:read','notes:create','notes:write','planning:propose'],
    expiresAt:new Date(Date.now()+3600000).toISOString() }
  const auth = { account:'test', role:'developer', expiresAt:Date.now()+3600000 }
  const workspace = { id:'active', planTier:'pro', agentEligible:true, connectionStatus:'ready' }
  const ctrl = new AbortController()
  const linked = { auth,workspace,signal:ctrl.signal }
  const granted = structuredClone(agent)
  const session = { isLinked:s=>s===linked,refresh:async()=>auth,native:{
    workspaces:async()=>({items:[workspace]}),connections:async()=>({items:[granted]}) } }
  assert.equal(fullGrant({...agent,workspaceWide:false}),false)
  assert.equal(fullGrant({...agent,scopes:['notes:read']}),false)
  const permit = managerPermit({session,linked,agent},'user')
  assert.ok(permit.end<=Date.now()+900000)
  assert.equal(await permit.verify(),true)
  granted.scopes.pop()
  assert.equal(await permit.verify(),false)
  granted.scopes.push('planning:propose')
  workspace.connectionStatus='pending'
  assert.equal(await permit.verify(),false)
  workspace.connectionStatus='ready'
  ctrl.abort()
  assert.equal(permit.valid(),false)
})

test('large context is paged and bounded without sending journal identifiers',()=>{
  const rows = Array.from({length:558},(_,i)=>({...item,id:crypto.randomUUID(),title:'Bericht '+i,content:'🔎'.repeat(3500)}))
  const batch = contextFor(rows,filters)
  assert.ok(batch.json.length<=60000)
  assert.equal(batch.refs.size,250)
  assert.equal(batch.matched,558)
  assert.equal(batch.json.includes(rows[0].id),false)
  assert.equal(JSON.parse(contextFor(rows,{...filters,offset:250}).json)[0].title,'Bericht 250')
  assert.equal(contextFor(rows,{...filters,coverage:'none'}).json,'[]')
  assert.ok(managerPrompt('x'.repeat(3000),batch).length<=12000)
  const masked = contextFor([{...item,content:'passwort = vertraulich'}],filters)
  assert.ok(!masked.json.includes('vertraulich'))
  assert.ok(parse([{kind:'note',ref:'r1',content:'Ersatz'}],masked).invalid)
  assert.ok(parse([{kind:'note',ref:'r1',content:'Ersatz'}],batch).invalid)
})

test('proposals are inert, use only existing aliases or prior creations and reject invalid operations as a unit',()=>{
  const create={kind:'task',title:'Review'}
  const block={kind:'block',target:'new1',minutes:30,start:'2098-02-13T10:00:00+01:00'}
  const good=parse([create,block,{kind:'note',ref:'r1',content:'Neu'}])
  assert.equal(good.steps[1].dependsOn,0)
  assert.equal(good.steps[2].before,item)
  assert.equal(item.content,'Entwurf')
  const invalid=[[{...create,id:item.id}],[{...create,delete:true}],[block],[create,{...block,start:'2098-02-30T16:30:00Z'}],
    [{...create,target:'r9'}],[{...create,ref:'r1'}],[create,{kind:'__proto__'}],Array(13).fill(create)]
  for(const rows of invalid){
    const proposal=parse(rows)
    assert.equal(proposal.invalid,true)
    assert.deepEqual(proposal.steps,[])
  }
  assert.ok(parsePlan('{"answer":"ok","open":"terminal"}',ctx).invalid)
  assert.ok(parsePlan('{"answer":"ok","visual":{"kind":"html","body":"<script>"}}',ctx).invalid)
})

test('a partial journal is never marked ready and never discloses blocked content',()=>{
  const report=beginSyncStatus()
  const values={waiting:0,pending:0,more:false,conflicts:[]}
  report.complete({...values,blocked:[{kind:'canvas',reason:'size',title:'private'}]})
  assert.equal(getSyncStatus().state,'paused')
  assert.equal(getSyncStatus().oversized,1)
  assert.ok(!JSON.stringify(getSyncStatus()).includes('private'))
  report.complete(values)
  assert.equal(getSyncStatus().state,'ready')
  assert.equal(getSyncStatus().blocked,undefined)
  report.end()
})
