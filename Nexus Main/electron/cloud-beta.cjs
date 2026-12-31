'use strict'

// Only explicitly packaged beta applications can select a service. No renderer-supplied origins, headers, credentials, or paths.
const {randomUUID}=require('node:crypto')
const {pathToFileURL}=require('node:url')
const fs=require('node:fs')
const path=require('node:path')
const root='/api/cloud/v1'
const allowed=['drafts:write','notes:read','notes:write','notes:create','planning:propose']
const errors={400:'invalid',401:'unauthorized',403:'forbidden',404:'missing',409:'conflict',410:'expired',429:'full',503:'unavailable'}
const safeErrors=new Set([...Object.values(errors),'rate_limited','workspace-busy','offline','cancelled','storage','storage-read','keychain','session-damaged','connection-denied','disabled','pending-device','pending-email','pending-role'])
const ensure=(ok,code='invalid')=>{ if (!ok) throw new Error(code) }
const uuid=id=>typeof id==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
const account=id=>typeof id==='string' && /^[A-Za-z0-9._:-]{1,128}$/.test(id)
const text=(s,n)=>typeof s==='string' && s.trim().length>0 && s.length<=n && !/[\u0000-\u001f\u007f]/.test(s)
const secret=t=>typeof t==='string' && !/^n[dg]_/.test(t) && /^[a-zA-Z0-9._~+/=:-]{1,2048}$/.test(t)
const eligible=s=>s?.cloudEligible===true && ['owner','admin','developer'].includes(s.cloudRole) &&
  s.emailVerified===true && typeof s.deviceVerificationRequired==='boolean' &&
  (!s.deviceVerificationRequired || s.deviceVerified===true)
const errorCode=err=>safeErrors.has(err?.message) ? err.message : 'unavailable'

function scopes(value) {
  ensure(Array.isArray(value) && value.length>0 && value.length<=allowed.length &&
    value.every(v=>allowed.includes(v)) && new Set(value).size===value.length &&
    (!value.includes('notes:write') || value.includes('notes:read')))
  return [...value]
}
function grant({scopes:permissions,noteIds,workspaceWide}) {
  const selected=scopes(permissions)
  if(workspaceWide!==undefined) {
    const readOnly=selected.length===1 && selected[0]==='notes:read'
    const complete=selected.length===4 &&
      ['notes:read','notes:write','planning:propose','notes:create'].every(scope=>selected.includes(scope))
    ensure(workspaceWide===true && (readOnly || complete) && Array.isArray(noteIds) && !noteIds.length)
    return {scopes:selected,noteIds:[],workspaceWide:true}
  }
  ensure(Array.isArray(noteIds) && noteIds.length<=32 && noteIds.every(id=>text(id,128)) &&
    noteIds.length===new Set(noteIds).size && (noteIds.length>0)===selected.includes('notes:read'))
  return {scopes:selected,noteIds:[...noteIds]}
}
function workspace(v) {
  ensure(uuid(v?.id) && text(v.name,80))
  return {id:v.id,name:v.name}
}
function workspaceInfo(v) {
  const item=workspace(v)
  if (Number.isSafeInteger(v.changeCount) && v.changeCount>=0) item.changeCount=v.changeCount
  if (v.kind==='team' && text(v.teamName,80)) Object.assign(item,{kind:'team',teamName:v.teamName})
  else if (v.kind==='personal') item.kind='personal'
  if (v.agentEligible===true && ['pro','lifetime','lifetime_pro','admin'].includes(v.planTier)) {
    item.agentEligible=true
    item.planTier=v.planTier
    if(v.workspaceReadOnly===true)item.workspaceReadOnly=true
    if(['ready','pending','disabled'].includes(v.connectionStatus))item.connectionStatus=v.connectionStatus
    for (const k of ['journalBytes','journalByteLimit','accountJournalBytes','accountJournalByteLimit','changeCount','changeLimit','workspaceLimit']) {
      if(Number.isSafeInteger(v[k]) && v[k]>=0)item[k]=v[k]
    }
  }
  return item
}
function mail(v) {
  const timestamp=n=>Number.isSafeInteger(n) && n>0
  ensure(Array.isArray(v?.messages) && v.messages.length<=8 && Array.isArray(v.events) && v.events.length<=12)
  ensure(v.autoReply===undefined || typeof v.autoReply==='boolean')
  const messages=v.messages.map(({id,text,at,readAt,reply,repliedAt,autoStatus})=>{
    ensure(uuid(id) && typeof text==='string' && text.length<=1200 && timestamp(at) &&
      (readAt===undefined || timestamp(readAt)) && (reply===undefined ||
        (typeof reply==='string' && reply.length<=1200 && timestamp(repliedAt))))
    if(autoStatus!==undefined) {
      ensure(['queued','running','failed','answered'].includes(autoStatus) &&
        (autoStatus==='answered')===(reply!==undefined) && (reply===undefined || reply.trim()))
    }
    return {id,text,at,readAt,reply,repliedAt,...(autoStatus?{autoStatus}:{})}
  })
  const events=v.events.map(({name,at})=>{
    ensure(text(name,48) && timestamp(at))
    return {name,at}
  })
  return {messages,events,...(v.autoReply===true?{autoReply:true}:{})}
}
function device(v) {
  ensure(['mobile','main'].includes(v?.client) && typeof v.expiresAt==='string' && Number.isFinite(Date.parse(v.expiresAt)))
  return {...workspace(v),client:v.client,expiresAt:v.expiresAt}
}
function connection(v,created=false) {
  ensure(typeof v?.expiresAt==='string' && Number.isFinite(Date.parse(v.expiresAt)))
  const info={...workspace(v),scopes:scopes(v.scopes),expiresAt:v.expiresAt,...(v.workspaceWide===true?{workspaceWide:true}:{})}
  if (created) {
    ensure(typeof v.code==='string' && /^[a-f0-9]{32}$/.test(v.code))
    return {...info,code:v.code}
  }
  ensure(['pending','connected'].includes(v.status))
  const reviews=(v.reviews || []).map(({id,summary})=>{
    ensure(uuid(id) && typeof summary==='string' && summary.length<=740)
    return {id,summary}
  })
  return {...info,status:v.status,...(v.status==='connected' && v.agentEligible===true?{agentEligible:true}:{}),...(reviews.length?{reviews}:{})}
}

