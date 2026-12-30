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

test('transfer counts remain scoped, show an empty journal explicitly and never retain diagnostic row contents',()=>{
  const report=beginSyncStatus()
  assert.equal(getSyncStatus().remoteCount,undefined)
  report.complete({...done,remoteCount:0,sequence:0,highWater:0})
  assert.equal(getSyncStatus().remoteCount,0)
  report.complete({...done,quotaFull:true,pending:1,more:true,uploaded:1,downloaded:2,lastUpload:25,
    remoteCount:3,sequence:3,highWater:6,blocked:[{kind:'note',reason:'id',position:3,title:'sensitive',id:'private'}]})
  const partial=getSyncStatus()
  assert.equal(partial.state,'paused')
  assert.equal(partial.quotaFull,true)
  assert.equal(partial.lastUpload,25)
  assert.deepEqual(partial.blockedRecords,[{kind:'note',reason:'id',position:3}])
  assert.ok(Object.isFrozen(partial.blockedRecords[0]))
  assert.doesNotMatch(JSON.stringify(partial),/sensitive|private/)
  report.complete({...done,remoteCount:6,sequence:6,highWater:6,downloaded:3,lastUpload:25})
  assert.equal(getSyncStatus().downloaded,5)
  assert.equal(getSyncStatus().uploaded,1)
  assert.equal(getSyncStatus().quotaFull,false)
  assert.equal(getSyncStatus().blockedRecords,undefined)
  const other=beginSyncStatus()
  assert.equal(getSyncStatus().downloaded,undefined)
  assert.equal(getSyncStatus().lastUpload,undefined)
  other.end()
})
