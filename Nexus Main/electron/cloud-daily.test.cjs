'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')

test('Daily desktop renews both credentials without exposing secrets and revokes the device', async()=>{
  const workspace=randomUUID(),device=randomUUID(),account='user_test'
  const original='nxt_'+'X'.repeat(32), lease='nxr_'+'Y'.repeat(43), pairing='nd_'+'Z'.repeat(43)
  const access='nxa_'+'A'.repeat(43), short='nd_'+'B'.repeat(43)
  let clock=Date.now(), end=clock+90*86400000
  let row,renew=0,ended=0,loggedOut=0,forbid=false,journalFailure
  const vault={load:()=>row,save:value=>{row=structuredClone(value)},clear:()=>{row=undefined}}
  const api='/api/cloud/v1/'
  const wire=async(url,{method,headers,redirect,credentials,body})=>{
    const incoming=new URL(url)
    assert.equal(incoming.origin,'https://nexus-api.cloud')
    assert.equal(redirect,'error')
    assert.equal(credentials,'omit')
    const p=incoming.pathname
    const auth=headers.Authorization?.slice(7)
    const result=x=>Response.json({ok:true,...x})
    const user={id:account}, deviceId=row.deviceId
    if(p==='/auth/login'){
      assert.equal(auth,undefined)
      assert.equal(headers['X-Nexus-Device-Id'],deviceId)
      return result({user,deviceId,token:original})
    }
    if(p==='/auth/logout'){assert.equal(auth,original);loggedOut++;return result({})}
    if(p===api+'enroll'){assert.equal(auth,original);return result({token:lease,user,deviceId,expiresAt:end})}
    if(p===api+'renew'){
      assert.equal(method,'POST')
      assert.equal(body,'{}')
      assert.ok(auth===lease||auth===pairing)
      renew++
      if(forbid)return Response.json({}, {status:403})
      return result({token:auth===lease?access:short,expiresAt:clock+300000})
    }
    if(p===api+'changes'){
      assert.equal(auth,short)
      if(journalFailure) return Response.json({ok:false,error:{...journalFailure.error,token:short},token:lease},
        {status:journalFailure.status})
      return result({item:{changes:[]}})
    }
    assert.equal(auth,access)
    if(p===api+'account')return result({session:{userId:account,deviceId,username:'Test',cloudRole:'developer',
      cloudEligible:true,emailVerified:true,deviceVerificationRequired:true,deviceVerified:true,expiresAt:end}})
    if (journalFailure && (p===api+'workspaces' || p===api+'workspaces/'+workspace+'/connections'))
      return Response.json({ok:false,error:{...journalFailure.error,token:short}},{status:429})
    if(p===api+'workspaces'){
      assert.equal(method,'POST')
      assert.equal(JSON.parse(body).id,workspace)
      return result({item:{...JSON.parse(body),changeCount:0}})
    }
    if(p===api+'workspaces/'+workspace+'/devices')return result({item:method==='GET'?[]:{
      id:device,name:'Nexus Main',client:'main',expiresAt:new Date(end).toISOString(),token:pairing}})
    if(p===api+'end'){ended++;return result({})}
    assert.fail('Unexpected destination')
  }
  const load=()=>{
    const app={exports:{}}
    class Clock extends Date{static now(){return clock}}
    runInNewContext(readFileSync(join(__dirname,'cloud-beta.cjs'),'utf8'),{
      module:app,URL,Buffer,Date:Clock,TextDecoder,AbortSignal,fetch:wire,
      process:{versions:{electron:'test'}},require:id=>id==='../package.json'?{name:'nexus-private-daily'}:require(id)})
    return app.exports.createBetaHost(vault,async()=>({identifier:'test',password:'synthetic'}))
  }
  let call=load()
  const profile=await call('login')
  assert.equal(profile.account,account)
  assert.equal(profile.token,undefined)
  assert.equal(row.token,lease)
  assert.equal(loggedOut,1)
  await assert.rejects(call('createWorkspace',{account,id:'bad',name:'Test'}),/invalid/)
  const created=await call('createWorkspace',{account,id:workspace,name:'Test'})
  assert.equal(created.id,workspace)
  assert.equal(created.changeCount,0)
  const {session}=await call('open',{account,workspace})
  const paired=await call('pair',{session,consent:true})
  assert.equal(paired.device,device)
  assert.equal(paired.token,undefined)
  const pull=()=>call('pull',{session,device,cursor:'0',limit:10})
  assert.equal((await pull()).status,200)
  assert.equal((await pull()).status,200)
  assert.equal(renew,2)
  for (const [action,input] of [['workspaces',{account}],['connections',{account,workspace}]]) {
    journalFailure={status:429,error:{code:'rate_limited',retryAfterSeconds:8}}
    await assert.rejects(call(action,input),e=>e.message==='rate_limited' && e.retryAfterSeconds===8 && !('token' in e))
    journalFailure={status:429,error:{code:'full'}}
    await assert.rejects(call(action,input),e=>e.message==='full' && e.retryAfterSeconds===undefined)
  }
  for(const [status,error,expected] of [
    [429,{code:'full',reason:'workspace_changes',added:1,limit:10000,private:'omit'},
      {code:'full',reason:'workspace_changes',added:1,limit:10000}],
    [429,{code:'full',reason:'account_bytes',added:44,limit:1073741824},
      {code:'full',reason:'account_bytes',added:44,limit:1073741824}],
    [429,{code:'full',reason:'workspace_bytes',added:44,limit:17},{code:'full'}],
    [429,{code:'rate_limited',retryAfterSeconds:14},{code:'rate_limited',retryAfterSeconds:14}],
    [429,{code:'rate_limited',retryAfterSeconds:1000},{code:'rate_limited',retryAfterSeconds:60}],
    [429,{code:'full'},{code:'full'}],
    [400,{code:'invalid',reason:'entry_too_large'},{code:'invalid',reason:'entry_too_large'}],
    [400,{code:'invalid',reason:short},{code:'invalid'}],
  ]) {
    journalFailure={status,error}
    assert.deepEqual(JSON.parse(JSON.stringify(await pull())),{status,body:{ok:false,error:expected}})
  }
  journalFailure=undefined
  clock+=3*86400000
  assert.equal((await call('current')).account,account)
  assert.equal((await pull()).status,200)
  assert.equal(renew,4)
  call=load()
  assert.equal((await call('current')).account,account)
  assert.equal(renew,5)
  await call('signOut',{account})
  assert.equal(ended,1)
  assert.equal(row.token,undefined)
  await call('login')
  forbid=true
  clock+=310000
  await assert.rejects(call('current'),/forbidden/)
  assert.equal(row.token,undefined)
  assert.equal(await call('current'),null)
})

