// No URL, token store, background work or implicit retry. The application owns the transport.
export type Request = {
  scope: 'account' | 'device'
  method: 'GET' | 'POST' | 'DELETE'
  path: string
  body?: unknown
}
export type Transport = (request: Request) => Promise<{ status: number, body: unknown }>
export type App = 'main' | 'mobile'
export type Target = App | 'both'
export type Decision = 'saved' | 'dismissed'
export type Draft =
  | { kind: 'note', title: string, content: string }
  | { kind: 'reminder', title: string, msg: string, datetime: string }

const kinds = ['note', 'reminder', 'reminderOccurrence', 'task', 'event', 'canvas',
  'folder', 'collection', 'code', 'block', 'availability'] as const
export type Kind = typeof kinds[number]
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type RecordKey = { kind: Kind, id: string }
type Operation = { op: 'put', value: { [key: string]: Json } } | { op: 'delete', value?: never }
export type Mutation = RecordKey & Operation & { key: string, baseVersion: number }
export type Change = RecordKey & Operation & { seq: number, version: number }
export const largeNoteBytes = 2 * 1024 * 1024
export const largeCanvasBytes = 1024 * 1024
export type Page = { canvasBytes?:number, noteBytes?:number, cursor: string, highWater: number, hasMore: boolean, changes: Change[] }

const statuses = {
  invalid: 400, unauthorized: 401, forbidden: 403, missing: 404, conflict: 409,
  expired: 410, full: 429, rate_limited: 429, unavailable: 503,
} as const
type ApiCode = keyof typeof statuses
type Code = ApiCode | 'transport' | 'protocol' | 'entry_too_large' | 'update_required'
export type Quota = Readonly<{reason:'workspace_changes'|'workspace_bytes'|'account_bytes', added:number, limit:number}>
export type EntryLimit = Readonly<{unit:'bytes'|'nodes'|'metadata', used:number, limit:number}>
export function quotaHint(error: unknown): Quota | undefined {
  if (!object(error)) return
  const {reason,added,limit}=error
  if (reason!=='workspace_changes' && reason!=='workspace_bytes' && reason!=='account_bytes') return
  const cap=reason==='workspace_changes' ? 10000 : reason==='workspace_bytes' ? 268435456 : 1073741824
  if (limit===cap && typeof added==='number' && Number.isSafeInteger(added) && added>0 &&
      added<=(reason==='workspace_changes' ? 1 : largeNoteBytes))
    return Object.freeze({reason,added,limit:cap})
}
export class CloudError extends Error {
  readonly code: Code
  readonly retryAfterMs?: number
  readonly quota?: Quota
  constructor(code: Code, retryAfterMs?: number, quota?:Quota) {
    super(code)
    this.name = 'CloudError'
    if (retryAfterMs !== undefined) this.retryAfterMs = retryAfterMs
    if (quota) this.quota=quota
    this.code = code
  }
}

function check(condition: unknown, code: Code = 'protocol'): asserts condition {
  if (!condition) throw new CloudError(code)
}

type Fields = Record<string, unknown>
const object = (v: unknown): v is Fields => v !== null && typeof v === 'object' &&
  [null, Object.prototype].includes(Object.getPrototypeOf(v))
const text = (v: unknown): v is string => typeof v === 'string' && !v.includes('\0') &&
  !/[\ud800-\udfff]/u.test(v)
const uuid = (v: unknown): v is string => text(v) && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v)
// Match the inbox service. Date.parse also accepts midnight on the following day.
function timestamp(v: unknown): v is string {
  if (!text(v) || v.startsWith('0000')) return false
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(v)
  return !!match && Number.isFinite(Date.parse(v)) && new Date(match[1]).toISOString().slice(0, 10) === match[1]
}
const app = (v: unknown): v is App => v === 'main' || v === 'mobile'
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10_000

function pathId(id: string) {
  check(uuid(id), 'invalid')
  return id
}

