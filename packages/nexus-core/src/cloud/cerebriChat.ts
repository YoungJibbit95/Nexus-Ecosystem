import type { PlanningDocument, PlanningSnapshot } from '../planning/domain'
import type { PreviewSolution } from '../planning/cerebri/localPreview'
import type { AgentMail, Connection, Workspace } from './betaAccount'
import type { BetaSession, Linked } from './betaSession'
import type { SyncStatus } from './syncStatus'
import type { Channel } from './workspaceSync'
import { activeAgents } from './hubGate.ts'
import { mailStatus, preparePost, type Draft } from './agentPost.ts'

type Source = {
  sync(): SyncStatus
  blocked(): boolean
  capture(): PlanningSnapshot
  document(): PlanningDocument
  tasks(): readonly unknown[]
  subscribe(listener:()=>void): ()=>void
}
export type ChatContext = { linked:Linked, session:BetaSession, workspace:Workspace, agent:Connection }
export type ChatCapture = PlanningSnapshot & {
  current(allowWorking?:boolean):boolean
  subscribe:Source['subscribe']
}
export type ChatPlanning = {
  ready(ctx:ChatContext):boolean
  open(ctx:ChatContext):ChatCapture | undefined
}

// An individual note selection never grants access to the planning calendar.
export function permitsPlanning({session,linked,workspace,agent}:ChatContext) {
  return session.isLinked(linked) && !linked.signal.aborted && workspace.id===linked.workspace.id && !!linked.device &&
    (session.client==='main' || session.client==='mobile') &&
    (!workspace.connectionStatus || workspace.connectionStatus==='ready') &&
    agent.workspaceWide===true && activeAgents(linked.auth,workspace,[agent]).length===1
}

export function chatPlanning(scope:string, channel:Channel, source:Source):ChatPlanning {
  function ready(ctx:ChatContext,allowWorking=false) {
    try {
      const {linked,session}=ctx
      const local=session.main?.project
      if (local) session.main!.links.check(local.id,scope,false)
      const sync=source.sync()
      return !!scope && scope!=='local' && channel.workspace===scope && channel.remote===linked.workspace.id &&
        channel.client===session.client && channel.device===linked.device && channel.account===linked.auth.account &&
        permitsPlanning(ctx) && !source.blocked() && !!sync.lastSync && sync.lastSync<=Date.now() && Date.now()-sync.lastSync<60_000 &&
        !sync.pending && !sync.waiting && !sync.more && !sync.conflicts &&
        (sync.state==='ready' || (allowWorking && sync.state==='working'))
    } catch { return false }
  }
  return {ready,open(ctx) {
    if (!ready(ctx)) return
    try {
      const snapshot=source.capture()
      const tasks=JSON.stringify(snapshot.tasks)
      const {generation,revision}=snapshot.planning
      const {auth}=ctx.linked
      const {role,account}=auth
      const document=source.document()
      // The store replaces its document on restore. Task edits can also bypass
      // planning commands, so compare task content independently of revision.
      const current=(allowWorking=false)=>{
        try {
          return ready(ctx,allowWorking) && auth===ctx.linked.auth && auth.role===role && auth.account===account &&
            source.document()===document &&
            document.generation===generation && document.revision===revision &&
            JSON.stringify(source.tasks())===tasks
        } catch { return false }
      }
      if (current()) return {...snapshot,current,subscribe:source.subscribe}
    } catch { return }
  }}
}

// Check the specific connection and device again at handoff. No planning
// content is included in these existing account-scoped reads.
export async function verifyChat(ctx:ChatContext) {
  const {session,linked,agent}=ctx
  const {account}=linked.auth
  const target={account,workspace:linked.workspace.id}
  if (!permitsPlanning(ctx)) return false
  try {
    const auth=await session.refresh()
    if (auth!==linked.auth || auth.account!==account || linked.signal.aborted) return false
    const [spaces,devices,grants]=await Promise.all([
      session.native.workspaces({account}), session.native.devices(target), session.native.connections(target),
    ])
    const workspace=spaces.items.find(item=>item.id===target.workspace)
    const grant=grants.items.find(item=>item.id===agent.id)
    return !!workspace && !!grant && permitsPlanning({...ctx,workspace,agent:grant}) &&
      grant.scopes.length===agent.scopes.length && grant.scopes.every(scope=>agent.scopes.includes(scope)) &&
      devices.items.some(item=>item.id===linked.device && item.client===session.client && Date.parse(item.expiresAt)>Date.now())
  } catch { return false }
}

const heading='Cerebri · Zeitvorschläge · '
export const isTimeMessage=(text:string)=>text.startsWith(heading)
export type TimeDraft={text:string,until:number}
export type TimeTransfer={
  post:NonNullable<Draft['pending']>
  verify():Promise<boolean>
  current():boolean
}
export function timeTransfer(ctx:ChatContext, capture:ChatCapture, live:()=>boolean,
    draft:TimeDraft, direct:boolean, mail:AgentMail):TimeTransfer | undefined {
  const current=()=>live() && Date.now()<draft.until && capture.current()
  if (!current() || mailStatus(mail).full) return
  // Keep the existing composer and its pending message ID completely separate.
  const isolated=new Map<string,Draft>([[ctx.agent.id,{text:draft.text,direct:direct?true:undefined}]])
  const post=preparePost(isolated,ctx.agent.id,mail)
  if (post) return {post,verify:async()=>current() && await verifyChat(ctx) && current(),current}
}

export function timeDraft(solution:PreviewSolution):TimeDraft | undefined {
  try {
    const {timeZone,durationMinutes,bestFound,slots}=solution
    if (solution.status!=='solution' || !solution.isCurrent() || typeof bestFound!=='boolean' ||
        !Number.isSafeInteger(durationMinutes) || durationMinutes<1 || durationMinutes>10080 ||
        typeof timeZone!=='string' || timeZone.length>128 || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone) ||
        !Array.isArray(slots) || !slots.length) return
    const format=new Intl.DateTimeFormat('de-DE',{ timeZone, day:'2-digit', month:'2-digit', year:'numeric',
      hour:'2-digit', minute:'2-digit', second:'2-digit', timeZoneName:'short' })
    const lines=[heading+durationMinutes+' Min · '+timeZone, bestFound?'Suche begrenzt · beste gefundene Zeiten':'Suche abgeschlossen']
    let until=Infinity
    for (const {start,end} of slots.slice(0,3)) {
      const a=Date.parse(start), b=Date.parse(end)
      if (!Number.isFinite(a) || a<=Date.now() || b-a!==durationMinutes*60_000) return
      until=Math.min(until,a)
      lines.push(format.format(a)+' – '+format.format(b))
    }
    lines.push('Welche dieser Zeiten würdest du empfehlen? Bitte vergleiche nur diese Optionen, ohne weitere Daten abzurufen. Bitte nichts buchen oder ändern.')
    return {text:lines.join('\n'),until}
  } catch { return }
}
