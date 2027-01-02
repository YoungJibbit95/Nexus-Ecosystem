import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { Connection, Workspace } from './betaAccount'
import type { BetaSession, Linked } from './betaSession'
import { publishDesk } from './deskAccess'
import { setHubAccess } from './hubAccess'
import { activeAgents, authorizedWorkspace } from './hubGate'
import { chatFailure, loginHint, type Drafts } from './agentPost'
import { localRoute } from './localNavigation'

const Hub = lazy(() => import('./CloudHub'))
export type Snapshot = { workspaces: Workspace[], active: Workspace, agents: Connection[], pending:boolean, unavailable:boolean, lost?:boolean }

// Mounted only for the current linked account, never by a standalone local shell.
// A UI event can request a recheck, never supply membership, a tier or identities.
export function HubHost({ session, linked, launch=false, daily=false, memory, preferred }: {
  session:BetaSession, linked:Linked, launch?:boolean, daily?:boolean, memory?:Drafts, preferred?:string
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [visible, setVisible] = useState(false)
  const [issue, setIssue] = useState('')
  const [loading, setLoading] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const opened = useRef(launch)
  const position = useRef({chat:launch,agent:preferred})
  const remember = (chat:boolean, agent?:string) => { position.current={chat,agent} }
  const drafts = useRef<Drafts>(memory ?? new Map())
  const recheck = useRef<() => void>(() => {})
  const close = () => { opened.current=false; setIssue(''); setVisible(false); setLoading(false) }
  useEffect(() => {
    const owner = {}
    const { auth, signal, workspace } = linked
    let hadAccess = false
    let disposed = false, running = false, requested = false, timer: number
    const hide = () => {
      if (signal.aborted) drafts.current.clear()
      setHubAccess(owner,false)
      close()
      setSnapshot(undefined)
    }
    const unavailable = (message:string) => {
      const notify=opened.current && !document.hidden && !signal.aborted
      hide()
      if (notify) setIssue(message)
    }
    const check = async () => {
      if (running) { requested = true; return }
      if (disposed || document.hidden || signal.aborted || !navigator.onLine) return
      clearTimeout(timer)
      running = true
      let delay = 60000
      try {
        if (auth.expiresAt<=Date.now()) return unavailable(loginHint)
        const { items }: { items: Workspace[] } = await session.native.workspaces({ account:auth.account })
        if (disposed || signal.aborted || document.hidden) return
        const active = items.find(w => w.id === workspace.id)
        if (!active || !authorizedWorkspace(auth,active)) {
          drafts.current.clear()
          return unavailable('Nexus konnte die Berechtigung für diesen Workspace nicht bestätigen. Prüfe Konto, Tarif und Gerätefreigabe.')
        }
        const grants = await session.native.connections({ account:auth.account, workspace:workspace.id })
          .catch(error => {
            if (chatFailure(error)==='login') throw error
            return undefined
          })
        if (disposed || signal.aborted || document.hidden) return
        if (!navigator.onLine) return hide()
        const agents = activeAgents(auth, active, grants?.items ?? [])
        if (opened.current && !localRoute('settings')) return hide()
        const until = Math.min(auth.expiresAt, ...agents.map(link => Date.parse(link.expiresAt)))
        if (grants) for (const id of drafts.current.keys()) {
          if (!agents.some(a=>a.id===id)) drafts.current.delete(id)
        }
        if (agents.length) hadAccess = true
        setHubAccess(owner,true)
        setSnapshot({workspaces:items, active, agents, unavailable:!grants, lost:!!grants && hadAccess && !agents.length,
          pending:!!grants?.items.some(a=>a.status==='pending')})
        setVisible(opened.current)
        setLoading(false)
        delay = Math.min(opened.current ? 15000 : 45000, Math.max(100,until-Date.now()))
      } catch (error) {
        if (!disposed) unavailable(chatFailure(error)==='login' ? loginHint : 'Die Cloud antwortet gerade nicht. Deine lokalen Inhalte bleiben verfügbar.')
      } finally {
        running=false
        if (!disposed && !signal.aborted && !document.hidden) {
          timer=window.setTimeout(check, requested ? 0 : delay)
          requested=false
        }
      }
    }
    const open = (event?:Event) => {
      if (document.hidden || signal.aborted) return
      if (event) position.current.chat=(event as CustomEvent<unknown>).detail==='chat'
      opened.current=true
      setIssue('')
      if (!navigator.onLine) return unavailable('Du bist offline. Verbinde dieses Gerät mit dem Internet und versuche es erneut.')
      if (!localRoute('settings')) return unavailable('Der Workspace wird noch geladen. Versuche es gleich erneut.')
      setLoading(true)
      void check()
    }
    const resume = () => {
      if (document.hidden) { clearTimeout(timer); setIssue(''); setHubAccess(owner,false); setVisible(false); setLoading(false); setSnapshot(undefined) }
      else void check()
    }
    recheck.current=()=>{ if (opened.current) void check(); else open() }
    window.addEventListener('nexus-cloud-hub', open)
    window.addEventListener('online',check)
    window.addEventListener('offline',hide)
    document.addEventListener('visibilitychange',resume)
    signal.addEventListener('abort',hide)
    if (opened.current) open()
    else void check()
    return () => {
      disposed=true
      if (signal.aborted) drafts.current.clear()
      clearTimeout(timer)
      setHubAccess(owner,false)
      window.removeEventListener('nexus-cloud-hub',open)
      window.removeEventListener('online',check)
      window.removeEventListener('offline',hide)
      document.removeEventListener('visibilitychange',resume)
      signal.removeEventListener('abort',hide)
    }
  }, [session,linked])
  useEffect(()=>{
    if(snapshot && snapshot.agents.length && session.isLinked(linked) && !linked.signal.aborted &&
       snapshot.active.id===linked.workspace.id) return publishDesk({
         session,linked,agents:snapshot.agents,
         // Never host a second live composer while the Cloud dialog is open.
         chat:visible || loading ? undefined : {
           workspace:snapshot.active,drafts:drafts.current,daily,refresh:()=>recheck.current(),
         },
       })
  },[snapshot,session,linked,visible,loading,daily])
  // Don't cover the composer with the software keyboard. Ignore pinch zoom.
  const ready = !!issue || loading || (!!snapshot && visible)
  useEffect(() => {
    const panel = dialog.current
    if (!ready || !panel) return
    if (!panel.open) panel.showModal()
    const viewport=window.visualViewport
    const resize=()=>{
      const active=viewport && viewport.scale===1 && viewport.height < window.innerHeight-80
      panel.toggleAttribute('data-keyboard',!!active)
      if (active) {
        panel.style.setProperty('--nh-visible',viewport.height+'px')
        panel.style.setProperty('--nh-top',viewport.offsetTop+'px')
      }
    }
    resize()
    viewport?.addEventListener('resize',resize)
    viewport?.addEventListener('scroll',resize)
    return () => {
      viewport?.removeEventListener('resize',resize)
      viewport?.removeEventListener('scroll',resize)
      panel.close()
    }
  }, [ready])
  if (!ready) return null
  if (issue || !snapshot) return <dialog ref={dialog} className="nxb-account" aria-label="Cloud und Agent"
    onCancel={e=>{ e.preventDefault(); close() }}>
    <header className="nxb-head"><h2>Cloud &amp; Agent</h2><button onClick={close}>Schließen</button></header>
    {issue ? <><p role="status">{issue}</p>
      <button className="nxb-primary" onClick={()=>recheck.current()}>Erneut prüfen</button></> :
      <p role="status">Berechtigungen werden geprüft … <progress aria-label="Verbindung"/></p>}
  </dialog>
  const load = <div role="status" style={{padding:24,color:'#c4f1ff'}}>Verbindung wird geprüft … <progress aria-label="Verbindung"/></div>
  return <dialog ref={dialog} className="nx-hub" data-mode={session.main && getComputedStyle(document.querySelector('.nxb-account') ?? document.body).colorScheme==='light'?'light':'dark'} aria-label="Cloud und Agent" onCancel={e=>{ e.preventDefault(); close() }}>
    {loading ? load : <Suspense fallback={load}>
      <Hub daily={daily} preferred={position.current.agent} focusChat={position.current.chat} remember={remember} drafts={drafts.current} session={session} linked={linked} snapshot={snapshot} close={close} refresh={()=>recheck.current()}/>
    </Suspense>}
  </dialog>
}
