import type { Connection, Identity, Workspace } from './betaAccount'

export function activeAgents(identity: Identity, workspace: Workspace | undefined, connections: Connection[], now = Date.now()) {
  if (!identity || !Number.isFinite(identity.expiresAt) || identity.expiresAt <= now ||
      !['admin','owner','developer'].includes(identity.role) || workspace?.agentEligible !== true ||
      !['pro','lifetime','lifetime_pro'].includes(workspace.planTier ?? '')) return []
  return connections.filter(link => link.agentEligible === true && link.status === 'connected' &&
    link.name === 'ChatGPT' && Date.parse(link.expiresAt) > now)
}
