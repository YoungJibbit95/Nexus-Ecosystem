'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID,randomBytes}=require('node:crypto')
const {createBetaHost,createVault}=require('./cloud-beta.cjs')
const fixture=(role='developer')=>{
  let saved=null
  const vault={load:()=>structuredClone(saved),save:value=>{saved=structuredClone(value)},clear:()=>{saved=null}}
  const user=randomUUID(),token=randomUUID(),workspace=randomUUID(),grant=randomUUID(),code=randomBytes(16).toString('hex')
  const expiry=Date.now()+3600000, expiresAt=new Date(expiry).toISOString()
  const session={userId:user,username:'Test',cloudRole:role,emailVerified:true,cloudEligible:true,
    expiresAt:expiry,deviceVerificationRequired:true,deviceVerified:true}
  const keys={identifier:'Example',password:randomUUID()}
  const prompt=async()=>({...keys})
  const cloud='/api/cloud/v1', prefix=cloud+'/workspaces/'+workspace
  const devices=[],connections=[],calls=[]
  const api=async(method,path,credential,body,id)=>{
    calls.push({method,path})
    if(path==='/auth/login') {
      assert.equal(credential,undefined)
      assert.deepEqual(body,{...keys,rememberSession:false})
      session.deviceId=id
      return {status:200,body:{ok:true,user:{id:user},token,deviceId:id}}
    }
    if (path.startsWith(cloud+'/changes')) {
      assert.equal(credential,devices[0].token)
      if(api.journal)return api.journal()
      return {status:200,body:{ok:true,item:{version:1},token}}
    }
    assert.equal(credential,token)
    if(path==='/api/v1/session') {
      if(api.offline)throw Error('disconnected')
      assert.equal(id,session.deviceId)
      return {status:200,body:{ok:true,session}}
    }
    if(path==='/auth/logout')return {status:api.logout||200,body:{ok:true}}
    const ok=item=>({status:200,body:{ok:true,item}})
    if(api.throttle && [cloud+'/workspaces',prefix+'/connections'].includes(path))return api.throttle
    if(path===cloud+'/workspaces')return ok([{id:workspace,name:'Test',...api.usage}])
    if(path===prefix+'/devices') {
      if(method==='GET')return ok(devices)
      const row={...body,id:randomUUID(),token:'nd_'+randomBytes(32).toString('base64url'),expiresAt}
      devices.push(row)
      return ok(row)
    }
    if(path===prefix+'/connections'){
      if(api.denyConnection)return {status:403,body:{ok:false}}
      if(method==='GET')return ok(connections)
      if(body.conversation) {
        api.last=body
        return ok(api.mail)
      }
      const row={id:grant,name:'ChatGPT',status:'pending',code,expiresAt,scopes:body.scopes,workspaceWide:body.workspaceWide,token}
      connections.push(row)
      return ok(row)
    }
    if(method==='DELETE')return ok({id:path.split('/').pop(),revoked:true})
    throw Error('unexpected route')
  }
  const restart=()=>createBetaHost(vault,prompt,api)
  return {restart,host:restart(),api,calls,session,workspace,user,grant,code,token,devices,connections,scope:{account:user,workspace}}
}

for(const role of ['developer','admin','owner'])test('server role, restart and consent: '+role,async()=>{
  const {host,scope,restart,session,user,devices}=fixture(role)
  assert.equal(await host('current'),null)
  assert.deepEqual(await host('login'),{account:user,username:'Test',role,expiresAt:session.expiresAt})
  await assert.rejects(host('devices',{...scope,account:randomUUID()}),/unauthorized/)
  const open=await host('open',scope)
  await assert.rejects(host('pair',open),/invalid/)
  const paired=await host('pair',{...open,consent:true})
  const restored=restart()
  assert.equal((await restored('current')).account,user)
  const recovered=await restored('open',scope)
  assert.equal(recovered.device,paired.device)
  assert.equal(devices.length,1)
  assert.equal(JSON.stringify(await restored('devices',scope)).includes(devices[0].token),false)
  const result=await restored('push',{...recovered,mutation:{key:randomUUID()}})
  assert.deepEqual(result,{status:200,body:{ok:true,item:{version:1}}})
  await restored('revokeDevice',{...scope,id:paired.device})
  await assert.rejects(restored('pull',{...recovered,cursor:'0',limit:1}),/unauthorized/)
})

