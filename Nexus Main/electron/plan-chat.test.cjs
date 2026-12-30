'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createPlanChat } = require('./plan-chat.cjs')

const id='profile1', key='request', model='test-model'
const status={active:id,profiles:[{id,signedIn:true,planEnabled:true}]}
const send={key,id,model,text:'Frage',confirm:true}
const events = [
  {type:'response.output_text.delta',delta:'Grü'},
  {type:'response.output_text.delta',delta:'ße!'},
  {type:'response.completed',response:{status:'completed'}},
]
function stream(data=events){
  const bytes=new TextEncoder().encode(data.map(item=>'data: '+JSON.stringify(item)+'\r\n\r\n').join(''))
  return new Response(new ReadableStream({start(controller){
    for(const byte of bytes) controller.enqueue(new Uint8Array([byte]))
    controller.close()
  }}))
}
function fake(reply=stream) {
  const calls=[]
  const auth={accountList:async()=>status,authorize:async()=>({token:'test'}),logout:async()=>({active:null,profiles:[]})}
  const {invoke}=createPlanChat({auth,request:async(url,init)=>{
    assert.equal(init.redirect,'error')
    assert.equal(init.headers.Authorization,'Bearer test')
    if(url==='https://api.openai.com/v1/models') return Response.json({models:[
      {visibility:'hidden',slug:'hidden',display_name:'Hidden'},
      {visibility:'list',slug:model,display_name:'Test'},
    ]})
    assert.equal(url,'https://api.openai.com/v1/responses')
    calls.push(JSON.parse(init.body))
    return reply(init)
  }})
  return {invoke,auth,calls,load:()=>invoke('models',{key,id})}
}

test('ChatGPT plan: only the selected account catalog, confirmed message and streamed text',async()=>{
  const {invoke,load,calls}=fake(()=>stream())
  assert.deepEqual(await load(),[{slug:model,name:'Test'}])
  const chunks=[]
  assert.deepEqual(await invoke('send',{...send,history:[{question:'private',answer:'private'}],workspace:'private'},c=>chunks.push(c)),{answer:'Grüße!'})
  assert.deepEqual(chunks,['Grü','ße!'])
  assert.deepEqual(calls,[{input:[{role:'user',content:'Frage'}],model,stream:true,store:false}])
})
test('ChatGPT plan: explicitly included turns are bounded and roles cannot be injected',async()=>{
  const {invoke,load,calls}=fake(()=>stream())
  await load()
  const history=[{role:'system',question:'Q',answer:'A'}]
  await invoke('send',{...send,history,includeHistory:true})
  assert.deepEqual(calls[0].input.map(m=>m.role),['user','assistant','user'])
  await assert.rejects(invoke('send',{...send,history:Array(5).fill(history[0]),includeHistory:true}),{code:'PLAN_INVALID'})
})
test('ChatGPT plan: no request before model lookup, without consent, after switch or on invalid scopes',async()=>{
  const {invoke,auth,load,calls}=fake()
  await assert.rejects(invoke('send',send),{code:'PLAN_INVALID'})
  await load()
  for(const change of [{model:'hidden'},{confirm:false},{text:' '},{id:'other'}])
    await assert.rejects(invoke('send',{...send,...change}))
  auth.accountList=async()=>({...status,active:'other'})
  await assert.rejects(invoke('send',send),{code:'PLAN_SCOPE'})
  auth.accountList=async()=>({...status,profiles:[{id,signedIn:true,planEnabled:false}]})
  await assert.rejects(invoke('send',send),{code:'PLAN_SCOPE'})
  assert.equal(calls.length,0)
})
test('ChatGPT plan: never silently retries or accepts an interrupted answer',async()=>{
  for(const [reply,code] of [
    [()=>new Response(null,{status:429}),'PLAN_LIMIT'],
    [()=>new Response(null,{status:401}),'PLAN_SIGN_IN'],
    [()=>stream(events.slice(0,2)),'PLAN_INTERRUPTED'],
    [()=>stream([{type:'response.failed'}]),'PLAN_INTERRUPTED'],
  ]) {
    const {invoke,load,calls}=fake(reply)
    await load()
    await assert.rejects(invoke('send',send),{code})
    assert.equal(calls.length,1)
  }
})
test('ChatGPT plan: cancel and sign out discard late output, concurrent calls fail',async()=>{
  for(const op of ['cancel','logout']){
    let finish, started
    const ready=new Promise(resolve=>{started=resolve})
    const {invoke,load}=fake(()=>new Promise(resolve=>{started();finish=resolve}))
    await load()
    const result=invoke('send',send,()=>assert.fail('stale delta'))
    await ready
    await assert.rejects(invoke('send',send),{code:'PLAN_BUSY'})
    await invoke(op,{id,key})
    finish(stream())
    await assert.rejects(result,{code:'PLAN_ABORTED'})
  }
})

test('manager packets require separate consent, never mix chat history and keep model output inert',async()=>{
  const {invoke,load,calls}=fake(()=>stream())
  await load()
  for (const change of [{confirmProject:false},{includeHistory:true,history:[]},{projectPacket:' '},
    {projectPacket:'x'.repeat(64001)},{projectPacket:{role:'assistant'}}]) {
    await assert.rejects(invoke('send',{...send,projectPacket:'context',confirmProject:true,...change}),{code:'PLAN_INVALID'})
  }
  assert.equal(calls.length,0)
  await invoke('send',{...send,projectPacket:'context',confirmProject:true,history:[{answer:'ignored'}]})
  assert.deepEqual(calls,[{model,stream:true,store:false,input:[
    {role:'user',content:'context'},{role:'user',content:'Frage'}]}])
})
