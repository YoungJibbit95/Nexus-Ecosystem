'use strict'
const { randomUUID } = require('node:crypto')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const root = '/api/cloud/v1'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const ensure = ok => { if (!ok) throw Error('Cloud operation rejected') }

async function local(method, route, bearer, payload) {
  const body = payload === undefined ? undefined : JSON.stringify(payload)
  ensure(!body || Buffer.byteLength(body) <= 65536)
  const response = await fetch('https://127.0.0.1:8443' + route, {
    method, redirect:'error', credentials:'omit', cache:'no-store', signal:AbortSignal.timeout(10000),
    headers:{Accept:'application/json', Authorization:'Bearer '+bearer,...(body ? {'Content-Type':'application/json'} : {})},body
  })
  const chunks=[]
  let total=0
  ensure(response.headers.get('content-type')?.split(';')[0]==='application/json')
  for await (const chunk of response.body) {
    total+=chunk.length
    ensure(total<=(method==='GET' && route.startsWith(root+'/changes?') ? 2097152 : 65536))
    chunks.push(chunk)
  }
  return {status:response.status,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))}
}

// One disposable lab process. Never accepts an origin, a bearer or arbitrary paths from the renderer.
function createHost(token, request=local) {
  let account, end=0, opened, generation=0
  function reset() { account=undefined; end=0; opened=undefined; generation++ }
  function live(epoch) { ensure(epoch===generation && account && Date.now()<end) }
  async function call(method, route, payload, epoch) {
    live(epoch)
    const result=await request(method,root+route,token,payload)
    live(epoch)
    if ([401,403].includes(result.status)) reset()
    ensure(result.status===200 && result.body?.ok===true)
    return result.body.item
  }
  const workspace=v=>{ensure(uuid.test(v.id)&&typeof v.name==='string');return {id:v.id,name:v.name}}
  return async (op,input)=>{
    ensure(input && typeof input==='object' && typeof token==='string' && token.length>0)
    if (op==='signOut') {
      ensure(!account || account===input.account)
      const closing=token
      reset()
      token=undefined
      const result=await request('POST','/auth/logout',closing,{})
      ensure(result.status===401 || (result.status===200 && result.body?.ok===true))
      return
    }
    if (op==='authenticate') {
      reset()
      const epoch=generation
      const {status,body}=await request('GET','/api/v1/session',token)
      const s=body?.session
      ensure(epoch===generation && status===200 && body?.ok===true && s && typeof s.userId==='string' &&
        s.userId===input.account && ['admin','owner'].includes(s.role) && s.emailVerified===true &&
        typeof s.deviceVerificationRequired==='boolean' && (!s.deviceVerificationRequired || s.deviceVerified===true) &&
        Number.isSafeInteger(s.expiresAt) && s.expiresAt>Date.now())
      account=s.userId; end=s.expiresAt
      return {account,expiresAt:end}
    }
    const epoch=generation
    live(epoch)
    if (['workspaces','createWorkspace','open'].includes(op)) {
      ensure(input.account===account)
      if (op==='workspaces') return {items:(await call('GET','/workspaces',undefined,epoch)).map(workspace)}
      if (op==='createWorkspace') {
        ensure(typeof input.name==='string' && input.name.length<=80)
        return workspace(await call('POST','/workspaces',{id:randomUUID(),name:input.name},epoch))
      }
      ensure(uuid.test(input.workspace) && !opened)
      opened={session:randomUUID(),route:'/workspaces/'+input.workspace+'/devices'}
      return {session:opened.session,device:null}
    }
    const state=opened
    ensure(state && state.session===input.session)
    if (op==='close') {opened=undefined;return}
    if (op==='pair') {
      ensure(input.consent===true && !state.attempted)
      state.attempted=true
      const result=await call('POST',state.route,{client:'main',name:'Nexus Main lab'},epoch)
      ensure(result.client==='main' && uuid.test(result.id) && /^nd_[A-Za-z0-9_-]{43}$/.test(result.token))
      if (state!==opened) {
        await call('DELETE',state.route+'/'+result.id,undefined,epoch)
        throw Error('Closed')
      }
      state.id=result.id; state.token=result.token
      return {device:state.id}
    }
    ensure(state.token && input.device===state.id)
    if (op==='disconnect') {
      const row=await call('DELETE',state.route+'/'+state.id,undefined,epoch)
      ensure(row.id===state.id && row.revoked===true)
      if (opened===state) opened=undefined
      return
    }
    let reply
    if (op==='pull') {
      ensure(typeof input.cursor==='string' && /^(0|[a-f0-9-]{36}:[1-9][0-9]{0,4}:[1-9][0-9]{0,4})$/.test(input.cursor) &&
        Number.isInteger(input.limit) && input.limit>=1 && input.limit<=50)
      reply=await request('GET',root+'/changes?cursor='+encodeURIComponent(input.cursor)+'&limit='+input.limit,state.token)
    } else {
      ensure(op==='push' && input.mutation && typeof input.mutation==='object')
      reply=await request('POST',root+'/changes',state.token,input.mutation)
    }
    live(epoch)
    ensure(opened===state)
    if ([401,403].includes(reply.status)) reset()
    return reply
  }
}

function registerLab(getWindow, trusted, electron, credential) {
  ensure(!electron.app.isPackaged && process.argv.includes('--cloud-acceptance'))
  const invoke=createHost(credential)
  const origin=pathToFileURL(path.resolve(__dirname,'../dist/index.html')).href
  trusted('cloud:acceptance',getWindow,async(event,op,input)=>{
    ensure(event.senderFrame.url.split('#')[0]===origin)
    try {return await invoke(op,input)} catch {throw Error('Cloud operation rejected')}
  })
}
module.exports={createHost,registerLab}
