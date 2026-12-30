import type { Transport, Mutation } from '../../../../tools/cloud-foundation/client.mts'
import type { Channel } from './workspaceSync'

type Account = {account:string}
type Workspace = {id:string,name:string}
type Session = {session:string}
type Device = Session & {device:string}
type Reply = Awaited<ReturnType<Transport>>
export interface NativeCloud {
  authenticate(input:Account):Promise<Account & {expiresAt:number}>
  workspaces(input:Account):Promise<{items:Workspace[]}>
  createWorkspace(input:Account & {name:string,id?:string}):Promise<Workspace>
  open(input:Account & {workspace:string}):Promise<Session & {device:string|null}>
  pair(input:Session & {consent:true}):Promise<{device:string}>
  pull(input:Device & {cursor:string,limit:number}):Promise<Reply>
  push(input:Device & {mutation:Mutation}):Promise<Reply>
  disconnect(input:Device):Promise<void>
  close(input:Session):Promise<void>
  signOut(input:Account):Promise<void>
}

const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const journal='/api/cloud/v1/changes'
const denied=()=>({status:401,body:{ok:false,error:{code:'unauthorized'}}})

// The renderer never receives the account bearer or the device credential.
// Explicitly project request parameters instead of forwarding arbitrary objects.
export async function connectDevice(native:NativeCloud, local:string, remote:string,
    auth:Account & {expiresAt:number}, signal:AbortSignal, revoke:()=>void, client:Channel['client']='mobile', consent=true) {
  const account=auth.account, end=auth.expiresAt
  let active=true
  const current=()=>active && !signal.aborted && Date.now()<end
  if (!uuid.test(local) || !uuid.test(remote) || !Number.isSafeInteger(end) ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(account) || !current()) throw new Error('scope')
  const opened=await native.open({account,workspace:remote})
  const session=opened.session
  const close=async()=>{
    if (!active) return
    active=false
    signal.removeEventListener('abort',cancel)
    await native.close({session})
  }
  const cancel=()=>{ void close().catch(()=>{}) }
  signal.addEventListener('abort',cancel,{once:true})
  try {
    if (!session || !current()) throw new Error('expired')
    if (!opened.device && !consent) throw new Error('unpaired')
    const device=opened.device ?? (await native.pair({session,consent:true})).device
    if (!current() || !uuid.test(device)) throw new Error('expired')
    const request:Transport=async r=>{
      if (!current() || r.scope!=='device') return denied()
      let reply:Reply
      if (r.method==='POST' && r.path===journal && r.body) {
        reply=await native.push({session,device,mutation:r.body as Mutation})
      } else {
        const match=/^\/api\/cloud\/v1\/changes\?cursor=([^&]+)&limit=([1-9]|[1-4][0-9]|50)$/.exec(r.path)
        if (!match || r.method!=='GET' || r.body!==undefined) throw new Error('scope')
        const cursor=decodeURIComponent(match[1])
        if (cursor!=='0' && !/^[a-f0-9-]{36}:[1-9][0-9]{0,4}:[1-9][0-9]{0,4}$/.test(cursor)) throw new Error('cursor')
        reply=await native.pull({session,device,cursor,limit:Number(match[2])})
      }
      if (!current()) return denied()
      if (reply.status===401 || reply.status===403) {
        cancel()
        revoke()
      }
      return reply
    }
    const channel:Channel={account,workspace:local,remote,client,device,request,revoked:cancel}
    return {channel,close,disconnect:async()=>{
      if (!current()) throw new Error('expired')
      await native.disconnect({session,device})
      await close()
    }}
  } catch (error) {
    await close().catch(()=>{})
    throw error
  }
}
