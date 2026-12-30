import assert from 'node:assert/strict'
import test from 'node:test'
import {createNativeViews} from './nativeViews.ts'

const profile = {account:'synthetic', role:'developer', expiresAt:Date.now()+60000}
test('native Control decisions are fresh, scoped, and concurrent requests share one verification', async()=>{
  let calls=0
  let result = {...profile,mobileViews:{canvas:true,flux:false}}
  const instance = createNativeViews({async current(){ calls++; return result }},()=>false)
  const [canvas,flux] = await Promise.all([instance.check('canvas'),instance.check('flux')])
  assert.equal(calls,1)
  assert.ok(canvas.allowed)
  assert.equal(flux.reason,'NATIVE_VIEW_DENIED')
  result = {...profile,mobileViews:{canvas:false,flux:true}}
  assert.equal((await instance.check('canvas')).allowed,false)
  assert.equal((await instance.check('flux')).allowed,true)
  assert.equal(calls,3)
})
test('no role, plan, stale decision or failed check grants a view',async()=>{
  for (const result of [null,{},profile,{...profile,role:'owner',agentPlanTier:'admin'},
    {...profile,mobileViews:{canvas:'true'}},{...profile,mobileViews:{canvas:true},role:'user'},
    {...profile,mobileViews:{canvas:true},expiresAt:1}]) {
    const client=createNativeViews({current:async()=>result},()=>false)
    assert.equal((await client.check('canvas')).allowed,false)
  }
  const offline=createNativeViews({current:async()=>{throw Error('offline')}},()=>false)
  assert.equal((await offline.check('flux')).reason,'NATIVE_CHECK_FAILED')
})
test('account changes, sign out, unrelated views and late results remain closed',async()=>{
  let ended=false, calls=0
  const client=createNativeViews({current:async()=>{calls++;return {...profile,mobileViews:{flux:true,devtools:true}}}},()=>ended)
  const old=client.check('flux')
  client.invalidate()
  assert.equal((await old).allowed,false)
  assert.equal((await client.check('devtools')).allowed,false)
  ended=true
  assert.equal((await client.check('flux')).allowed,false)
  assert.equal(calls,1)
})
