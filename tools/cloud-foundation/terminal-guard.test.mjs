import test from 'node:test'
import assert from 'node:assert/strict'
import { workspaceOperation } from '../../packages/nexus-core/src/storage/workspaceOperation.ts'

test('planning writes are guarded but distinct from workspace replacement and recovery', async () => {
  const states=[]
  const stop=workspaceOperation.subscribe(()=>states.push(workspaceOperation.getSnapshot()))
  await workspaceOperation.run(async()=>{
    assert.equal(workspaceOperation.isActive(),true)
    await assert.rejects(workspaceOperation.run(async()=>{}))
  },'saving','planning')
  await workspaceOperation.run(async()=>{})
  assert.deepEqual(states.map(s=>s.purpose),['planning',undefined,undefined,undefined])
  assert.equal(workspaceOperation.isActive(),false)
  stop()
})