test('normal user, missing eligibility and unverified device fail closed',async()=>{
  for(const denial of [{cloudRole:'viewer'},{cloudEligible:false},{deviceVerified:false},{emailVerified:false}]) {
    const {host,session,restart}=fixture()
    Object.assign(session,denial)
    await assert.rejects(host('login'),/forbidden/)
    assert.equal(await restart()('current'),null)
  }
})

test('connection permissions cannot terminate a verified account or silently retry the original action',async()=>{
  const {host,api,scope,calls,session,restart}=fixture()
  await host('login')
  api.denyConnection=true
  await assert.rejects(host('createConnection',{...scope,scopes:['notes:read','notes:create','notes:write','planning:propose'],workspaceWide:true,noteIds:[]}),/connection-denied/)
  assert.equal(calls.filter(v=>v.path.endsWith('/connections')).length,1)
  assert.equal((await restart()('current')).account,scope.account)
  api.offline=true
  await assert.rejects(host('connections',scope),/offline/)
  api.offline=false
  assert.equal((await restart()('current')).account,scope.account)
  session.cloudEligible=false
  await assert.rejects(host('connections',scope),/forbidden/)
  assert.equal(await restart()('current'),null)
})

test('offline refresh preserves vault, role withdrawal removes it',async()=>{
  const {api,session,host,scope,restart}=fixture()
  await host('login')
  api.offline=true
  await assert.rejects(host('refresh',scope),/offline/)
  api.offline=false
  assert.equal((await restart()('current')).account,scope.account)
  session.cloudEligible=false
  await assert.rejects(host('refresh',scope),/forbidden/)
  assert.equal(await restart()('current'),null)
})

test('logout before a delayed response drops the reply and sealed state even if the server is offline',async()=>{
  const {host,api,scope,restart}=fixture()
  await host('login')
  const h=await host('open',scope)
  Object.assign(h,await host('pair',{...h,consent:true}))
  let release
  api.journal=()=>new Promise(resolve=>{release=resolve})
  api.logout=503
  const pending=host('pull',{...h,cursor:'0',limit:1})
  await assert.rejects(host('signOut',scope),/unavailable/)
  release({status:200,body:{ok:true,item:{version:1}}})
  await assert.rejects(pending,/unauthorized/)
  assert.equal(await restart()('current'),null)
})

test('only explicit notes and delegated scopes, code on creation only',async()=>{
  const {host,scope,grant,code,token,calls}=fixture()
  await host('login')
  const count=calls.length
  for(const [scopes,noteIds] of [[['admin'],[]],[['notes:write'],['1']],[['notes:read'],[]],
    [['notes:read'],['1','1']],[['drafts:write'],['x']],[['notes:read'],Array.from({length:33},(_,i)=>String(i))]]) {
    await assert.rejects(host('createConnection',{...scope,scopes,noteIds}),/invalid/)
  }
  assert.equal(calls.length,count)
  const created=await host('createConnection',{...scope,scopes:['notes:read','notes:write'],noteIds:['1']})
  assert.equal(created.code,code)
  assert.equal(JSON.stringify(created).includes(token),false)
  const list=await host('connections',scope)
  assert.equal(list.items[0].status,'pending')
  assert.equal(JSON.stringify(list).includes(code),false)
  await host('revokeConnection',{...scope,id:grant})
  assert.ok(calls.at(-1).path.endsWith('/connections/'+grant))
})

