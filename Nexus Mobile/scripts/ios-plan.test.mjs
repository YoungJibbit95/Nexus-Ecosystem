import test from 'node:test'
import assert from 'node:assert/strict'
import { nativePlanBridge } from '../src/lib/personalPlanChannel.ts'

test('cancel or logout during listener setup stops a message before native delivery',async()=>{
  for(const action of ['cancel','logout']){
    let complete
    const ops=[]
    const channel=nativePlanBridge({
      addListener:()=>new Promise(resolve=>{complete=resolve}),
      request:async args=>{ops.push(args.operation);return {value:true}},
    })
    const pending=channel('send',{key:'a',text:'private'},()=>assert.fail('stale delta'))
    await channel(action,{key:action==='cancel'?'a':'other'})
    complete({remove:async()=>ops.push('remove')})
    assert.deepEqual(await pending,{error:'PLAN_ABORTED'})
    assert.deepEqual(ops,[action,'remove'])
  }
})

test('personal plan stream is keyed to the selected request, cleaned up on errors and isolated from plugin operations',async()=>{
  const results=[]
  let receive
  const channel=nativePlanBridge({
    addListener:async (name,listener)=>{
      assert.equal(name,'partial')
      receive=listener
      return {remove:async()=>results.push('removed')}
    },
    request:async args=>{
      assert.equal(args.operation,'send')
      receive({key:'other',delta:'other'})
      receive({key:args.key,delta:'this'})
      throw new Error('test network error')
    },
  })
  await assert.rejects(channel('send',{key:'b',operation:'other'},v=>results.push(v)),/test network/)
  assert.deepEqual(results,['this','removed'])
})
