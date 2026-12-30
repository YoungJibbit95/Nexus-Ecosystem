import test from 'node:test'
import assert from 'node:assert/strict'
import { beginSyncStatus, getSyncStatus, onSyncStatus } from '../../packages/nexus-core/src/cloud/syncStatus.ts'

const done = {pending:0, waiting:0, more:false, conflicts:[]}
test('only a complete sync marks the workspace ready, without retaining record data',()=>{
  const report=beginSyncStatus()
  assert.equal(getSyncStatus().state,'working')
  for (const [result,expected] of [
    [{pending:2},'pending'], [{more:true},'pending'], [{waiting:1},'waiting'],
    [{conflicts:[{title:'sensitive'}],waiting:1},'conflict'],
  ]) {
    report.complete({...done,...result})
    assert.equal(getSyncStatus().state,expected)
    assert.equal(getSyncStatus().lastSync,undefined)
    assert.equal(JSON.stringify(getSyncStatus()).includes('sensitive'),false)
  }
  report.complete(done)
  assert.equal(getSyncStatus().state,'ready')
  const last=getSyncStatus().lastSync
  assert.ok(last>0)
  report.phase('offline')
  assert.equal(getSyncStatus().lastSync,last)
  report.end()
  assert.equal(getSyncStatus().state,'idle')
  assert.equal(getSyncStatus().lastSync,undefined)
})

test('old workspaces and late completions cannot change the active status',()=>{
  const first=beginSyncStatus()
  const second=beginSyncStatus()
  const changes=[]
  const stop=onSyncStatus(()=>changes.push(getSyncStatus().state))
  first.phase('offline')
  first.complete(done)
  first.end()
  second.phase('paused')
  second.phase('paused')
  stop()
  second.end()
  second.complete(done)
  assert.deepEqual(changes,['paused'])
  assert.equal(getSyncStatus().state,'idle')
})