test('admin setup and full workspace sharing require the complete explicit permission set',async()=>{
  const {host,scope,session,api}=fixture('admin')
  session.agentPlanTier='admin'
  assert.equal((await host('login')).agentPlanTier,'admin')
  api.usage={agentEligible:true,planTier:'admin',accountJournalBytes:72,accountJournalByteLimit:1073741824}
  const {items:[workspace]}=await host('workspaces',{account:scope.account})
  assert.equal(workspace.planTier,'admin')
  assert.equal(workspace.accountJournalBytes,72)
  assert.equal(workspace.accountJournalByteLimit,1073741824)
  const scopes=['notes:read','notes:write','planning:propose','notes:create']
  const all={...scope,scopes,noteIds:[],workspaceWide:true}
  for(const patch of [{workspaceWide:false},{workspaceWide:'true'},{noteIds:['x']},{scopes:scopes.slice(1)}])
    await assert.rejects(host('createConnection',{...all,...patch}),/invalid/)
  const grant=await host('createConnection',all)
  assert.equal(grant.workspaceWide,true)
  const {items:[saved]}=await host('connections',scope)
  assert.equal(saved.workspaceWide,true)
  assert.equal(saved.code,undefined)
})

test('workspace OAuth may narrow a four-scope request without narrowing its coverage',async()=>{
  const {host,scope,connections}=fixture()
  await host('login')
  const optional=['notes:write','notes:create','planning:propose']
  const all={...scope,scopes:['notes:read',...optional],workspaceWide:true,noteIds:[]}
  await host('createConnection',all)
  assert.deepEqual(connections[0].scopes,all.scopes)
  for(let mask=0;mask<8;mask++){
    const scopes=['notes:read',...optional.filter((_,index)=>mask & (1<<index))]
    if(mask!==7)await assert.rejects(host('createConnection',{...all,scopes}),/invalid/)
    Object.assign(connections[0],{status:'connected',agentEligible:true,scopes})
    const {items:[saved]}=await host('connections',scope)
    assert.equal(saved.workspaceWide,true)
    assert.equal(saved.agentEligible,true)
    assert.equal(saved.code,undefined)
    assert.deepEqual(saved.scopes,scopes)
  }
})

test('hub projects only plan counters and validated messages for the selected connection',async()=>{
  const {host,scope,grant,api,token}=fixture()
  await host('login')
  api.usage={kind:'personal',agentEligible:true,planTier:'pro',journalBytes:51,changeLimit:10000,token}
  const {items:[workspace]}=await host('workspaces',{account:scope.account})
  assert.equal(workspace.agentEligible,true)
  assert.equal(workspace.journalBytes,51)
  assert.ok(!('token' in workspace))
  const id=randomUUID(),at=Date.now()
  const msg={...scope,conversation:'send',connectionId:grant,messageId:id,text:'Test',token}
  api.mail={messages:[{id,text:'Test',at,token}],events:[{name:'read_note',at,token}]}
  const result=await host('connections',msg)
  assert.deepEqual(api.last,{connectionId:grant,conversation:'send',messageId:id,text:'Test'})
  assert.equal(result.mail.messages[0].id,id)
  assert.equal(JSON.stringify(result).includes(token),false)
  for (const patch of [{text:''},{text:'a'.repeat(1201)},{decision:'accept'},{connectionId:'bad'},{conversation:'other'}])
    await assert.rejects(host('connections',{...msg,...patch}),/invalid/)
  api.mail.messages[0].id='invalid'
  await assert.rejects(host('connections',msg),/invalid/)
})

