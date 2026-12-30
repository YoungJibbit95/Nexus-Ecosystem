import type { Access } from './deskAccess'
import type { Connection, Workspace } from './betaAccount'
import { workspaceAccess } from './betaAccount.ts'
import { activeAgents } from './hubGate.ts'

// A personal sign-in alone never delegates the project. This permit does not
// grant remote tools, modify OAuth scopes, or outlive the linked app session.
export function fullGrant(agent: Connection) {
  return agent.workspaceWide === true && workspaceAccess(agent.scopes).canChange
}

export function managerPermit({session,linked,agent}: Access, profile:string) {
  const {account,role}=linked.auth
  const {id:workspace}=linked.workspace
  const {id:connection}=agent
  const end=Math.min(Date.parse(agent.expiresAt),linked.auth.expiresAt,Date.now()+15*60_000)
  let ended=false
  const valid=()=>!ended && !!profile && Date.now()<end && session.isLinked(linked) &&
    linked.auth.account===account && linked.auth.role===role && !linked.signal.aborted &&
    linked.workspace.id===workspace && agent.id===connection && fullGrant(agent) &&
    activeAgents(linked.auth,linked.workspace,[agent]).length===1
  const verify=async()=>{
    if(!valid()) return false
    try {
      const auth=await session.refresh()
      if(!valid() || auth.account!==account || auth.role!==role) return false
      const {items}:{items:Workspace[]}=await session.native.workspaces({account})
      const active=items.find(w=>w.id===workspace)
      if(!valid() || !activeAgents(auth,active,[agent]).length) return false
      const grants=await session.native.connections({account,workspace})
      return valid() && activeAgents(auth,active,grants.items).some(a=>a.id===connection && fullGrant(a))
    } catch { return false }
  }
  return {verify, valid, end, profile, close(){ended=true}}
}
export type ManagerPermit=ReturnType<typeof managerPermit>