// The lab trusts only its disposable leaf. Daily uses normal HTTPS and a fixed origin.
// A normal build cannot opt into this using a renderer flag or user input.
function mainWorkspace() {
  return !!process.versions.electron && require('./main-cloud-mode.cjs').mainCloudMode(
    require('electron').app.isPackaged, require('../package.json'), process.argv).hub
}
function dailyBuild() {
  return (!!process.versions.electron && require('../package.json').name==='nexus-private-daily') || mainWorkspace()
}
function betaFetch(url, options) {
  if (dailyBuild()) {
    const u=new URL(url)
    ensure(u.origin==='https://127.0.0.1:8443' && !u.username && !u.password && !u.hash)
    const path=u.pathname==='/api/v1/session'?'/api/cloud/v1/account':u.pathname
    ensure(['/auth/login','/auth/logout'].includes(path) || path.startsWith('/api/cloud/v1/'))
    return fetch('https://nexus-api.cloud'+path+u.search,options)
  }
  if (!process.versions.electron || require('../package.json').name !== 'nexus-internal-cloud-beta') {
    return fetch(url,options)
  }
  const parsed=new URL(url)
  ensure(parsed.origin==='https://127.0.0.1:8443' && !parsed.username && !parsed.password)
  return new Promise((resolve,reject)=>{
    const ca=fs.readFileSync(path.join(__dirname,'../lab.crt'))
    const req=require('node:https').request(parsed,{
      ca,agent:false,rejectUnauthorized:true,method:options.method,signal:options.signal,headers:options.headers,
    },response=>{
      resolve({status:response.statusCode,headers:{get:k=>response.headers[k]},body:{
        cancel:()=>response.destroy(),[Symbol.asyncIterator]:()=>response[Symbol.asyncIterator]()
      }})
    })
    req.on('error',reject)
    req.end(options.body)
  })
}