test('direct replies require an explicit boolean send option and a typed response',async()=>{
  const {host,scope,grant,api,token}=fixture()
  await host('login')
  const id=randomUUID(),at=Date.now()
  const msg={...scope,conversation:'send',connectionId:grant,messageId:id,text:'Frage',autoReply:true,token}
  const row={id,text:msg.text,at,token}
  for (const autoStatus of ['queued','running','failed','answered']) {
    const reply=autoStatus==='answered'?{reply:'Antwort',repliedAt:at+10}:{}
    api.mail={messages:[{...row,autoStatus,...reply}],events:[],autoReply:true,token}
    const {mail}=await host('connections',msg)
    assert.deepEqual(api.last,{connectionId:grant,conversation:'send',messageId:id,text:'Frage',autoReply:true})
    assert.equal(mail.autoReply,true)
    assert.equal(mail.messages[0].autoStatus,autoStatus)
    assert.equal(mail.messages[0].reply,reply.reply)
    assert.equal(JSON.stringify(mail).includes(token),false)
  }
  for(const patch of [{autoReply:1},{autoReply:'true'},{autoReply:false},{conversation:'poll'},{conversation:'clear'}]) {
    const last=api.last
    await assert.rejects(host('connections',{...msg,...patch}),/invalid/)
    assert.equal(api.last,last)
  }
  for (const patch of [{autoStatus:'other'},{autoStatus:'answered'},{autoStatus:'queued',reply:'ok',repliedAt:at}]) {
    api.mail.messages=[{...row,...patch}]
    await assert.rejects(host('connections',msg),/invalid/)
  }
  api.mail={events:[],messages:[],autoReply:'true'}
  await assert.rejects(host('connections',msg),/invalid/)
})

test('OS encryption is mandatory',()=>{
  const vault=createVault({app:{getPath:()=>'.'},safeStorage:{isEncryptionAvailable:()=>false}})
  assert.throws(()=>vault.load(),{message:'keychain'})
  assert.throws(()=>vault.save({}),{message:'keychain'})
})

test('workspace reading requires the matching live capability and never requests writing',async()=>{
  const {host,scope,api,connections}=fixture()
  await host('login')
  const input={...scope,scopes:['notes:read'],workspaceWide:true,noteIds:[],workspaceReadOnly:true}
  for(const usage of [{},{workspaceReadOnly:'true'},{workspaceReadOnly:true,connectionStatus:'disabled'}]){
    api.usage={agentEligible:true,planTier:'pro',...usage}
    await assert.rejects(host('createConnection',input),/invalid/)
  }
  assert.equal(connections.length,0)
  api.usage={agentEligible:true,planTier:'pro',workspaceReadOnly:true,connectionStatus:'ready'}
  const {items:[workspace]}=await host('workspaces',{account:scope.account})
  assert.equal(workspace.workspaceReadOnly,true)
  assert.equal(workspace.connectionStatus,'ready')
  const granted=await host('createConnection',input)
  assert.equal(granted.workspaceWide,true)
  assert.deepEqual(granted.scopes,['notes:read'])
  assert.deepEqual(connections[0].scopes,['notes:read'])
})

