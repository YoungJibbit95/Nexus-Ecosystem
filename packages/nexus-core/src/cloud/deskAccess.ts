import { useSyncExternalStore } from 'react'
import type { Connection, Workspace } from './betaAccount'
import type { BetaSession, Linked } from './betaSession'
import { activeAgents } from './hubGate'

import type { Drafts } from './agentPost'

type Source={
  session:BetaSession, linked:Linked, agents:Connection[],
  chat?:{workspace:Workspace, drafts:Drafts, daily:boolean, refresh:()=>void}
}
export type Access=Pick<Source,'session'|'linked'> & {agent:Connection}
let current:Source|undefined
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void) {
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export function publishDesk(value:Source) {
  current=value
  listeners.forEach(fn=>fn())
  return ()=>{
    if(current!==value) return
    current=undefined
    listeners.forEach(fn=>fn())
  }
}
export function useDesk() {
  return useSyncExternalStore(subscribe,()=>current,()=>undefined)
}
export const canRead=(agent:Connection)=>agent.workspaceWide && agent.scopes.includes('notes:read')
export async function readBrief({session,linked,agent}:Access) {
  if(!session.isLinked(linked)||!canRead(agent)) return
  const {account}=linked.auth,workspace=linked.workspace.id
  const auth=await session.refresh()
  if(!session.isLinked(linked)) return
  const {items}:{items:Workspace[]}=await session.native.workspaces({account})
  const active=items.find(w=>w.id===workspace)
  if(!session.isLinked(linked)||!activeAgents(auth,active,[agent]).length) return
  const grants=await session.native.connections({account,workspace})
  const fresh=activeAgents(auth,active,grants.items).find(a=>a.id===agent.id)
  if(session.isLinked(linked)&&fresh&&canRead(fresh)&&Date.parse(agent.expiresAt)>Date.now()) {
    return linked.runtime.agentBrief?.()
  }
}