test('restart recovery is scoped, coalesced, read-only and bounded',async()=>{
  const account='user_test',workspace=randomUUID(),other=randomUUID(),device=randomUUID()
  const lease='nxr_'+'F'.repeat(43), pairing='nd_'+'G'.repeat(43), until=Date.now()+86400000
  let row={account,deviceId:randomUUID(),token:lease,expiresAt:until,
    devices:{[workspace]:{id:device,token:pairing,end:until}}}
  const vault={load:()=>row,save:value=>{row=structuredClone(value)}}
  const renewals=new Map(),active=new Map()
  let writes=0, deny=false
  const wire=async(url,{method,headers})=>{
    const auth=headers.Authorization.slice(7)
    const path=new URL(url).pathname.replace('/api/cloud/v1','')
    const result=x=>Response.json({ok:true,...x})
    if(path==='/renew'){
      assert.ok(auth===lease||auth===pairing)
      const n=(renewals.get(auth)||0)+1
      renewals.set(auth,n)
      await new Promise(resolve=>setImmediate(resolve))
      const token=(auth===lease?'nxa_':'nd_')+String(n).padStart(43,'T')
      active.set(auth,token)
      return result({token,expiresAt:until})
    }
    const journal=path==='/changes'
    if(method==='POST')writes++
    if(deny||active.get(journal?pairing:lease)!==auth)return new Response(null,{status:401})
    if(path==='/account')return result({session:{userId:account,deviceId:row.deviceId,
      username:'Test',cloudRole:'developer',cloudEligible:true,emailVerified:true,
      deviceVerificationRequired:true,deviceVerified:true,expiresAt:until}})
    if(journal)return result({item:{changes:[]}})
    if(path==='/workspaces/'+workspace+'/devices')return result({item:[{
      id:device,name:'Nexus Main',client:'main',expiresAt:new Date(until).toISOString()}]})
    if(path==='/workspaces/'+other+'/devices')return result({item:[]})
    assert.fail('Unexpected path')
  }
  const app={exports:{}}
  runInNewContext(readFileSync(join(__dirname,'cloud-beta.cjs'),'utf8'),{
    module:app,URL,Buffer,Date,TextDecoder,AbortSignal,fetch:wire,
    process:{versions:{electron:'test'}},require:id=>id==='../package.json'?{name:'nexus-private-daily'}:require(id)})
  const call=app.exports.createBetaHost(vault,()=>assert.fail('unexpected login'))
  const refresh=()=>call('refresh',{account})
  await Promise.all([refresh(),refresh(),refresh()])
  assert.equal(renewals.get(lease),1)
  const first=await call('open',{account,workspace:other})
  await call('close',{session:first.session})
  const {session}=await call('open',{account,workspace})
  const pull=()=>call('pull',{session,device,cursor:'0',limit:10})
  assert.equal((await pull()).status,200)
  active.clear()
  const replies=await Promise.all([refresh(),refresh(),pull(),pull()])
  assert.deepEqual(replies.map(r=>r.account||r.status),[account,account,200,200])
  assert.deepEqual([...renewals.values()],[2,2])
  active.clear()
  const push=await call('push',{session,device,mutation:{sample:true}})
  assert.equal(push.status,503)
  assert.equal(writes,1)
  assert.equal((await pull()).status,200)
  assert.equal(row.devices[workspace].id,device)
  assert.equal(renewals.get(pairing),3)
  deny=true
  await assert.rejects(refresh,/unauthorized/)
  assert.equal(renewals.get(lease),3)
  assert.equal(await call('current'),null)
  assert.equal(row.token,undefined)
})
