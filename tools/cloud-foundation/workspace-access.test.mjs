import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wholeWorkspaceRequest, workspaceAccess } from '../../packages/nexus-core/src/cloud/betaAccount.ts'
import { activeAgents } from '../../packages/nexus-core/src/cloud/hubGate.ts'
const scope = ['notes:write','notes:create','planning:propose']
function agents(scopes) {
  return activeAgents({role:'developer',expiresAt:200}, {agentEligible:true,planTier:'pro'}, [
    {id:'grant',name:'ChatGPT',status:'connected',agentEligible:true,workspaceWide:true,scopes,expiresAt:new Date(200).toISOString()},
  ],100)
}
test('wide requests start with all four rights and no note selection',()=>{
  const request=wholeWorkspaceRequest()
  assert.equal(request.workspaceWide,true)
  assert.deepEqual(request.noteIds,[])
  assert.deepEqual(request.scopes.sort(),['notes:read',...scope].sort())
  request.scopes.length=0
  assert.equal(wholeWorkspaceRequest().scopes.length,4)
})
test('all eight OAuth outcomes remain visible with only their approved actions',()=>{
  for (let mask=0;mask<8;mask++) {
    const scopes=[...scope.filter((_,i)=>mask & (1<<i)),'notes:read']
    assert.equal(agents(scopes).length,1)
    const access=workspaceAccess(scopes)
    assert.equal(access.valid,true)
    assert.equal(access.summary==='Nur lesen',mask===0)
    assert.equal(access.canChange,mask===7)
    assert.equal(access.summary==='Alle vier Rechte',mask===7)
    assert.equal(access.details.includes('direkt bearbeiten'),!!(mask&1))
    assert.equal(access.details.includes('Notizen erstellen'),!!(mask&2))
    assert.equal(access.details.includes('Aufgaben'),!!(mask&4))
    assert.equal(access.details.includes('Umbenennungen'),mask===7)
  }
})
test('unknown, duplicated or missing read scopes cannot enable the workspace agent',()=>{
  for(const scopes of [[],scope,['notes:read','drafts:write'],['notes:read','notes:read'],['notes:read',...scope,'other']]) {
    assert.equal(workspaceAccess(scopes).valid,false)
    assert.equal(workspaceAccess(scopes).canChange,false)
    assert.deepEqual(agents(scopes),[])
  }
})
