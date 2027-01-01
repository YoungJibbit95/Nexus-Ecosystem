import test from 'node:test'
import assert from 'node:assert/strict'
import { localTransferLabel, beginSyncStatus, getSyncStatus, requestSyncNow, onSyncStatus } from '../../packages/nexus-core/src/cloud/syncStatus.ts'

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

test('transfer breakdown stays scoped and contains only validated counts from a complete journal',()=>{
  const report=beginSyncStatus()
  const counts={note:1,task:2,privateId:'sensitive'}
  const result={...done,remoteCount:3,remoteByKind:counts,sequence:4,highWater:4}
  report.complete({...result,sequence:1,more:true})
  assert.equal(getSyncStatus().remoteByKind,undefined)
  report.complete({...result,sequence:1})
  assert.equal(getSyncStatus().state,'pending')
  assert.equal(getSyncStatus().remoteByKind,undefined)
  report.complete(result)
  counts.task=9
  assert.deepEqual(getSyncStatus().remoteByKind,{note:1,task:2})
  assert.ok(Object.isFrozen(getSyncStatus().remoteByKind))
  assert.doesNotMatch(JSON.stringify(getSyncStatus()),/sensitive|privateId/)
  report.complete(result)
  assert.equal(getSyncStatus().remoteByKind,undefined)
  report.complete({...result,remoteByKind:{note:-1,task:4}})
  assert.equal(getSyncStatus().remoteByKind,undefined)
  report.complete({...done,remoteCount:0,remoteByKind:{},sequence:0,highWater:0})
  assert.deepEqual(getSyncStatus().remoteByKind,{})
  const next=beginSyncStatus()
  report.complete(result)
  assert.equal(getSyncStatus().remoteByKind,undefined)
  next.end()
})

test('manual retry is acknowledged only by the live controller and cannot cross a workspace switch',()=>{
  let calls=0
  const report=beginSyncStatus(Symbol(),()=>{calls++;return true})
  assert.equal(requestSyncNow(getSyncStatus()),false)
  for(const reason of ['account','stopped','update','recovery']) {
    report.phase('paused',undefined,reason)
    assert.equal(requestSyncNow(getSyncStatus()),false)
  }
  report.phase('paused',undefined,'storage')
  const paused=getSyncStatus()
  assert.equal(requestSyncNow(paused),true)
  report.phase('retrying',Date.now()+60000)
  assert.equal(requestSyncNow(getSyncStatus()),false)
  const next=beginSyncStatus(Symbol(),()=>false)
  next.complete(done)
  assert.equal(requestSyncNow(paused),false)
  assert.equal(requestSyncNow(getSyncStatus()),false)
  report.end()
  next.end()
  assert.equal(requestSyncNow(getSyncStatus()),false)
  assert.equal(calls,1)
})

test('image obstacles expose only ordinal positions and no document content',()=>{
  const report=beginSyncStatus()
  report.complete({...done,blocked:[{kind:'canvas',reason:'schema',position:1,imagePosition:2,source:'private'}]})
  assert.deepEqual(getSyncStatus().blockedRecords,[{kind:'canvas',reason:'schema',position:1,imagePosition:2}])
  report.end()
})

test('C02 exposes byte measurements and labels only in the owning workspace',()=>{
  const report=beginSyncStatus()
  const records = [
    {kind:'note',reason:'size',position:1,refusedBytes:195061,content:'secret'},
    {kind:'note',reason:'size',position:'private',refusedBytes:'secret'},
    {kind:'note',reason:'schema',position:3,refusedBytes:195061},
    {kind:'task',reason:'size',position:4,refusedBytes:-1},
  ]
  report.complete({...done,blocked:records,quotaFull:true,pending:1,
    quota:{kind:'task',position:'private',reason:'workspace_changes',limit:10000,added:1,id:'secret'}},undefined,()=> 'Local title')
  const snapshot=getSyncStatus()
  assert.equal(snapshot.quota.position,undefined)
  assert.equal(snapshot.blockedRecords[0].refusedBytes,195061)
  assert.ok(snapshot.blockedRecords.slice(1).every(row=>row.refusedBytes===undefined))
  assert.doesNotMatch(JSON.stringify(snapshot),/secret|private|Local title/)
  assert.equal(localTransferLabel(snapshot,'note',1),'Local title')
  report.end()
  assert.equal(localTransferLabel(snapshot,'note',1),undefined)
})