function endpoint(request: Transport, scope: Request['scope']) {
  return async (method: Request['method'], route: string, payload?: unknown): Promise<unknown> => {
    let reply
    try {
      reply = await request({ scope, method, path: '/api/cloud/v1' + route,
        ...(payload === undefined ? {} : { body: payload }) })
    } catch {
      // Adapter exceptions may contain credentials, URLs or draft text.
      throw new CloudError('transport')
    }
    check(object(reply) && object(reply.body))
    const { status, body } = reply
    if (body.ok === false) {
      check(object(body.error) && typeof body.error.code === 'string' && Object.prototype.hasOwnProperty.call(statuses, body.error.code))
      const code = body.error.code as ApiCode
      check(statuses[code] === status)
      if (code==='full' && scope==='device' && method==='POST' && route==='/changes')
        throw new CloudError(code,undefined,quotaHint(body.error))
      if (code === 'rate_limited') {
        const seconds = body.error.retryAfterSeconds
        throw new CloudError(code, 1000 * (typeof seconds === 'number' && Number.isInteger(seconds) &&
          seconds >= 1 && seconds <= 60 ? seconds : 60))
      }
      if (code === 'invalid' && body.error.reason === 'update_required') throw new CloudError('update_required')
      if (code === 'invalid' && body.error.reason === 'entry_too_large') throw new CloudError('entry_too_large')
      throw new CloudError(code)
    }
    check(status === 200 && body.ok === true && Object.prototype.hasOwnProperty.call(body, 'item'))
    return body.item
  }
}

function list<T>(value: unknown, parse: (item: unknown) => T): T[] {
  check(Array.isArray(value) && value.length <= 100)
  return value.map(parse)
}

function inboxEntry(row: unknown) {
  check(object(row) && uuid(row.id) && timestamp(row.createdAt) && object(row.draft))
  const { kind, title, content, msg, datetime } = row.draft
  check(text(title) && title.trim() && title.length <= 140)
  let draft: Draft
  if (kind === 'note') {
    check(text(content) && content.length <= 4000)
    draft = { kind, title, content }
  } else {
    check(kind === 'reminder' && text(msg) && msg.length <= 4000 && timestamp(datetime))
    draft = { kind, title, msg, datetime }
  }
  return { id: row.id, createdAt: row.createdAt, draft }
}

const reserved = new Set(['constructor', 'prototype', '__proto__'])
function payloadIssue(value: unknown, limit=32768, measure?:(detail:EntryLimit)=>void): 'size'|'schema'|undefined {
  const board = limit === largeCanvasBytes
  const maxNodes = board ? 32768 : 4096
  let nodes = 0
  function visit(v: unknown, depth: number): boolean {
    if (++nodes > maxNodes || depth > 16) return false
    if (v === null || typeof v === 'boolean' || text(v)) return true
    if (typeof v === 'number') return Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v))
    if (Array.isArray(v)) return v.every(child => visit(child, depth + 1))
    return object(v) && Object.entries(v).every(([k, child]) =>
      text(k) && !reserved.has(k) && visit(child, depth + 1))
  }
  function excess(unit:EntryLimit['unit'],used:number,limit:number) {
    measure?.({unit,used,limit})
    return 'size' as const
  }
  if (!object(value) || !visit(value, 0)) return nodes > maxNodes ? excess('nodes',nodes,maxNodes) : 'schema'
  const encoded = JSON.stringify(value)
  if (!measure && encoded.length > limit) return 'size'
  const encoder = new TextEncoder()
  const size = encoder.encode(encoded).length
  if (size > limit) return excess('bytes',size,limit)
  if (size <= 32768 && nodes > 4096) return excess('nodes',nodes,4096)
  if (board && size > 32768) return Array.isArray(value.nodes) && Array.isArray(value.connections) ? undefined : 'schema'
  if (size > 32768) {
    const metadata=typeof value.content==='string' ? encoder.encode(JSON.stringify({...value,content:''})).length : size
    if (metadata>32768) return excess('metadata',metadata,32768)
  }
}

