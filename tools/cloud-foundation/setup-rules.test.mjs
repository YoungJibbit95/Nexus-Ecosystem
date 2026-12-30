import test from 'node:test'
import assert from 'node:assert/strict'
import {canPrepare,previewLimits,setupIntent} from '../../packages/nexus-core/src/cloud/setupRules.ts'
import {readingRequest,wholeWorkspaceRequest,errorCode} from '../../packages/nexus-core/src/cloud/betaAccount.ts'

import {activeAgents} from '../../packages/nexus-core/src/cloud/hubGate.ts'

const user={role:'developer',agentPlanTier:'pro',expiresAt:Date.now()+60000}
const workspace={name:'Studio',planTier:'pro',agentEligible:true,connectionStatus:'ready',workspaceReadOnly:true}

test('setup cannot grant access on expired, disabled or ineligible connections',()=>{
  assert.equal(canPrepare(user,workspace),true)
  assert.equal(canPrepare({...user,expiresAt:1},workspace),false)
  for(const denied of [{agentEligible:false},{connectionStatus:'disabled'},{connectionStatus:'pending'}]){
    assert.equal(canPrepare(user,{...workspace,...denied}),false)
    assert.throws(()=>readingRequest({...workspace,...denied}),/permissions/)
  }
  assert.equal(canPrepare(user,{...workspace,planTier:undefined}),false)
  for (const workspaceReadOnly of [false,'true',1,undefined])
    assert.throws(()=>readingRequest({...workspace,workspaceReadOnly}),/permissions/)
  assert.deepEqual(readingRequest(workspace),{scopes:['notes:read'],noteIds:[],workspaceWide:true})
  assert.equal(wholeWorkspaceRequest().scopes.length,4)
})

test('personal duplicate checks ignore team copies and never add repeated account quotas',()=>{
  const existing={...workspace,accountJournalBytes:72,accountJournalByteLimit:200}
  assert.deepEqual(previewLimits([existing,existing],'  STUDIO '),{sameName:true,free:128})
  assert.deepEqual(previewLimits([{...existing,kind:'team'}],'Studio'),{sameName:false,free:128})
  assert.deepEqual(previewLimits([],'Studio'),{sameName:false,free:undefined})
  assert.equal(previewLimits([{...existing,accountJournalBytes:210}],'Studio').free,0)
})

test('resume hint is per scope and expires without persisting an approval or a code',()=>{
  const rows=new Map()
  const storage={getItem:k=>rows.get(k),setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)}
  setupIntent('one','save',storage)
  assert.equal(setupIntent('two','check',storage),false)
  assert.equal(setupIntent('one','check',storage),true)
  const [key,value]=[...rows][0]
  assert.match(value,/^[0-9]+$/)
  rows.set(key,String(Date.now()-100))
  assert.equal(setupIntent('one','check',storage),false)
  assert.equal(rows.size,0)
  setupIntent('one','save',storage)
  setupIntent('one','clear',storage)
  assert.equal(setupIntent('one','check',storage),false)
  assert.equal(setupIntent('one','check',{}),false)
})

test('only known setup diagnostics are surfaced',()=>{
  for(const code of ['pending-email','pending-role','pending-device','cancelled'])
    assert.equal(errorCode({code}),code)
  assert.equal(errorCode({message:'unexpected response'}),'unavailable')
})

test('a configured backend is not evidence of an active chat and disabled service masks stale grants',()=>{
  const granted={agentEligible:true,workspaceWide:true,status:'connected',name:'ChatGPT',scopes:['notes:read'],expiresAt:new Date(Date.now()+60000).toISOString()}
  assert.deepEqual(activeAgents(user,workspace,[]),[])
  assert.deepEqual(activeAgents(user,workspace,[granted]),[granted])
  for (const connectionStatus of ['pending','disabled']){
    assert.deepEqual(activeAgents(user,{...workspace,connectionStatus},[granted]),[])
  }
})