test('Daily refuses enrollment, probes only an explicit 403 and logs out without retaining a token', async()=>{
  const {Script}=require('node:vm')
  const script=new Script(require('node:fs').readFileSync(require('node:path').join(__dirname,'cloud-beta.cjs'),'utf8'))
  const blocked=(reason,code='forbidden')=>({ok:false,error:{code,reason}})
  for(const [expected,diagnostic,status=403,enroll=403] of [
    ['pending-email',blocked('email')],
    ['pending-role',blocked('role')],
    ['pending-device',blocked('device')],
    ['forbidden',blocked('unknown')],
    ['forbidden',blocked(['role'])],
    ['forbidden',blocked('email','invalid')],
    ['forbidden',{...blocked('role'),ok:true}],
    ['forbidden',{...blocked('role'),extra:'X'.repeat(1024)}],
    ['forbidden',blocked('email'),200],
    ['forbidden',blocked('role'),401],
    ['forbidden',null],
    ['unauthorized',blocked('device'),403,401],
  ]) {
    const original='nxt_'+randomBytes(24).toString('base64url')
    let saved
    const vault={load:()=>saved,save:v=>{saved=structuredClone(v)},clear:()=>{saved=undefined}}
    const calls=[]
    const fetch=async(url,{method,headers,body,redirect,credentials})=>{
      const path=new URL(url).pathname
      calls.push({url,method,headers,body,redirect,credentials})
      if(path==='/auth/login')return Response.json({ok:true,user:{id:'example'},deviceId:saved.deviceId,token:original})
      if(path==='/api/cloud/v1/enroll')return Response.json(blocked('email'),{status:enroll})
      if(path==='/api/cloud/v1/account') {
        if(!diagnostic)throw Error('offline')
        return Response.json(diagnostic,{status})
      }
      return Response.json({ok:true})
    }
    const app={exports:{}}
    script.runInNewContext({module:app,URL,Buffer,TextDecoder,AbortSignal,fetch,process:{versions:{electron:'test'}},
      require:id=>id==='../package.json'?{name:'nexus-private-daily'}:require(id)})
    const host=app.exports.createBetaHost(vault,async()=>({identifier:'example',password:randomUUID()}))
    await assert.rejects(host('login'),{message:expected})
    assert.equal(await host('current'),null)
    assert.deepEqual(Object.keys(saved),['deviceId'])
    assert.deepEqual(calls.map(c=>c.method+' '+c.url),[
      'POST https://nexus-api.cloud/auth/login',
      'POST https://nexus-api.cloud/api/cloud/v1/enroll',
      ...(enroll===403?['GET https://nexus-api.cloud/api/cloud/v1/account']:[]),
      'POST https://nexus-api.cloud/auth/logout',
    ])
    for(const c of calls.slice(1)) {
      assert.equal(c.headers.Authorization,'Bearer '+original)
      assert.equal(c.credentials,'omit')
      assert.equal(c.redirect,'error')
      assert.equal(c.body,c.method==='GET'?undefined:'{}')
      if(c.method==='GET')assert.equal(c.headers['X-Nexus-Device-Id'],saved.deviceId)
    }
  }
})

test('native vault failures reach the isolated renderer as distinct safe codes without clearing a session',async()=>{
  const {Script}=require('node:vm')
  const {readFileSync}=require('node:fs')
  const path=require('node:path')
  const {pathToFileURL}=require('node:url')
  const host=new Script(readFileSync(path.join(__dirname,'cloud-beta.cjs'),'utf8'))
  const preload=new Script(readFileSync(path.join(__dirname,'../preload.cjs'),'utf8'))
  const origin=pathToFileURL(path.resolve(__dirname,'../dist/index.html')).href
  const fail=code=>()=>{throw Object.assign(Error('private OS details'),{code})}
  const installed=JSON.stringify({deviceId:randomUUID()})
  for(const [code,op,overrides,files] of [
    ['keychain','current',{isEncryptionAvailable:()=>false}],
    ['keychain','login',{getSelectedStorageBackend:()=> 'basic_text'}],
    ['keychain','profile',{isEncryptionAvailable:fail('EACCES')}],
    ['keychain','current',{decryptString:fail('ERR_DECRYPT')}],
    ['keychain','login',{encryptString:fail('ERR_ENCRYPT')}],
    ['session-damaged','current',{decryptString:()=>'{invalid'}],
    ['session-damaged','current',{decryptString:()=>'null'}],
    ['session-damaged','current',{decryptString:()=>JSON.stringify({deviceId:randomUUID(),account:'a'})}],
    ['session-damaged','login',{}, {readFileSync:()=>Buffer.alloc(0)}],
    ['storage-read','login',{}, {readFileSync:fail('EACCES')}],
    ['storage','login',{}, {writeFileSync:fail('ENOSPC')}],
  ]) {
    const fs={readFileSync:()=>Buffer.from('synthetic'),...files}
    const electron={app:{getPath:()=>'.',isPackaged:false},safeStorage:{isEncryptionAvailable:()=>true,
      getSelectedStorageBackend:()=>'gnome_libsecret',decryptString:()=>installed,
      encryptString:()=>Buffer.from('synthetic'),...overrides}}
    let invoke,api,unexpected=0
    fs.unlinkSync=fs.renameSync=()=>{unexpected++}
    const app={exports:{}}
    host.runInNewContext({module:app,__dirname,Buffer,process:{versions:{},platform:'linux',argv:['--cloud-beta']},
      require:id=>id==='node:fs'?fs:require(id)})
    app.exports.registerBeta(()=>null,(_channel,_window,run)=>{invoke=run},electron)
    const ipcRenderer={invoke:async(channel,method,input)=>{
      assert.equal(channel,'cloud:beta')
      return invoke({senderFrame:{url:origin}},method,input)
    }}
    const contextBridge={exposeInMainWorld:(_name,value)=>{api=value}}
    preload.runInNewContext({require:()=>({ipcRenderer,contextBridge}),process:{argv:['--nexus-cloud-beta']}})
    await assert.rejects(api.cloudBeta[op](),{message:code,code})
    assert.equal(unexpected,0)
    ipcRenderer.invoke=async()=>({error:'private OS details'})
    await assert.rejects(api.cloudBeta.current(),{message:'unavailable',code:'unavailable'})
  }
})