function recordKey(row: Fields): row is Fields & RecordKey {
  return kinds.some(k => k === row.kind) && text(row.id) && !reserved.has(row.id) &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(row.id)
}

// The replica must use exactly the same preflight as the transport. An
// unsendable row is a local-only record, never a request to delete it.
export function journalIssue(kind: Kind, id: string, value: unknown, large=false, boards=false, measure?:(detail:EntryLimit)=>void): 'id'|'size'|'schema'|undefined {
  if (!recordKey({kind,id})) return 'id'
  return value === null ? undefined : payloadIssue(value,large && kind==='note' ? largeNoteBytes : large && boards && kind==='canvas' ? largeCanvasBytes : 32768,measure)
}

function operation(row: Fields,large=false, boards=false): row is Fields & Operation {
  return row.op === 'put' ? payloadIssue(row.value,large && row.kind==='note' ? largeNoteBytes : large && boards && row.kind==='canvas' ? largeCanvasBytes : 32768) === undefined : row.op === 'delete' && !Object.prototype.hasOwnProperty.call(row, 'value')
}

function page(item: unknown, cursor: string, limit: number): Page {
  check(object(item) && text(item.cursor) && item.cursor.length > 0 && item.cursor.length <= 128 &&
    count(item.highWater) && typeof item.hasMore === 'boolean' &&
    Array.isArray(item.changes) && item.changes.length <= limit)
  const { highWater, hasMore } = item
  const large = item.noteBytes===largeNoteBytes
  check(item.noteBytes===undefined || large)
  const boards = large && item.canvasBytes===largeCanvasBytes
  check(item.canvasBytes===undefined || boards)
  check(item.byteLimited===undefined || (large && item.byteLimited===true && hasMore && item.changes.length>0 && item.changes.length<limit))
  let previous = cursor === '0' ? 0 : undefined
  const changes = item.changes.map((row: unknown): Change => {
    check(object(row) && recordKey(row) && operation(row,large,boards) &&
      count(row.seq) && row.seq > 0 && row.seq <= highWater &&
      count(row.version) && row.version > 0 && row.version <= row.seq &&
      (previous === undefined || row.seq === previous + 1))
    previous = row.seq
    const base = { seq: row.seq, kind: row.kind, id: row.id, version: row.version }
    return row.op === 'put' ? { ...base, op: row.op, value: row.value } : { ...base, op: row.op }
  })
  check((highWater === 0) === (item.cursor === '0'))
  if (changes.length === 0) check(!hasMore && item.cursor === cursor)
  else check(item.cursor !== cursor && hasMore === (changes[changes.length - 1].seq < highWater) &&
    (!hasMore || changes.length === limit || item.byteLimited===true))
  return { cursor: item.cursor, highWater, hasMore, changes, ...(large ? {noteBytes:largeNoteBytes} : {}), ...(boards ? {canvasBytes:largeCanvasBytes} : {}) }
}