const shortTokens=new Map()
const refreshing=new Map()
let authVersion=0
function clearAccess() {
  authVersion++
  shortTokens.clear()
  refreshing.clear()
}
async function issueAccess(token) {
  const reply=await exchange('POST',root+'/renew',token,{})
  if (reply.status!==200) return reply
  const access=reply.body?.token
  const pattern=token.startsWith('nd_')?/^nd_[a-zA-Z0-9_-]{43}$/:/^nxa_[A-Za-z0-9_-]{43}$/
  ensure(reply.body?.ok && pattern.test(access) && Number.isSafeInteger(reply.body.expiresAt) &&
    reply.body.expiresAt>Date.now(),'unauthorized')
  return {status:200,token:access,end:Math.min(Date.now()+300000,reply.body.expiresAt)}
}
// Separate account and journal leases. Concurrent requests share only their
// own credential's renewal. Late responses cannot repopulate a closed epoch.
function accessFor(key,token,version) {
  const cached=shortTokens.get(key)
  if (cached && cached.end>Date.now()+30000) return cached
  if (refreshing.has(key)) return refreshing.get(key)
  const pending=issueAccess(token).then(value=>{
    if(version!==authVersion) return {status:401}
    if(value.status===200) {
      if(shortTokens.size>=24)shortTokens.delete(shortTokens.keys().next().value)
      shortTokens.set(key,value)
    }
    return value
  }).finally(()=>{if(refreshing.get(key)===pending)refreshing.delete(key)})
  refreshing.set(key,pending)
  return pending
}
async function request(method,route,token,payload,deviceId) {
  if (!dailyBuild()) return exchange(method,route,token,payload,deviceId)
  if (route==='/auth/login') {
    const signIn=await exchange(method,route,token,payload,deviceId)
    if(signIn.status!==200)return signIn
    const original=signIn.body
    ensure(original?.ok===true && original.deviceId===deviceId &&
      /^nxt_[A-Za-z0-9_-]{32}$/.test(original.token) && account(original.user?.id),'unauthorized')
    try {
      ensure(original.deviceApprovalStatus!=='pending','pending-device')
      const bound=await exchange('POST',root+'/enroll',original.token,{})
      if(bound.status===403) {
        // Only a second, explicit refusal can refine the failed login. Never
        // persist or return an account response, even if it unexpectedly succeeds.
        const denied=await exchange('GET','/api/v1/session',original.token,undefined,deviceId,true).catch(()=>null)
        const reason=denied?.body?.error?.reason
        if(denied?.status===403 && denied.body?.ok===false && denied.body.error?.code==='forbidden' &&
          ['email','device','role'].includes(reason)) throw Error('pending-'+reason)
      }
      if(bound.status===200)ensure(bound.body?.user?.id===original.user.id && bound.body.deviceId===deviceId &&
        /^nxr_[A-Za-z0-9_-]{43}$/.test(bound.body.token),'unauthorized')
      return bound
    } finally { await exchange('POST','/auth/logout',original.token,{}).catch(()=>{}) }
  }
  if(!/^(nxr|nd)_[A-Za-z0-9_-]{43}$/.test(token))return {status:401}
  const fingerprint=require('node:crypto').createHash('sha256').update(token).digest('hex')
  const logout=route==='/auth/logout'
  if(logout) {
    clearAccess()
    const fresh=await issueAccess(token)
    return fresh.status===200 ? exchange(method,root+'/end',fresh.token,payload,deviceId) : fresh
  }
  const version=authVersion
  const cached=shortTokens.get(fingerprint)
  const send=async value=>{
    if(version!==authVersion)return {status:401}
    if(value.status!==200)return value
    const reply=await exchange(method,route,value.token,payload,deviceId)
    if(version!==authVersion)return {status:401}
    if((reply.status===401 || reply.status===403) && shortTokens.get(fingerprint)===value)shortTokens.delete(fingerprint)
    return reply
  }
  const access=await accessFor(fingerprint,token,version)
  const response=await send(access)
  // After a service restart a cached 5-minute token can be unknown even
  // though the long-lived device binding is valid. Never replay a mutation.
  if(response.status!==401 || !cached || cached!==access || version!==authVersion)return response
  const next=await accessFor(fingerprint,token,version)
  if(version!==authVersion)return {status:401}
  if(next.status!==200)return next
  return method==='GET' ? send(next) : {status:503}
}

