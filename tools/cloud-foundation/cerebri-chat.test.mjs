import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatPlanning, permitsPlanning, timeDraft, timeTransfer, isTimeMessage } from '../../packages/nexus-core/src/cloud/cerebriChat.ts'
import { beginSyncStatus, scopedSyncStatus } from '../../packages/nexus-core/src/cloud/syncStatus.ts'

const when = minute => new Date(Date.UTC(2099, 0, 3, 10, minute)).toISOString()
const solution = {
  status:'solution', isCurrent:()=>true, durationMinutes:30, timeZone:'Europe/Berlin', bestFound:true,
  slots:[0,30,60,90].map(t=>({start:when(t),end:when(t+30),id:'slot-secret',evidence:['private']})),
  task:'private-task', busy:['private-event'], requestId:'private-id',
}
const mail={autoReply:true,messages:[],events:[]}
const empty={pending:0,waiting:0,more:false,conflicts:[]}
function fixture(client='main') {
  const owner=Symbol(), report=beginSyncStatus(owner)
  report.complete(empty)
  const controller=new AbortController()
  const tasks=[{id:'secret-task',title:'private',updated:when(0)}]
  const planning={generation:'doc',revision:4}
  const channel={workspace:'local-scope',remote:'remote',account:'person',device:'device',client}
  const source=chatPlanning('local-scope',channel,{
    tasks:()=>tasks,document:()=>planning,capture:()=>structuredClone({tasks,planning}),
    sync:()=>scopedSyncStatus(owner),blocked:()=>false,subscribe:()=>()=>{},
  })
  const auth={account:'person',role:'developer',expiresAt:Date.now()+120000}
  const workspace={id:'remote',agentEligible:true,planTier:'pro'}
  const agent={name:'ChatGPT',id:'grant',status:'connected',agentEligible:true,workspaceWide:true,
    scopes:['notes:read'],expiresAt:new Date(auth.expiresAt).toISOString()}
  const linked={device:'device',signal:controller.signal,workspace,auth,runtime:{chatPlanning:source}}
  const calls=[]
  const native={
    workspaces:async req=>{calls.push(req);return {items:[workspace]}},
    connections:async req=>{calls.push(req);return {items:[agent]}},
    devices:async req=>{calls.push(req);return {items:[{id:'device',client,expiresAt:agent.expiresAt}]}},
  }
  const session={client,native,isLinked:value=>value===linked,refresh:async()=>auth}
  const ctx={linked,workspace,agent,session}
  return {source,report,controller,tasks,planning,channel,ctx,calls}
}

test('planning is opt-in and limited to the exact active, explicitly shared workspace and device',()=>{
  for (const client of ['main','mobile']) {
    const {ctx,source,channel,calls}=fixture(client)
    assert.ok(permitsPlanning(ctx))
    assert.ok(source.open(ctx))
    assert.deepEqual(calls,[])
    for (const patch of [{workspaceWide:false},{scopes:['planning:propose']},{agentEligible:false},{status:'pending'}]) {
      assert.equal(source.open({...ctx,agent:{...ctx.agent,...patch}}),undefined)
    }
    for (const patch of [{id:'other'},{agentEligible:false},{connectionStatus:'disabled'}]) {
      assert.equal(source.open({...ctx,workspace:{...ctx.workspace,...patch}}),undefined)
    }
    for (const field of ['workspace','remote','account','device','client']) {
      const before=channel[field]
      channel[field]='other'
      assert.equal(source.open(ctx),undefined)
      channel[field]=before
    }
    ctx.session.main={project:{id:'local'},links:{check(){throw Error('unpaired')}}}
    assert.equal(source.open(ctx),undefined)
  }
})

test('a replaced sync owner, offline state, partial sync and changed planning invalidate snapshots',()=>{
  for(const change of [
    f=>f.report.phase('paused'), f=>f.report.phase('offline'), f=>f.report.complete({...empty,pending:1}),
    f=>f.report.complete({...empty,conflicts:[{}]}), ()=>beginSyncStatus().complete(empty),
    f=>f.tasks[0].title='changed', f=>f.planning.revision++, f=>f.planning.generation='fresh',
    f=>f.controller.abort(), f=>f.ctx.session.isLinked=()=>false, f=>f.ctx.linked.auth.expiresAt=Date.now(),
    f=>f.ctx.linked.auth.role='owner', f=>f.ctx.linked.auth={...f.ctx.linked.auth},
  ]) {
    const f=fixture()
    const capture=f.source.open(f.ctx)
    assert.ok(capture.current())
    change(f)
    assert.equal(capture.current(),false)
  }
})

test('the draft projects at most three times without task data, IDs or busy intervals',()=>{
  const draft=timeDraft(solution)
  assert.ok(isTimeMessage(draft.text))
  assert.equal(draft.text.split('\n').length,6)
  assert.equal(draft.until,Date.parse(when(0)))
  assert.match(draft.text,/30 Min · Europe\/Berlin/)
  assert.match(draft.text,/Suche begrenzt/)
  assert.match(draft.text,/nichts buchen/)
  assert.doesNotMatch(draft.text,/private|secret|2099-01-03T/)
  for (const patch of [{isCurrent:()=>false},{timeZone:'UTC\nprivate'},{durationMinutes:31},{slots:[]},
    {slots:[{start:when(0),end:'invalid'}]},{slots:[{start:new Date(0).toISOString(),end:new Date(1800000).toISOString()}]}]) {
    assert.equal(timeDraft({...solution,...patch}),undefined)
  }
})

test('direct and plugin handoffs preserve the chosen delivery mode and check access without sending text',async()=>{
  for (const direct of [true,false]) {
    const {source,ctx,calls}=fixture()
    const draft=timeDraft(solution)
    const capture=source.open(ctx)
    const transfer=timeTransfer(ctx,capture,()=>true,draft,direct,mail)
    assert.equal(transfer.post.text,draft.text)
    assert.equal(transfer.post.autoReply,direct || undefined)
    assert.deepEqual(calls,[])
    assert.ok(await transfer.verify())
    assert.deepEqual(calls,[{account:'person'},...Array(2).fill({account:'person',workspace:'remote'})])
    assert.equal(timeTransfer(ctx,capture,()=>true,draft,direct,{...mail,messages:Array(8).fill({})}),undefined)
    assert.equal(timeTransfer(ctx,capture,()=>true,draft,true,{...mail,autoReply:undefined}),undefined)
  }
})

test('no handoff after closing or changing a task during authorization, revocation or permission failure',async()=>{
  for(const change of [
    f=>f.live=false, f=>f.controller.abort(), f=>f.tasks[0].updated=when(1),
    f=>f.ctx.session.native.connections=async()=>({items:[]}),
    f=>f.ctx.session.native.devices=async()=>({items:[]}),
    f=>f.ctx.session.native.workspaces=async()=>({items:[{...f.ctx.workspace,agentEligible:false}]}),
    f=>f.ctx.session.native.connections=async()=>({items:[{...f.ctx.agent,workspaceWide:false}]}),
    f=>f.ctx.session.native.connections=async()=>{throw Error('offline')},
  ]) {
    const f={...fixture('mobile'),live:true}
    const transfer=timeTransfer(f.ctx,f.source.open(f.ctx),()=>f.live,timeDraft(solution),false,mail)
    const pending=transfer.verify()
    change(f)
    assert.equal(await pending,false)
  }
})
