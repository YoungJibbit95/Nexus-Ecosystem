import { workspaceAccess, type Connection, type Identity, type Workspace } from './betaAccount.ts'

export function eligibleEntry(role?:string, tier?:string) {
  return role==='owner' || role==='admin' || ['pro','lifetime','lifetime_pro'].includes(tier ?? '')
}

export function authorizedWorkspace(identity: Identity, workspace?: Workspace, now=Date.now()) {
  return !!identity && Number.isFinite(identity.expiresAt) && identity.expiresAt>now &&
    ['admin','owner','developer'].includes(identity.role) && workspace?.agentEligible===true &&
    eligibleEntry(identity.role,workspace.planTier)
}

export function activeAgents(identity: Identity, workspace: Workspace | undefined, connections: Connection[], now = Date.now()) {
  if (!authorizedWorkspace(identity,workspace,now) || workspace?.connectionStatus==='disabled' ||
    workspace?.connectionStatus==='pending') return []
  return connections.filter(link => link.agentEligible === true && link.status === 'connected' &&
    link.name === 'ChatGPT' && Date.parse(link.expiresAt) > now &&
    (!link.workspaceWide || workspaceAccess(link.scopes).valid))
}