// Forward bounded journal hints only. Error messages, auth data and
// arbitrary response fields never cross the renderer boundary.
function journalHint(status,body) {
  const err=body?.ok===false && body.error
  if (status===429 && err?.code==='full') {
    const {reason,added,limit}=err
    const cap=reason==='workspace_changes' ? 10000 : reason==='workspace_bytes' ? 268435456 :
      reason==='account_bytes' ? 1073741824 : 0
    if (cap && cap===limit && Number.isSafeInteger(added) && added>0 && added<=(cap===10000 ? 1 : 2097152))
      return {code:'full',reason,added,limit}
  }
  if (status===429 && err?.code==='rate_limited') {
    const n=err.retryAfterSeconds
    return {code:'rate_limited',retryAfterSeconds:Number.isInteger(n) && n>=1 && n<=60 ? n : 60}
  }
  if (status===400 && err?.code==='invalid' && err.reason==='update_required')
    return {code:'invalid',reason:'update_required'}
  if (status===400 && err?.code==='invalid' && err.reason==='entry_too_large')
    return {code:'invalid',reason:'entry_too_large'}
}
async function exchange(method,route,token,payload,deviceId,diagnose=false) {
  if(diagnose)ensure(dailyBuild() && method==='GET' && route==='/api/v1/session' && /^nxt_[A-Za-z0-9_-]{32}$/.test(token))
  const login=route==='/auth/login' && method==='POST'
  const journal=route.startsWith(root+'/changes?cursor=') || route===root+'/changes'
  ensure(route===root+'/renew' ? /^(nd|nxr)_[A-Za-z0-9_-]{43}$/.test(token) : login ? (!token && uuid(deviceId)) : journal ? /^nd_[a-zA-Z0-9_-]{43}$/.test(token) : secret(token))
  const body=payload===undefined ? undefined : JSON.stringify(payload)
  const largeNote=journal && method==='POST' && payload?.kind==='note' && payload.op==='put'
  const board=journal && method==='POST' && payload?.kind==='canvas' && payload.op==='put'
  ensure(!body || Buffer.byteLength(body)<=(largeNote ? 2101248 : board ? 1052672 : 65536))
  const headers={Accept:'application/json','Cache-Control':'no-store'}
  if (journal) { headers['X-Nexus-Journal']='notes-v2'; headers['X-Nexus-Canvas']='boards-v1' }
  if (!login) headers.Authorization='Bearer '+token
  if (login || route==='/api/v1/session') {
    headers['X-Nexus-Device-Id']=deviceId
    headers['X-Nexus-Device-Label']='Nexus Main'
  }
  if (body) headers['Content-Type']='application/json'
  // Compress a single journal operation at a time. Never include a bearer,
  // account metadata or another workspace in the compression context.
  let wireBody=body
  if ((largeNote || board) && dailyBuild() && Buffer.byteLength(body)>32768) {
    const packed=await require('node:util').promisify(require('node:zlib').gzip)(body,{level:3})
    if (packed.length<Buffer.byteLength(body)) {
      headers['Content-Encoding']='gzip'
      wireBody=packed
    }
  }
  const response=await betaFetch('https://127.0.0.1:8443'+route,{
    method,headers,body:wireBody,redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(diagnose?3000:12000)
  })
  if (response.status!==(diagnose?403:200)) {
    if ((response.status===429 || (journal && response.status===400)) &&
        response.headers.get('content-type')?.split(';')[0]==='application/json') {
      try {
        const chunks=[]
        let size=0
        for await (const part of response.body) {
          size+=part.length
          if (size>1024) return {status:response.status}
          chunks.push(part)
        }
        const error=journalHint(response.status,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))))
        return {status:response.status,...(error?{body:{ok:false,error}}:{})}
      } catch { return {status:response.status} }
    }
    await response.body?.cancel()
    return {status:response.status}
  }
  ensure(response.headers.get('content-type')?.split(';')[0]==='application/json')
  const chunks=[]
  let total=0
  for await (const chunk of response.body) {
    total+=chunk.length
    ensure(total<=(diagnose ? 1024 : method==='GET' && journal ? 4194304 : 65536))
    chunks.push(chunk)
  }
  return {status:response.status,body:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}
}