export function createDeviceClient(request: Transport) {
  const call = endpoint(request, 'device')
  return {
    async inbox() { return list(await call('GET', '/inbox'), inboxEntry) },
    async resolve(id: string, decision: Decision) {
      check(decision === 'saved' || decision === 'dismissed', 'invalid')
      const row = await call('POST', '/inbox/' + pathId(id), { decision })
      check(object(row) && row.id === id && row.status === decision)
      return { id, status: decision }
    },
    async pull(cursor = '0', limit = 25) {
      check(text(cursor) && cursor.length > 0 && cursor.length <= 128 &&
        Number.isInteger(limit) && limit >= 1 && limit <= 50, 'invalid')
      const route = '/changes?cursor=' + encodeURIComponent(cursor) + '&limit=' + limit
      return page(await call('GET', route), cursor, limit)
    },
    async push(mutation: Mutation,large=false, boards=false) {
      check(object(mutation) && recordKey(mutation) && operation(mutation,large,boards) &&
        text(mutation.key) && /^[A-Za-z0-9._-]{8,100}$/.test(mutation.key) &&
        count(mutation.baseVersion), 'invalid')
      const { id, kind, op, baseVersion } = mutation
      const row = await call('POST', '/changes', mutation)
      check(object(row) && row.kind === kind && row.id === id && row.op === op &&
        count(row.seq) && count(row.version) && row.version === baseVersion + 1 &&
        row.seq >= row.version && typeof row.replayed === 'boolean')
      return { seq: row.seq, version: row.version, id, kind, op, replayed: row.replayed }
    },
  }
}

const validName = (name: unknown): name is string => text(name) && !!name.trim() &&
  name.length <= 80 && !/[\x00-\x1f\x7f]/.test(name)

function workspace(row: unknown) {
  check(object(row) && uuid(row.id) && validName(row.name) && timestamp(row.createdAt))
  return { id: row.id, name: row.name, createdAt: row.createdAt }
}

function device(row: unknown) {
  check(object(row) && app(row.client) && timestamp(row.expiresAt))
  return { ...workspace(row), client: row.client, expiresAt: row.expiresAt }
}

function grant(row: unknown) {
  check(object(row) && uuid(row.id) && (app(row.target) || row.target === 'both') &&
    timestamp(row.createdAt) && timestamp(row.expiresAt))
  const target: Target = row.target
  return { id: row.id, target, createdAt: row.createdAt, expiresAt: row.expiresAt }
}

export function createAccountClient(request: Transport) {
  const call = endpoint(request, 'account')
  const route = (workspaceId: string, collection: 'devices' | 'grants') =>
    '/workspaces/' + pathId(workspaceId) + '/' + collection

  async function revoke(workspaceId: string, collection: 'devices' | 'grants', id: string) {
    const row = await call('DELETE', route(workspaceId, collection) + '/' + pathId(id))
    check(object(row) && row.id === id && row.revoked === true)
    return { id, revoked: true }
  }

  return {
    async workspaces() { return list(await call('GET', '/workspaces'), workspace) },
    async registerWorkspace(id: string, name: string) {
      check(uuid(id) && validName(name), 'invalid')
      const row = workspace(await call('POST', '/workspaces', { id, name }))
      check(row.id === id && row.name === name.trim())
      return row
    },
    async devices(workspaceId: string) { return list(await call('GET', route(workspaceId, 'devices')), device) },
    async pairDevice(workspaceId: string, client: App, name: string) {
      check(app(client) && validName(name), 'invalid')
      const row = await call('POST', route(workspaceId, 'devices'), { client, name })
      check(object(row) && row.client === client && row.name === name.trim() &&
        text(row.token) && /^nd_[A-Za-z0-9_-]{43}$/.test(row.token))
      return { ...device(row), token: row.token }
    },
    revokeDevice: (workspaceId: string, id: string) => revoke(workspaceId, 'devices', id),
    async grants(workspaceId: string) { return list(await call('GET', route(workspaceId, 'grants')), grant) },
    async issueGrant(workspaceId: string, target: Target, ttlSeconds = 3600) {
      check((app(target) || target === 'both') && Number.isInteger(ttlSeconds) &&
        ttlSeconds >= 60 && ttlSeconds <= 86400, 'invalid')
      const row = await call('POST', route(workspaceId, 'grants'), { target, ttlSeconds })
      check(object(row) && row.target === target && text(row.token) && /^ng_[A-Za-z0-9_-]{43}$/.test(row.token))
      return { ...grant(row), token: row.token }
    },
    revokeGrant: (workspaceId: string, id: string) => revoke(workspaceId, 'grants', id),
  }
}
