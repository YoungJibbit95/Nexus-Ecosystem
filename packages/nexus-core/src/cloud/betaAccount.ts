import type { NativeCloud } from './nativeChannel'

export type Identity = {
  account: string
  username: string
  role: 'developer' | 'admin' | 'owner'
  expiresAt: number
}
export type Workspace = {
  id: string, name: string, kind?: 'personal'|'team', teamName?: string,
  planTier?: 'pro'|'lifetime'|'lifetime_pro', agentEligible?: boolean, journalBytes?: number,
  journalByteLimit?: number, changeCount?: number, changeLimit?: number, workspaceLimit?: number
}
export type AgentMail = {
  messages: { id: string, text: string, at: number, readAt?: number, reply?: string, repliedAt?: number }[]
  events: { name: string, at: number }[]
}
export type Client = 'main' | 'mobile'
export type NoteLabel = { id: string, title: string }
export type DeviceInfo = { id: string, name: string, client: Client, expiresAt: string }
export const permissions = {
  'drafts:write': 'Entwürfe an Nexus senden',
  'notes:read': 'Ausgewählte Notizen lesen',
  'notes:write': 'Ausgewählte Notizen bearbeiten',
  'planning:propose': 'Aufgaben, Erinnerungen und Termine vorschlagen',
  'notes:create': 'Neue Notizen erstellen',
} as const
export type Permission = keyof typeof permissions
export type Connection = {
  agentEligible?: boolean
  reviews?: { id: string, summary: string }[]
  id: string, name: string, scopes: string[], expiresAt: string, status: 'pending' | 'connected'
}
type Grant = Omit<Connection, 'status'> & { code: string }
type Account = { account: string }
type Target = Account & { workspace: string }
export interface BetaCloud extends NativeCloud {
  profile(): Promise<{ beta: boolean, daily?: boolean, deviceSuffix?: string }>
  login(): Promise<Identity>
  current(): Promise<Identity | null | undefined>
  refresh(input: Account): Promise<Identity>
  devices(input: Target): Promise<{ items: DeviceInfo[] }>
  revokeDevice(input: Target & { id: string }): Promise<void>
  connections(input: Target & { decision?: 'accept'|'dismiss', requestId?: string, connectionId?: string,
    conversation?: 'poll'|'send'|'clear', messageId?: string, text?: string }): Promise<{ items: Connection[], mail?: AgentMail }>
  createConnection(input: Target & { scopes: string[], noteIds: string[] }): Promise<Grant>
  revokeConnection(input: Target & { id: string }): Promise<void>
}

export function identity(value: Identity, expected?: string): Identity {
  const { account, username, role, expiresAt } = value
  if (typeof account !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(account) ||
      (expected !== undefined && account !== expected) ||
      typeof username !== 'string' || !username.trim() ||
      !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) throw new Error('unauthorized')
  if (role !== 'developer' && role !== 'admin' && role !== 'owner') throw new Error('forbidden')
  return { account, username, role, expiresAt }
}

// The same account can return to its own offline journal. Different accounts
// can never select each other's local catalog, including after a cold start.
export async function localScope(client: Client, account: string, remote: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(remote)) throw new Error('workspace')
  const bytes = new TextEncoder().encode(JSON.stringify(['nx-cloud-beta-v1', client, account, remote]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  digest[6] = 0x80 | (digest[6] & 15)
  digest[8] = 0x80 | (digest[8] & 63)
  const hex = Array.from(digest.subarray(0, 16), x => x.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-')
}

export function connectionRequest(scopes: Permission[], selected: string[], notes: NoteLabel[]) {
  const allowed = Object.keys(permissions).filter(k => scopes.includes(k as Permission))
  if (!allowed.length || allowed.length !== scopes.length ||
      (scopes.includes('notes:write') && !scopes.includes('notes:read'))) throw new Error('permissions')
  const noteIds = scopes.includes('notes:read') ? [...new Set(selected)] : []
  if (scopes.includes('notes:read') && !noteIds.length) throw new Error('selection')
  if (noteIds.length > 32 || noteIds.some(id => !id || !notes.some(note => note.id === id))) throw new Error('selection')
  return { scopes: allowed, noteIds }
}

export function errorCode(error: unknown) {
  const candidate = error as { code?: string, message?: string } | null
  return ['pending-device', 'unauthorized', 'forbidden', 'offline', 'expired', 'permissions', 'selection', 'unpaired', 'storage']
    .find(code => [candidate?.code, candidate?.message].includes(code)) ?? 'unavailable'
}
