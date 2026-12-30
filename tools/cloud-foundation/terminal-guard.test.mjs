import test from 'node:test'
import assert from 'node:assert/strict'
import { workspaceOperation } from '../../packages/nexus-core/src/storage/workspaceOperation.ts'

test('task, note and reminder transactions keep chat mounted while guarding all writes', async () => {
  for (const purpose of ['planning','capture',undefined]) {
    const states=[]
    const stop=workspaceOperation.subscribe(()=>states.push(workspaceOperation.getSnapshot()))
    await workspaceOperation.run(async()=>{
      assert.equal(workspaceOperation.isActive(),true)
      assert.equal(workspaceOperation.blocksChat(),purpose===undefined)
      await assert.rejects(workspaceOperation.run(async()=>{}))
    },'saving',purpose)
    assert.deepEqual(states.map(s=>s.purpose),[purpose,undefined])
    assert.equal(workspaceOperation.isActive(),false)
    assert.equal(workspaceOperation.blocksChat(),false)
    stop()
  }
})
