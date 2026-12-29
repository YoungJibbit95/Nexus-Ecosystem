'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {createHost}=require('./cloud-acceptance.cjs')

for (const status of [200,401,503]) test('test session is destroyed locally before logout HTTP '+status,async()=>{
  const token=randomUUID(), account=randomUUID()
  const data={account}
  let attempts=0
  const host=createHost(token,async(method,path,credential)=>{
    assert.equal(credential,token)
    if(path==='/api/v1/session') return {status:200,body:{ok:true,session:{userId:account,role:'admin',emailVerified:true,
      expiresAt:Date.now()+30000,deviceVerificationRequired:true,deviceVerified:true}}}
    assert.equal(path,'/auth/logout')
    assert.equal(method,'POST')
    attempts++
    return {status,body:{ok:status===200}}
  })
  await host('authenticate',data)
  await assert.rejects(host('signOut',{account:randomUUID()}))
  if(status===503)await assert.rejects(host('signOut',data))
  else await host('signOut',data)
  await assert.rejects(host('workspaces',data))
  await assert.rejects(host('authenticate',data))
  assert.equal(attempts,1)
})
