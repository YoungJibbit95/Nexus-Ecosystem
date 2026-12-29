import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeAgents, authorizedWorkspace, eligibleEntry } from '../../packages/nexus-core/src/cloud/hubGate.ts'

const now = Date.now()
const identity = { role:'developer', expiresAt:now+60000 }
const workspace = { agentEligible:true, planTier:'pro' }
const link = { agentEligible:true, status:'connected', expiresAt:new Date(now+60000).toISOString(), name:'ChatGPT' }
test('account entry, workspace overview and agent chat have independent gates',()=>{
  assert.equal(eligibleEntry(),false)
  assert.equal(eligibleEntry('developer','free'),false)
  assert.equal(eligibleEntry('developer','admin'),false)
  assert.equal(eligibleEntry('user','pro'),true)
  assert.equal(authorizedWorkspace({...identity,role:'user'},workspace,now),false)
  for(const role of ['owner','admin']){
    const user={...identity,role}
    assert.equal(eligibleEntry(role),true)
    const space={agentEligible:true,planTier:'admin'}
    assert.equal(authorizedWorkspace(user,space,now),true)
    assert.equal(authorizedWorkspace(user,{...space,agentEligible:false},now),false)
    assert.equal(authorizedWorkspace({...user,expiresAt:now},space,now),false)
    assert.deepEqual(activeAgents(user,space,[],now),[])
    assert.deepEqual(activeAgents(user,space,[link],now),[link])
  }
})

test('chat requires a current cloud role, server entitlement and active ChatGPT connection',()=>{
  const allowed = (who=identity, space=workspace, item=link) => activeAgents(who,space,[item],now).length
  for (const role of ['owner','admin','developer']) for (const planTier of ['pro','lifetime','lifetime_pro'])
    assert.equal(allowed({...identity,role},{...workspace,planTier}),1)
  for (const space of [{},{planTier:'pro'},{agentEligible:true,requestedTier:'pro'},{...workspace,planTier:'free'}])
    assert.equal(allowed(identity,space),0)
  for (const who of [{role:'owner'}, {...identity,role:'viewer'}, {...identity,expiresAt:now}])
    assert.equal(allowed(who),0)
  for (const patch of [{agentEligible:false},{status:'pending'},{name:'Other'},{expiresAt:'invalid'},{expiresAt:new Date(now).toISOString()}])
    assert.equal(allowed(identity,workspace,{...link,...patch}),0)
  assert.deepEqual(activeAgents(identity,workspace,[{...link,status:'pending'},link],now),[link])
  assert.deepEqual(activeAgents(identity,workspace,[],now),[])
})
