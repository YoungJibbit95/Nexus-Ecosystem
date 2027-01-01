import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preparePost, acknowledge, mailStatus, selectAgent } from '../../packages/nexus-core/src/cloud/agentPost.ts'

test('interrupted send retries keep one message ID within one grant',()=>{
  const drafts=new Map([['a',{text:'  Stand heute? '}],['b',{text:'Stand heute?'}]])
  const post=preparePost(drafts,'a')
  assert.equal(post.text,'Stand heute?')
  assert.equal(preparePost(drafts,'a').id,post.id)
  assert.notEqual(preparePost(drafts,'b').id,post.id)
  assert.equal(acknowledge(drafts,'b',{messages:[post]}),false)
  assert.equal(acknowledge(drafts,'a',{messages:[{...post,text:'other'}]}),false)
  assert.equal(preparePost(drafts,'a').id,post.id)
  assert.equal(acknowledge(drafts,'a',{messages:[post]}),true)
  assert.equal(drafts.has('a'),false)
  assert.equal(drafts.has('b'),true)
})

test('receipts never erase newer drafts or bring back a revoked grant',()=>{
  const drafts=new Map([['agent',{text:'Frage 1'}]])
  const first=preparePost(drafts,'agent')
  drafts.get('agent').text='Frage 2'
  assert.equal(acknowledge(drafts,'agent',{messages:[first]}),true)
  assert.deepEqual(drafts.get('agent'),{text:'Frage 2'})
  const next=preparePost(drafts,'agent')
  assert.notEqual(first.id,next.id)
  drafts.get('agent').text='Frage 3'
  const updated=preparePost(drafts,'agent')
  assert.notEqual(next.id,updated.id)
  assert.equal(acknowledge(drafts,'agent',{messages:[next]}),false)
  drafts.clear()
  assert.equal(acknowledge(drafts,'agent',{messages:[updated]}),false)
  assert.equal(drafts.size,0)
})

test('message limits reject empty, overlong and control-character inputs before posting',()=>{
  for (const text of ['   ','\n\n','x\u0000y','x\ry','x\u007fy','x'.repeat(1201)]) {
    const drafts=new Map([['a',{text}]])
    assert.equal(preparePost(drafts,'a'),undefined)
    assert.equal(drafts.get('a').pending,undefined)
  }
  for(const text of ['a\tb\nc','x'.repeat(1200)]) {
    assert.equal(preparePost(new Map([['a',{text}]]),'a').text,text)
  }
})

test('messages retrieved by ChatGPT are still outstanding until a reply arrives',()=>{
  const messages=[{readAt:1,reply:'OK'},{readAt:1},{},{}]
  assert.deepEqual(mailStatus({messages}),{ready:2,retrieved:1,full:false})
  messages.push(...Array(5).fill({readAt:2}))
  assert.deepEqual(mailStatus({messages}),{ready:2,retrieved:6,full:true})
  messages[1].reply='OK'
  assert.deepEqual(mailStatus({messages}),{ready:2,retrieved:5,full:false})
})

test('never silently redirect a conversation to a different grant',()=>{
  const a={id:'a'}, b={id:'b'}
  assert.equal(selectAgent([],''),undefined)
  assert.equal(selectAgent([a],''),a)
  assert.equal(selectAgent([a,b],''),undefined)
  assert.equal(selectAgent([a,b],'b'),b)
  assert.equal(selectAgent([a],'b'),undefined)
})

test('direct mode is scoped to the current grant and never falls back to the plugin',()=>{
  const drafts=new Map([['a',{text:'Frage',direct:true}],['b',{text:'Frage'}]])
  const mail={autoReply:true,messages:[],events:[]}
  assert.equal(preparePost(drafts,'a'),undefined)
  assert.equal(preparePost(drafts,'a',{...mail,autoReply:false}),undefined)
  assert.equal(preparePost(drafts,'b',mail).autoReply,undefined)
  const direct=preparePost(drafts,'a',mail)
  assert.equal(direct.autoReply,true)
  assert.equal(preparePost(drafts,'a',mail).id,direct.id)
  assert.equal(acknowledge(drafts,'a',{messages:[{...direct}]}),false)
  drafts.get('a').direct=undefined
  assert.equal(preparePost(drafts,'a',mail),undefined)
  drafts.get('a').direct=true
  assert.equal(acknowledge(drafts,'a',{messages:[{...direct,autoStatus:'queued'}]}),true)
  assert.deepEqual(drafts.get('a'),{text:'',direct:true})
})

