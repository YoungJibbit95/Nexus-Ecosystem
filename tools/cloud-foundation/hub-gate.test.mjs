import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeAgents } from '../../packages/nexus-core/src/cloud/hubGate.ts'

const now = Date.now()
const identity = { role:'developer', expiresAt:now+60000 }
const workspace = { agentEligible:true, planTier:'pro' }
const link = { agentEligible:true, status:'connected', expiresAt:new Date(now+60000).toISOString(), name:'ChatGPT' }
test('hub requires a current role, paid plan, server grant and active ChatGPT connection',()=>{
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
