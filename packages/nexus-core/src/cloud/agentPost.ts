import type { AgentMail, Connection } from './betaAccount'
// Kept only in this linked session. A pending ID lets a retry after an
// interrupted handoff use the server's idempotent send on the same connection.
export type Draft = { text:string, pending?:{ id:string, text:string } }
export type Drafts = Map<string,Draft>
export function preparePost(drafts:Drafts, id:string) {
  const draft=drafts.get(id)
  const text=draft?.text.trim()
  if (!draft || !text || text.length>1200 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(text)) return
  if (draft.pending?.text!==text) draft.pending={id:crypto.randomUUID(),text}
  return draft.pending
}
export function acknowledge(drafts:Drafts, id:string, mail:AgentMail) {
  const draft=drafts.get(id)
  const pending=draft?.pending
  if (!draft || !pending || !mail.messages.some(item=>item.id===pending.id && item.text===pending.text)) return false
  delete draft.pending
  if (draft.text.trim()===pending.text) drafts.delete(id)
  return true
}
export function selectAgent(agents:Connection[],preferred:string) {
  if (preferred) return agents.find(agent=>agent.id===preferred)
  return agents.length===1 ? agents[0] : undefined
}
export function mailStatus(mail:AgentMail) {
  const open=mail.messages.filter(m=>!m.reply)
  const ready=open.filter(m=>!m.readAt).length
  return {ready,retrieved:open.length-ready,full:open.length>=8}
}