test('temporary keychain errors allow a clean retry of the original record',async()=>{
  let locked=true
  const deviceId=randomUUID()
  const vault={load(){
    if (locked) throw Error('keychain')
    return {deviceId}
  }}
  const call=createBetaHost(vault)
  await assert.rejects(call('profile'),{message:'keychain'})
  locked=false
  assert.equal((await call('profile')).deviceSuffix,deviceId.slice(-6))
  assert.equal(await call('current'),null)
})

test('a destroyed or reloaded renderer releases its workspace handle but keeps the paired credential', async()=>{
  const {host,scope,devices}=fixture()
  await host('login')
  const first=await host('open',scope)
  const {device}=await host('pair',{...first,consent:true})
  await assert.rejects(host('open',scope),/workspace-busy/)
  host.releaseDocument()
  const next=await host('open',scope)
  assert.equal(next.device,device)
  assert.notEqual(first.session,next.session)
  await assert.rejects(host('close',first),/unauthorized/)
  await assert.rejects(host('pull',{...first,device,cursor:'0',limit:1}),/unauthorized/)
  assert.equal((await host('pull',{...next,cursor:'0',limit:1})).status,200)
  assert.equal(devices.length,1)
  await host('close',next)
})

test('in-flight open from a retired document cannot occupy the new workspace slot',async()=>{
  const {host,scope}=fixture()
  await host('login')
  const pending=host('open',scope)
  host.releaseDocument()
  await assert.rejects(pending,/unauthorized/)
  assert.equal((await host('open',scope)).device,null)
})

test('workspace, connection and journal calls distinguish request throttling from a full quota', async () => {
  const {host,scope,api}=fixture()
  await host('login')
  const h=await host('open',scope)
  Object.assign(h,await host('pair',{...h,consent:true}))
  api.throttle={status:429,body:{ok:false,error:{code:'rate_limited',retryAfterSeconds:8}}}
  api.journal=()=>api.throttle
  for (const [op,input] of [['workspaces',{account:scope.account}],['connections',scope]]) {
    await assert.rejects(host(op,input),{message:'rate_limited',retryAfterSeconds:8})
  }
  assert.deepEqual((await host('pull',{...h,cursor:'0',limit:1})).body.error,api.throttle.body.error)
  api.throttle={status:429,body:{ok:false,error:{code:'full'}}}
  await assert.rejects(host('workspaces',{account:scope.account}),/full/)
  await assert.rejects(host('connections',scope),/full/)
  api.throttle=undefined
  assert.equal((await host('workspaces',{account:scope.account})).items.length,1)
  assert.deepEqual((await host('connections',scope)).items,[])
})
