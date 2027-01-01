import { workspaceAccess, type Connection } from './betaAccount.ts'

// Only remember which code was requested in this dialog. The server's
// response after consent is authoritative, even if a different grant is broader.
export type GrantRequest = { id: string, collaborate: boolean }

export function connectionOverview(items: Connection[], request?: GrantRequest, now = Date.now()) {
  const valid = (item: Connection) => Date.parse(item.expiresAt) > now
  const active = items.filter(item => item.status === 'connected' && valid(item))
  const waiting = items.some(item => item.status === 'pending' && valid(item))
  const expired = !active.length && items.some(item => !valid(item))
  const selected = request ? items.find(item => item.id === request.id)
    : active.length === 1 ? active[0] : undefined
  const wide = active.filter(item => item.workspaceWide).map(item => workspaceAccess(item.scopes))
  const hasFull = wide.some(access => access.canChange)
  const readOnly = active.filter(item => item.workspaceWide && item.scopes.length === 1 && item.scopes[0] === 'notes:read').length
  const focused = selected && active.includes(selected) ? selected : undefined
  const access = focused?.workspaceWide ? workspaceAccess(focused.scopes) : undefined
  const limited = access ? access.valid && !access.canChange
    : !request && !focused && wide.some(rights => rights.valid && !rights.canChange)
  const reduced = !!request?.collaborate && limited

  let label: string
  if (request && !selected) label = 'Anfrage nicht mehr aktiv'
  else if (selected && !valid(selected)) label = 'Freigabe abgelaufen'
  else if (selected?.status === 'pending') label = 'Bestätigung ausstehend'
  else if (access) label = 'Workspace · ' + access.summary
  else if (focused) label = 'Individuelle Freigabe · ' + (focused.scopes.length === 1 ? '1 Recht' : focused.scopes.length + ' Rechte')
  else if (active.length) label = active.length + ' Freigaben' + (readOnly ? ' · ' + readOnly + ' nur lesend' : '')
  else label = waiting ? 'Bestätigung ausstehend' : expired ? 'Freigabe abgelaufen' : 'Keine aktive Freigabe'

  return { label, connected: active.length > 0, waiting, expired, limited, reduced, hasFull }
}
