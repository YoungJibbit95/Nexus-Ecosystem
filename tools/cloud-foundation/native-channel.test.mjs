import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { connectDevice } from '../../packages/nexus-core/src/cloud/nativeChannel.ts'
import { createDeviceClient } from './client.mts'
const account='synthetic'
const remote=randomUUID(), local=randomUUID(), device=randomUUID()
const auth={account,expiresAt:Date.now()+60000}
const pull={scope:'device',method:'GET',path:'/api/cloud/v1/changes?cursor=0&limit=1'}
const good={status:200,body:{ok:true,item:{cursor:'0',highWater:0,hasMore:false,changes:[]}}}
function profile(override={}) {
  const calls=[]
  const ctrl=new AbortController()
  const host={
    async open(arg){calls.push(['open',arg]);return {session:'temporary',device:null}},
    async pair(arg){calls.push(['pair',arg]);return {device}},
    async pull(arg){calls.push(['pull',arg]);return good},
    async close(){calls.push(['close'])},
    async disconnect(arg){calls.push(['disconnect',arg])},
    ...override
  }
  return {calls,ctrl,host,connect:()=>connectDevice(host,local,remote,auth,ctrl.signal,()=>calls.push(['revoked']))}
}
test('local workspace, mismatched account syntax or expired account never open a vault',async()=>{
  for (const [scope,end,user] of [['local',auth.expiresAt,account],[local,1,account],[local,auth.expiresAt,'']]) {
    const p=profile()
    await assert.rejects(connectDevice(p.host,scope,remote,{account:user,expiresAt:end},p.ctrl.signal,()=>{}))
    assert.deepEqual(p.calls,[])
  }
})
test('opaque handle, remote workspace and identity are scoped independently',async()=>{
  const p=profile()
  const link=await p.connect()
  assert.equal(link.channel.workspace,local)
  assert.equal(link.channel.remote,remote)
  assert.deepEqual(await createDeviceClient(link.channel.request).pull('0',1),good.body.item)
  assert.deepEqual(p.calls,[['open',{account,workspace:remote}],['pair',{session:'temporary',consent:true}],
    ['pull',{session:'temporary',device,cursor:'0',limit:1}]])
  await link.disconnect()
  assert.equal((await link.channel.request(pull)).status,401)
  assert.deepEqual(p.calls.slice(-2),[['disconnect',{session:'temporary',device}],['close']])
})
test('account routes, extra arguments, invalid cursors and absolute destinations never reach the host',async()=>{
  const p=profile()
  const {channel}=await p.connect()
  for (const path of ['https://example.invalid','/api/cloud/v1/workspaces',pull.path+'&extra=1',
    pull.path.replace('0','abc'),pull.path.replace('limit=1','limit=51')]) {
    await assert.rejects(channel.request({...pull,path}))
  }
  assert.equal((await channel.request({...pull,scope:'account'})).status,401)
  assert.equal(p.calls.length,2)
})
test('a late native reply after switching account is discarded',async()=>{
  const p=profile({pull:async()=>{p.ctrl.abort();return good}})
  const {channel}=await p.connect()
  await assert.rejects(createDeviceClient(channel.request).pull(),/unauthorized/)
  assert.equal(p.calls.at(-1)[0],'close')
})
test('an aborted open cannot continue into pairing',async()=>{
  const p=profile({open:async()=>{p.ctrl.abort();return {session:'temporary',device:null}}})
  await assert.rejects(p.connect())
  assert.deepEqual(p.calls,[['close']])
})
test('an existing binding survives reopening without repeated consent issuance',async()=>{
  const p=profile({open:async()=>({session:'temporary',device})})
  const link=await p.connect()
  await link.close()
  assert.deepEqual(p.calls,[['close']])
})
for (const status of [401,403]) test('revocation '+status+' terminates the channel before retries',async()=>{
  const p=profile({pull:async()=>({status,body:{ok:false,error:{code:status===403?'forbidden':'unauthorized'}}})})
  const {channel}=await p.connect()
  assert.equal((await channel.request(pull)).status,status)
  assert.equal((await channel.request(pull)).status,401)
  assert.deepEqual(p.calls.slice(-2),[['close'],['revoked']])
})
test('timeout during pairing is never retried automatically',async()=>{
  let attempts=0
  const p=profile({pair:async()=>{attempts++;throw new Error('timeout')}})
  await assert.rejects(p.connect())
  assert.equal(attempts,1)
  assert.equal(p.calls.at(-1)[0],'close')
})