// The OS protects the complete account/device binding. Plaintext storage and
// Linux's unavailable-keyring fallback are deliberately not supported.
function createVault({app,safeStorage}) {
  const file=path.join(app.getPath('userData'),'cloud-beta.enc')
  // Never let OS errors (which may contain paths or credentials) reach IPC.
  function keychain(action) {
    try { return action() } catch { throw Error('keychain') }
  }
  function ready() {
    keychain(()=>ensure(safeStorage.isEncryptionAvailable() &&
      (process.platform!=='linux' || ['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(safeStorage.getSelectedStorageBackend?.()))))
  }
  return {
    load() {
      ready()
      let bytes
      try { bytes=fs.readFileSync(file) } catch(e) { if(e.code==='ENOENT') return null; throw Error('storage-read') }
      ensure(bytes.length>0 && bytes.length<131072,'session-damaged')
      const decoded=keychain(()=>safeStorage.decryptString(bytes))
      try {
        const row=JSON.parse(decoded)
        ensure(row && typeof row==='object' && !Array.isArray(row))
        return row
      } catch { throw Error('session-damaged') }
    },
    save(data) {
      ready()
      const tmp=file+'.'+randomUUID()
      const json=JSON.stringify(data)
      const encrypted=keychain(()=>safeStorage.encryptString(json))
      ensure(Buffer.isBuffer(encrypted) && encrypted.length>0,'keychain')
      ensure(encrypted.length<131072,'storage')
      let created=false
      try {
        fs.writeFileSync(tmp,encrypted,{flag:'wx',mode:0o600,flush:true})
        created=true
        fs.renameSync(tmp,file)
      } catch {
        if (created) try { fs.unlinkSync(tmp) } catch {}
        throw Error('storage')
      }
    },
    clear() {
      try { fs.unlinkSync(file) } catch (e) { if (e.code!=='ENOENT') throw Error('storage') }
    }
  }
}

function createBetaHost(vault,prompt,send=request) {
  let profile,opened,epoch=0,loginPending=false
  const get=()=>{
    if (!profile) {
      const row=vault.load()
      if (row) ensure(uuid(row.deviceId) && (Object.keys(row).length===1 ||
        (account(row.account) && secret(row.token) && (!dailyBuild() || /^nxr_[A-Za-z0-9_-]{43}$/.test(row.token)) &&
         Number.isSafeInteger(row.expiresAt) && row.devices && typeof row.devices==='object' && !Array.isArray(row.devices) &&
         Object.entries(row.devices).every(([ws,d])=>uuid(ws) && uuid(d?.id) && Number.isSafeInteger(d.end) &&
           typeof d.token==='string' && /^nd_[A-Za-z0-9_-]{43}$/.test(d.token)))),'session-damaged')
      profile=row || {deviceId:randomUUID()}
    }
    return profile
  }
  function save(next) { vault.save(next); profile=next }
  function reset() {
    clearAccess()
    ++epoch
    opened=undefined
    const next={deviceId:get().deviceId}
    profile=next
    try { save(next) } catch { vault.clear() }
  }
  async function wire(...args) {
    let reply
    try { reply=await send(...args) }
    catch (e) { throw Error(safeErrors.has(e?.message) ? e.message : 'offline') }
    if (reply.status===429 && !args[1].startsWith(root+'/changes')) {
      const hint=journalHint(reply.status,reply.body)
      if (hint?.code==='rate_limited')
        throw Object.assign(Error(hint.code),{retryAfterSeconds:hint.retryAfterSeconds})
    }
    return reply
  }
  const live=g=>{
    ensure(g===epoch && get().account,'unauthorized')
    if (get().expiresAt<=Date.now()) { reset(); throw Error('unauthorized') }
  }
  async function verify(g,token,expected) {
    const {status,body}=await wire('GET','/api/v1/session',token,undefined,get().deviceId)
    ensure(g===epoch,'unauthorized')
    ensure(status===200 && body?.ok===true,errors[status] || 'unavailable')
    const s=body.session
    ensure(eligible(s),'forbidden')
    ensure(account(s.userId) && s.userId===expected && text(s.username,160) && s.deviceId===get().deviceId &&
      Number.isSafeInteger(s.expiresAt) && s.expiresAt>Date.now(),'unauthorized')
    const tier=s.agentPlanTier
    const plan=['pro','lifetime','lifetime_pro'].includes(tier) || (tier==='admin' && s.cloudRole!=='developer')
    return {account:s.userId,role:s.cloudRole,username:s.username,expiresAt:s.expiresAt,...(plan?{agentPlanTier:tier}:{})}
  }
  async function call(g,method,path,body) {
    live(g)
    const result=await wire(method,root+path,get().token,body)
    live(g)
    // A denied plugin operation need not mean the user's device was revoked.
    // Recheck identity only, never replay the restricted request.
    if (result.status===403 && path.includes('/connections')) {
      const row=get()
      try {
        await verify(g,row.token,row.account)
      } catch (e) {
        if (g===epoch && ['unauthorized','forbidden'].includes(e.message)) reset()
        throw e
      }
      live(g)
      throw Error('connection-denied')
    }
    if (result.status===401 || result.status===403) reset()
    ensure(result.status===200 && result.body?.ok===true,errors[result.status] || 'unavailable')
    return result.body.item
  }
  function forget(ws,id) {
    const row=get()
    if (row.devices?.[ws]?.id===id) {
      const devices={...row.devices}; delete devices[ws]
      save({...row,devices})
    }
    if (opened?.ws===ws && opened.id===id) opened=undefined
  }
  // One document may own a channel. Reloading a webContents, or closing the
  // last macOS window, need not terminate the main process. Fence late calls
  // without signing out, revoking the device or copying its credential.
  const invoke = async function invoke(op,input={}) {
    ensure(input && typeof input==='object' && !Array.isArray(input))
    if (op==='profile') return {beta:true,daily:dailyBuild(),deviceSuffix:get().deviceId.slice(-6)}
    const g=epoch
    const row=get()
    if (op==='signOut') {
      ensure(!row.account || input.account===row.account)
      reset()
      if (row.token) {
        const res=await wire('POST','/auth/logout',row.token,{})
        ensure(res.status===401 || (res.status===200 && res.body?.ok===true),'unavailable')
      }
      return
    }
    if (op==='login') {
      ensure(!row.account && !loginPending)
      loginPending=true
      let issued
      try {
        save({deviceId:row.deviceId})
        const form=await prompt()
        ensure(g===epoch && text(form?.identifier,320) && typeof form.password==='string' &&
          form.password.length>0 && form.password.length<=1024,'cancelled')
        const res=await wire('POST','/auth/login',undefined,
          {identifier:form.identifier.trim(),password:form.password,rememberSession:false},row.deviceId)
        const user=res.body
        ensure(res.status===200 && user?.ok===true && secret(user.token),errors[res.status] || 'unauthorized')
        issued=user.token
        ensure(g===epoch && user.deviceId===row.deviceId && account(user.user?.id),'unauthorized')
        const info=await verify(g,issued,user.user.id)
        ensure(g===epoch,'unauthorized')
        save({deviceId:row.deviceId,account:info.account,expiresAt:info.expiresAt,token:issued,devices:{}})
        ++epoch
        return info
      } catch (e) {
        if (issued) await wire('POST','/auth/logout',issued,{}).catch(()=>{})
        throw e
      } finally { loginPending=false }
    }
    if (op==='current' && !row.account) return null
    if (op==='current' || op==='authenticate' || op==='refresh') {
      ensure(op==='current' || row.account===input.account,'unauthorized')
      try {
        live(g)
        const identity=await verify(g,row.token,row.account)
        live(g)
        if (identity.expiresAt!==row.expiresAt) save({...get(),expiresAt:identity.expiresAt})
        return identity
      } catch(e) {
        if (g===epoch && ['unauthorized','forbidden'].includes(e.message)) reset()
        throw e
      }
    }
    live(g)
    if (['workspaces','createWorkspace','open','devices','connections','revokeDevice','revokeConnection','createConnection'].includes(op)) {
      ensure(input.account===row.account,'unauthorized')
      if (op==='workspaces') return {items:(await call(g,'GET','/workspaces')).map(workspaceInfo)}
      if (op==='createWorkspace') {
        ensure(text(input.name,80))
        ensure(input.id===undefined || uuid(input.id))
        const body={id:input.id??randomUUID(),name:input.name.trim()}
        const item=workspaceInfo(await call(g,'POST','/workspaces',body))
        ensure(item.id===body.id && item.name===body.name)
        return item
      }
      const ws=input.workspace
      ensure(uuid(ws))
      const base='/workspaces/'+ws
      if(op==='devices')return {items:(await call(g,'GET',base+'/devices')).map(device)}
      if(op==='connections' && input.conversation!==undefined) {
        const {connectionId,conversation,messageId,text}=input
        ensure(uuid(connectionId) && ['poll','send','clear'].includes(conversation) && input.decision===undefined)
        const payload={connectionId,conversation}
        if (input.autoReply!==undefined) {
          ensure(conversation==='send' && input.autoReply===true)
          payload.autoReply=true
        }
        if (conversation==='send') {
          ensure(uuid(messageId) && typeof text==='string' && text.trim() && text.length<=1200)
          Object.assign(payload,{messageId,text})
        }
        return {items:[],mail:mail(await call(g,'POST',base+'/connections',payload))}
      }
      if(op==='connections' && input.decision!==undefined) {
        const {connectionId,requestId,decision}=input
        ensure(uuid(connectionId) && uuid(requestId) && ['accept','dismiss'].includes(decision))
        const ack=await call(g,'POST',base+'/connections',{connectionId,requestId,decision})
        ensure(ack.decided===true)
        return {items:[]}
      }
      if(op==='connections')return {items:(await call(g,'GET',base+'/connections')).map(item=>connection(item))}
      if(op==='createConnection') {
        const request=grant(input)
        const reading=request.workspaceWide && request.scopes.length===1
        if(reading) {
          // A renderer flag must never enable a new mode on a legacy server.
          const list=(await call(g,'GET','/workspaces')).map(workspaceInfo)
          ensure(list.some(w=>w.id===ws && w.workspaceReadOnly===true && w.connectionStatus!=='disabled'))
        }
        const created=connection(await call(g,'POST',base+'/connections',request),true)
        if(reading)ensure(created.workspaceWide && created.scopes.length===1 && created.scopes[0]==='notes:read')
        return created
      }
      if(op==='revokeDevice' || op==='revokeConnection') {
        ensure(uuid(input.id))
        const ack=await call(g,'DELETE',base+(op==='revokeDevice'?'/devices/':'/connections/')+input.id)
        ensure(ack.id===input.id && ack.revoked===true)
        if (op==='revokeDevice') forget(ws,input.id)
        return
      }
      ensure(!opened,'workspace-busy')
      const list=(await call(g,'GET',base+'/devices')).map(device)
      live(g); ensure(!opened,'workspace-busy')
      let saved=get().devices[ws]
      if (saved && !(list.some(v=>v.id===saved.id && v.client==='main') && saved.end>Date.now() &&
        uuid(saved.id) && /^nd_[a-zA-Z0-9_-]{43}$/.test(saved.token))) {
        forget(ws,saved.id)
        saved=null
      }
      opened={ws,session:randomUUID(),route:base+'/devices',id:saved?.id}
      return {session:opened.session,device:opened.id || null}
    }
    const handle=opened
    ensure(handle && input.session===handle.session,'unauthorized')
    if (op==='close') {opened=undefined;return}
    if (op==='pair') {
      ensure(input.consent===true && !handle.id && !handle.attempted)
      handle.attempted=true
      const issued=await call(g,'POST',handle.route,{client:'main',name:'Nexus Main'})
      try {
        live(g)
        const d=device(issued),end=Date.parse(d.expiresAt)
        ensure(handle===opened && d.client==='main' && d.name==='Nexus Main' &&
          /^nd_[a-zA-Z0-9_-]{43}$/.test(issued.token) && end>Date.now() && end<=get().expiresAt &&
          end-Date.now()<=(dailyBuild()?91:1)*86400000)
        save({...get(),devices:{...get().devices,[handle.ws]:{id:d.id,token:issued.token,end}}})
        handle.id=d.id
        return {device:d.id}
      } catch(e) {
        if (g===epoch && uuid(issued?.id)) await call(g,'DELETE',handle.route+'/'+issued.id).catch(()=>{})
        throw e
      }
    }
    const d=get().devices[handle.ws]
    ensure(d && d.id===input.device && handle.id===d.id,'unauthorized')
    if (op==='disconnect') {
      const ack=await call(g,'DELETE',handle.route+'/'+d.id)
      ensure(ack.id===d.id && ack.revoked===true)
      forget(handle.ws,d.id)
      return
    }
    const rejected=status=>({status,body:{ok:false,error:{code:errors[status]}}})
    if (Date.now()>=d.end) {forget(handle.ws,d.id);return rejected(401)}
    let res
    if (op==='pull') {
      ensure(typeof input.cursor==='string' && /^(0|[a-f0-9-]{36}:[1-9][0-9]{0,4}:[1-9][0-9]{0,4})$/.test(input.cursor) &&
        Number.isInteger(input.limit) && input.limit>=1 && input.limit<=50)
      res=await wire('GET',root+'/changes?cursor='+encodeURIComponent(input.cursor)+'&limit='+input.limit,d.token)
    } else {
      ensure(op==='push' && input.mutation && typeof input.mutation==='object' && !Array.isArray(input.mutation))
      res=await wire('POST',root+'/changes',d.token,input.mutation)
    }
    live(g)
    ensure(opened===handle,'unauthorized')
    if (res.status!==200) {
      if ([401,403].includes(res.status)) forget(handle.ws,d.id)
      const hint=journalHint(res.status,res.body)
      if (hint) return {status:res.status,body:{ok:false,error:hint}}
      return rejected(Object.hasOwn(errors,res.status) ? res.status : 503)
    }
    ensure(res.body?.ok===true && res.body.item && typeof res.body.item==='object')
    return {status:200,body:{ok:true,item:res.body.item}}
  }
  invoke.releaseDocument=()=>{ ++epoch; opened=undefined }
  return invoke
}

// A separate, sandboxed modal has only a one-shot submit IPC endpoint. The
// application renderer cannot read its form, password, or resulting credential.
function promptCredentials(parent,{ipcMain,BrowserWindow}) {
  return new Promise((resolve,reject)=>{
    const view=new BrowserWindow({parent,modal:true,show:false,width:418,height:330,resizable:false,
      title:'Nexus · Interne Beta',autoHideMenuBar:true,
      webPreferences:{preload:path.join(__dirname,'cloud-beta-login.cjs'),
        additionalArguments:dailyBuild()?['--nexus-daily-login']:[],
        partition:'nexus-beta-login-'+randomUUID(),sandbox:true,contextIsolation:true,
        webSecurity:true,nodeIntegration:false,devTools:false,webviewTag:false}})
    const channel='cloud:private-login'
    const doc='data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><meta charset="utf-8">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'">'+
      '<title>Nexus · Interne Beta</title><body lang="de"></body>')
    const submit=(event,value)=>{
      if (event.sender!==view.webContents || event.senderFrame!==view.webContents.mainFrame ||
          event.senderFrame.url!==doc) return
      resolve(value)
      view.destroy()
    }
    const timer=setTimeout(()=>{if(!view.isDestroyed())view.destroy()},120000)
    view.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    view.webContents.on('will-navigate',event=>event.preventDefault())
    view.webContents.on('will-redirect',event=>event.preventDefault())
    view.webContents.session.setPermissionRequestHandler((_contents,_permission,done)=>done(false))
    view.once('closed',()=>{
      clearTimeout(timer)
      ipcMain.removeListener(channel,submit)
      reject(Error('cancelled'))
    })
    ipcMain.on(channel,submit)
    view.once('ready-to-show',()=>{if(!view.isDestroyed())view.show()})
    view.loadURL(doc).catch(()=>{if(!view.isDestroyed()) view.destroy()})
  })
}

function registerBeta(getWindow,trusted,electron) {
  ensure((electron.app.isPackaged ? mainWorkspace() || ['nexus-private-daily', 'nexus-internal-cloud-beta'].includes(require('../package.json').name) : process.argv.includes('--cloud-beta')) && !process.argv.includes('--cloud-acceptance'))
  const invoke=createBetaHost(createVault(electron),()=>promptCredentials(getWindow(),electron))
  const origin=pathToFileURL(path.resolve(__dirname,'../dist/index.html')).href
  let owner
  const bind=sender=>{
    if (!sender || owner?.sender===sender) return
    if (owner) owner.emitRelease()
    const navigate=(event,_url,inPlace,mainFrame)=>{
      if ((event.isMainFrame ?? mainFrame) && !(event.isSameDocument ?? inPlace)) release()
    }
    const release=()=>{
      if (owner?.sender!==sender) return
      owner=undefined
      sender.removeListener('did-start-navigation',navigate)
      sender.removeListener('render-process-gone',release)
      sender.removeListener('destroyed',release)
      invoke.releaseDocument()
    }
    owner={sender,emitRelease:release}
    sender.on('did-start-navigation',navigate)
    sender.once('render-process-gone',release)
    sender.once('destroyed',release)
  }
  trusted('cloud:beta',getWindow,async(event,op,input)=>{
    ensure(event.senderFrame.url.split('#')[0]===origin)
    bind(event.sender)
    try { return {value:await invoke(op,input)} }
    catch (e) {
      const error=errorCode(e)
      const n=e?.retryAfterSeconds
      return error==='rate_limited' && Number.isInteger(n) && n>=1 && n<=60 ?
        {error,retryAfterSeconds:n} : {error}
    }
  })
}
module.exports={createBetaHost,createVault,registerBeta}
