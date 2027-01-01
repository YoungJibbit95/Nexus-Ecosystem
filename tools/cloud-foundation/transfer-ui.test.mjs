import test from 'node:test'
import assert from 'node:assert/strict'
import { openCloudSettings } from '../../packages/nexus-core/src/cloud/betaScope.ts'
import { workspaceLabels, workspaceFilter, transferGroups, obstacleGroups, uploadProgress } from '../../packages/nexus-core/src/cloud/transferUi.ts'

const a = {name:'Planung',id:'11111111-2222-4333-8444-5555abcdefff'}
const b = {name:'Planung',id:'22222222-2222-4333-8444-5555abcdefff'}

test('transfer search distinguishes equal names even when the eight-digit suffix is identical',()=>{
  const items = [a,b,{name:a.id,teamName:b.id,id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'}]
  assert.deepEqual(items.filter(workspaceFilter('…abcdefff')),[a,b])
  assert.deepEqual(items.filter(workspaceFilter('...abcdefff')),[a,b])
  assert.deepEqual(items.filter(workspaceFilter('  '+a.id.toUpperCase()+' ')),[a])
  assert.deepEqual(items.filter(workspaceFilter(b.id)),[b])
  assert.deepEqual(items.filter(workspaceFilter('PLANUNG')),[a,b])
  assert.deepEqual(items.filter(workspaceFilter('…eeeeeeee')),[items[2]])
})

test('transfer counts require a complete, matching snapshot without content or inferred zeroes',()=>{
  const ready={state:'ready',sequence:10,highWater:10,remoteCount:4}
  const snapshot={...ready,remoteByKind:{reminderOccurrence:1,note:2,reminder:1}}
  const rows=transferGroups(snapshot)
  assert.deepEqual(rows.map(row=>[row.label,row.value]),[['Notizen',2],['Erinnerungen',1],['Erinnerungsstatus',1]])
  assert.deepEqual(transferGroups({...snapshot,state:'paused',quotaFull:true}),rows)
  assert.deepEqual(transferGroups({...snapshot,state:'paused',blocked:1}),rows)
  for(const delta of [{state:'paused'},{state:'working'},{state:'offline'},{more:true},{sequence:9},
      {remoteCount:0},{remoteCount:5},{remoteByKind:undefined},{remoteByKind:{}},{remoteByKind:{note:4,invalid:1}},
      {remoteByKind:{note:4,task:0}},{remoteByKind:{note:'4'}},{remoteByKind:{note:4.5,task:-0.5}}]) {
    assert.deepEqual(transferGroups({...snapshot,...delta}),[])
  }
})

test('the sync badge requests transfer status without opening the connection manager',t=>{
  const original=globalThis.window
  t.after(()=>{ if(original===undefined)delete globalThis.window;else globalThis.window=original })
  const events=[]
  globalThis.window=new EventTarget()
  window.addEventListener('nexus-cloud-settings',event=>events.push(event.detail))
  openCloudSettings()
  assert.deepEqual(events,['sync'])
})

test('upload progress counts only sent and queued operations, never the cloud inventory or conflicts',()=>{
  const counts={remoteCount:457,uploaded:456,pending:114,blocked:24,conflicts:1}
  assert.deepEqual(uploadProgress(counts),{sent:456,total:570})
  assert.deepEqual(uploadProgress({uploaded:0,pending:2}),{sent:0,total:2})
  for(const delta of [{pending:0},{pending:-1},{uploaded:undefined},{uploaded:-2},{pending:1.5},
      {uploaded:Number.MAX_SAFE_INTEGER}]) assert.equal(uploadProgress({...counts,...delta}),undefined)
})

test('obstacles retain only per-type reason counts, never titles or keys',()=>{
  const note={kind:'note',reason:'size',key:'private',position:12}
  assert.deepEqual(obstacleGroups([note,{...note,reason:'id'},{kind:'event',reason:'schema'},note]),[
    {kind:'note',label:'Notizen',size:2,schema:0,id:1},
    {kind:'event',label:'Termine',size:0,schema:1,id:0},
  ])
  assert.deepEqual(obstacleGroups(),[])
})

test('both workspace menus retain unique suffixes across filtering and match an exact ID only',()=>{
  const rows=[a,b,{name:a.id,id:'33333333-2222-4333-8444-5555abcdefff'}]
  const labels=workspaceLabels(rows)
  assert.notEqual(labels.get(a.id),labels.get(b.id))
  assert.deepEqual(rows.filter(workspaceFilter(a.id.toUpperCase())),[a])
  assert.deepEqual(rows.filter(workspaceFilter(labels.get(a.id).split(' · ')[1])),[a])
})

test('C02 distinguishes journal count from free storage without a plan recommendation',async()=>{
  const { usageWarnings, quotaLabel } = await import('../../packages/nexus-core/src/cloud/transferUi.ts')
  const workspace={...a,journalBytes:12*1048576,journalByteLimit:256*1048576,
    accountJournalBytes:12*1048576,accountJournalByteLimit:1073741824,changeCount:10000,changeLimit:10000}
  const notices=usageWarnings(workspace)
  assert.equal(notices.length,1)
  assert.match(notices[0],/10\.000 von 10\.000 Änderungen/)
  assert.match(notices[0],/Löschungen/)
  assert.doesNotMatch(notices[0],/Tarif|Byte|Speicherlimit/)
  const space={...workspace,changeCount:9999}
  assert.deepEqual(usageWarnings(space),[])
  const journal={...space,journalBytes:space.journalByteLimit}
  const account={...space,accountJournalBytes:space.accountJournalByteLimit}
  assert.match(usageWarnings(journal)[0],/Workspace.+268\.435\.456 Byte/)
  assert.match(usageWarnings(account)[0],/Konto.+1\.073\.741\.824 Byte/)
  assert.equal(usageWarnings({...journal,accountJournalBytes:space.accountJournalByteLimit,changeCount:10000}).length,3)
  assert.deepEqual(usageWarnings({...space,journalBytes:undefined,changeLimit:-1}),[])
  assert.match(quotaLabel('workspace_changes'),/Änderungen/)
  assert.match(quotaLabel('workspace_bytes'),/Workspace/)
  assert.match(quotaLabel('account_bytes'),/Konto/)
  assert.doesNotMatch(quotaLabel(),/Konto|Workspace|Tarif/)
})