test('only plugin messages ask for retrieval, failed direct posts release capacity',()=>{
  const drafts=new Map([['a',{text:'Frage',direct:true}]])
  for (const autoStatus of ['queued','running']) {
    const mail={autoReply:true,messages:[...Array(7).fill({}),{autoStatus}]}
    assert.deepEqual(mailStatus(mail),{ready:7,retrieved:0,full:true})
    assert.equal(preparePost(drafts,'a',mail),undefined)
    mail.messages[7].autoStatus='failed'
    assert.deepEqual(mailStatus(mail),{ready:7,retrieved:0,full:false})
    assert.equal(preparePost(drafts,'a',mail).autoReply,true)
  }
})

const active=()=>{
  const now=Date.now()
  const workspace={id:'ws-a',name:'Projekt',planTier:'pro',agentEligible:true,connectionStatus:'ready'}
  const linked={auth:{account:'alpha',role:'developer',expiresAt:now+60000},workspace,signal:new AbortController().signal}
  const session={isLinked:current=>current===linked}
  const agent={name:'ChatGPT',id:'grant-a',status:'connected',agentEligible:true,workspaceWide:true,
    scopes:['notes:read'],expiresAt:new Date(now+60000).toISOString()}
  return {workspace,linked,session,agent,now}
}
const helpers=()=>import('../../packages/nexus-core/src/cloud/agentPost.ts')
test('chat requests stay bound to the exact linked session, active project and unexpired grant',async()=>{
  const {chatProblem}=await helpers()
  const {workspace,linked,session,agent,now}=active()
  assert.equal(chatProblem(session,linked,workspace,agent,now),undefined)
  assert.equal(chatProblem(session,linked,{...workspace,id:'ws-b'},agent,now),'target')
  assert.equal(chatProblem(session,{...linked,auth:{...linked.auth,account:'beta'}},workspace,agent,now),'target')
  assert.equal(chatProblem(session,linked,workspace,agent,now+60000),'login')
  for(const delta of [{status:'pending'},{agentEligible:false},{expiresAt:new Date(now).toISOString()},
      {scopes:['notes:write']},{scopes:['notes:read','unknown']}]) {
    assert.equal(chatProblem(session,linked,workspace,{...agent,...delta},now),'grant')
  }
  for(const connectionStatus of ['pending','disabled'])
    assert.equal(chatProblem(session,linked,{...workspace,connectionStatus},agent,now),'grant')
})

test('listing shared notes, reading, editing and creating are separate from listing projects',async()=>{
  const {noteCapabilities}=await helpers()
  const {agent}=active()
  assert.deepEqual(noteCapabilities(agent),{read:true,edit:false,create:false})
  assert.deepEqual(noteCapabilities({...agent,scopes:['notes:read','notes:create']}),{read:true,edit:false,create:true})
  const selected={...agent,workspaceWide:false}
  assert.deepEqual(noteCapabilities({...selected,scopes:['notes:create']}),{read:false,edit:false,create:true})
  assert.deepEqual(noteCapabilities({...selected,scopes:['notes:write']}),{read:false,edit:false,create:false})
  assert.deepEqual(noteCapabilities({...selected,scopes:['notes:read','notes:write']}),{read:true,edit:true,create:false})
})

test('an unavailable mailbox tool never means that authentication has expired',async()=>{
  const {chatFailure,mailPrompt}=await helpers()
  assert.equal(chatFailure(Error('unauthorized')),'login')
  assert.equal(chatFailure({code:'expired'}),'login')
  assert.equal(chatFailure({code:'forbidden'}),'grant')
  assert.equal(chatFailure(Error('offline')),undefined)
  assert.equal(chatFailure(Error('unavailable')),undefined)
  assert.match(mailPrompt,/read_agent_messages/)
  assert.match(mailPrompt,/reply_agent_message/)
  assert.match(mailPrompt,/fehlt/i)
  assert.doesNotMatch(mailPrompt,/ws-a|grant-a|alpha/)
})
