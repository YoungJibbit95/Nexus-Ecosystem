import type { NativeCloud } from './nativeChannel'

export type Identity = {
  account: string
  username: string
  role: 'developer' | 'admin' | 'owner'
  agentPlanTier?: PlanTier
  mobileViews?: Partial<Record<'canvas'|'flux',boolean>>
  expiresAt: number
}
export type PlanTier = 'pro'|'lifetime'|'lifetime_pro'|'admin'
export type Workspace = {
  workspaceReadOnly?:true, connectionStatus?:'ready'|'pending'|'disabled',
  id: string, name: string, kind?: 'personal'|'team', teamName?: string,
  planTier?: PlanTier, accountJournalBytes?:number, accountJournalByteLimit?:number, agentEligible?: boolean, journalBytes?: number,
  journalByteLimit?: number, changeCount?: number, changeLimit?: number, workspaceLimit?: number
}
export type AutoStatus = 'queued'|'running'|'failed'|'answered'
export type AgentMail = {
  autoReply?: true
  messages: { id: string, text: string, at: number, readAt?: number, reply?: string, repliedAt?: number, autoStatus?: AutoStatus }[]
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
  workspaceWide?: boolean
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
    conversation?: 'poll'|'send'|'clear', messageId?: string, text?: string, autoReply?: true }): Promise<{ items: Connection[], mail?: AgentMail }>
  createConnection(input: Target & { scopes: string[], noteIds: string[], workspaceWide?: true }): Promise<Grant>
  revokeConnection(input: Target & { id: string }): Promise<void>
}

export function identity(value: Identity, expected?: string): Identity {
  const { account, username, role, expiresAt } = value
  if (typeof account !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(account) ||
      (expected !== undefined && account !== expected) ||
      typeof username !== 'string' || !username.trim() ||
      !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) throw new Error('unauthorized')
  if (role !== 'developer' && role !== 'admin' && role !== 'owner') throw new Error('forbidden')
  const tier=value.agentPlanTier
  const allowed=tier && (['pro','lifetime','lifetime_pro'].includes(tier) || (tier==='admin' && role!=='developer'))
  return { account, username, role, expiresAt, ...(allowed ? {agentPlanTier:tier} : {}) }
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

const workspaceScopes:Permission[]=['notes:read','notes:write','planning:propose','notes:create']

// The workspace determines which records are visible. OAuth independently
// determines the permitted actions, which can be narrower than our request.
export function workspaceAccess(scopes:readonly string[]) {
  const has=(scope:Permission)=>scopes.includes(scope)
  const valid=has('notes:read') && new Set(scopes).size===scopes.length &&
    scopes.every(scope=>workspaceScopes.some(allowed=>allowed===scope))
  if (!valid) return { valid, canChange:false, summary:'Rechte prüfen', details:'Diese Freigabe ist unvollständig. Bitte neu verbinden.' }
  const canChange=workspaceScopes.every(has)
  const actions=['Lesen']
  if (has('notes:write')) actions.push('Notizen bearbeiten')
  if (has('notes:create')) actions.push('Notizen erstellen')
  if (has('planning:propose')) actions.push('Planung vorschlagen')
  const summary=canChange ? 'Alle vier Rechte' : actions.length===1 ? 'Nur lesen' : actions.join(' · ')
  const details=[
    'Alle synchronisierten Inhalte lesen und durchsuchen, auch künftige.',
    has('notes:write') && 'Notizen direkt bearbeiten.',
    has('notes:create') && 'Neue Notizen erstellen.',
    has('planning:propose') && 'Aufgaben, Erinnerungen und Termine zur Prüfung vorschlagen.',
    canChange && 'Änderungen an bestehenden Einträgen und Umbenennungen vorschlagen.',
  ].filter(Boolean).join(' ')
  return { valid, canChange, summary, details }
}

// A broad grant is a separate, explicit user action. A missing selection
// in the per-note wizard must never silently become workspace-wide.
export function readingRequest(workspace: Workspace) {
  if (workspace.workspaceReadOnly !== true || workspace.agentEligible !== true || (workspace.connectionStatus!==undefined&&workspace.connectionStatus!=='ready'))
    throw new Error('permissions')
  return {scopes:['notes:read'],noteIds:[] as string[],workspaceWide:true as const}
}

export function wholeWorkspaceRequest() {
  return {scopes:[...workspaceScopes],noteIds:[] as string[],workspaceWide:true as const}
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
  return ['workspace-busy','invalid','missing','pending-device', 'pending-email', 'pending-role', 'cancelled', 'unauthorized', 'forbidden', 'offline', 'expired', 'permissions', 'selection', 'unpaired', 'storage', 'keychain', 'session-damaged', 'storage-read', 'setup-name', 'setup-incomplete', 'connection-denied', 'conflict', 'full', 'rate_limited']
    .find(code => [candidate?.code, candidate?.message].includes(code)) ?? 'unavailable'
}

export function retrySeconds(error: unknown) {
  const hint = error as { retryAfterSeconds?: unknown, data?: { retryAfterSeconds?: unknown } }
  const value = hint?.retryAfterSeconds ?? hint?.data?.retryAfterSeconds
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 60 ? value : undefined
}

export const closedReviewNotice = 'Dieser Vorschlag ist nicht mehr offen. Er wurde möglicherweise auf einem anderen Gerät bearbeitet oder ist abgelaufen.'

export async function decideReview(native: Pick<BetaCloud,'connections'>,
  input: Target & { connectionId:string, requestId:string, decision:'accept'|'dismiss' }) {
  try {
    await native.connections(input)
    return 'recorded'
  } catch (error) {
    // Only the server's terminal response retires the card. Do not retry a write.
    if (errorCode(error) !== 'missing') throw error
    return 'closed'
  }
}
