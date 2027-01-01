import { errorCode, type AgentMail, type Connection, type Workspace } from './betaAccount.ts'
import type { BetaSession, Linked } from './betaSession'
import { activeAgents } from './hubGate.ts'

// Kept only in this linked session. A pending ID lets a retry after an
// interrupted handoff use the server's idempotent send on the same connection.
export type Draft = { text:string, direct?:true, pending?:{ id:string, text:string, autoReply?:true } }
export type Drafts = Map<string,Draft>

export function inProgress(mail?:AgentMail) {
  return mail?.messages.find(m=>m.autoStatus==='queued' || m.autoStatus==='running')
}

export function acceptsPost(item:AgentMail['messages'][number], post:NonNullable<Draft['pending']>) {
  return item.id===post.id && item.text===post.text && !!item.autoStatus===(post.autoReply===true)
}

export function preparePost(drafts:Drafts, id:string, mail?:AgentMail) {
  const draft=drafts.get(id)
  const text=draft?.text.trim()
  if (!draft || !text || text.length>1200 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(text)) return
  if (draft.direct && (mail?.autoReply!==true || inProgress(mail))) return
  // Never reuse an interrupted send under a different delivery mode.
  if (draft.pending?.text===text && draft.pending.autoReply!==draft.direct) return
  if (draft.pending?.text!==text) draft.pending={id:crypto.randomUUID(),text,...(draft.direct?{autoReply:true}:{})}
  return draft.pending
}

export function acknowledge(drafts:Drafts, id:string, mail:AgentMail) {
  const draft=drafts.get(id)
  const pending=draft?.pending
  if (!draft || !pending || !mail.messages.some(item=>acceptsPost(item,pending))) return false
  delete draft.pending
  if (draft.text.trim()===pending.text) {
    if (draft.direct) draft.text=''
    else drafts.delete(id)
  }
  return true
}

export function selectAgent(agents:Connection[],preferred:string) {
  if (preferred) return agents.find(agent=>agent.id===preferred)
  return agents.length===1 ? agents[0] : undefined
}

export function mailStatus(mail:AgentMail) {
  const open=mail.messages.filter(m=>!m.reply && m.autoStatus!=='failed')
  const manual=open.filter(m=>!m.autoStatus)
  const ready=manual.filter(m=>!m.readAt).length
  return {ready,retrieved:manual.length-ready,full:open.length>=8}
}

// Nexus knows the grant and the linked target. It cannot inspect which tools
// an external ChatGPT client has loaded for the current conversation.
export const mailPrompt='Prüfe, ob read_agent_messages und reply_agent_message verfügbar sind. Falls ein Werkzeug fehlt, sag mir das und halte an. Nutze nur die von mir ausgewählte Nexus-Verbindung. Frage bei unklarem Ziel nach. Rufe dort meine neuen Nachrichten ab und antworte über Nexus. Ändere nichts ohne meine Bestätigung.'
export const loginHint='Die Nexus-Sitzung ist abgelaufen. Öffne „Konto & Cloud“ und wähle „Mit Nexus anmelden“.'
export const grantHint='Die ChatGPT-Freigabe ist nicht mehr aktiv. Prüfe unter „Freigaben“ die Verbindung für diesen Workspace.'

export function chatFailure(error:unknown) {
  const code=errorCode(error)
  if (code==='expired' || code==='unauthorized') return 'login'
  if (code==='forbidden' || code==='missing') return 'grant'
}

export function chatProblem(session:BetaSession, linked:Linked, workspace:Workspace, agent:Connection, now=Date.now()) {
  if (linked.signal.aborted || !session.isLinked(linked) || !workspace.id || workspace.id!==linked.workspace.id) return 'target'
  if (!Number.isFinite(linked.auth.expiresAt) || linked.auth.expiresAt<=now) return 'login'
  if (!activeAgents(linked.auth,workspace,[agent],now).length) return 'grant'
}

export function noteCapabilities(agent:Connection) {
  const read=agent.scopes.includes('notes:read')
  return {read,edit:read && agent.scopes.includes('notes:write'),create:agent.scopes.includes('notes:create')}
}
