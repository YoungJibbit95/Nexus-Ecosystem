import React, { useEffect, useRef, useState } from 'react'
import { localScope, workspaceAccess } from './betaAccount'
import { requestEntityNavigation } from '../planning/entityNavigation'
import { localRoute } from './localNavigation'
import { Glyph } from './CloudGuide'
import { HubFiles, type HubFile } from './HubFiles'
import { selectAgent, type Drafts } from './agentPost'
import { HubChat } from './HubChat'
import type { Snapshot } from './HubHost'
import type { Linked, BetaSession } from './betaSession'
import type { Workspace } from './betaAccount'
import './cloudHub.css'
import './chatFlow.css'

const format = new Intl.NumberFormat('de-DE',{maximumFractionDigits:1})
const number = (value:number) => format.format(value)
function bytes(value:number) {
  return value>=1073741824 ? number(value/1073741824)+' GiB' : value>=1048576 ? number(value/1048576)+' MiB' : value>=1024 ? number(value/1024)+' KiB' : value+' B'
}
function Meter({value,max,label,unit=number}:{value?:number,max?:number,label:string,unit?:(n:number)=>string}) {
  if (typeof value !== 'number' || !max) return null
  return <div className="nh-meter" data-alert={value/max>=0.9}>
    <div><strong>{label}</strong><span>{unit(value)} von {unit(max)}</span></div>
    <progress aria-label={label} max={max} value={value}/>
  </div>
}
function Emblem() {
  return <svg className="nh-emblem" aria-hidden="true" viewBox="0 0 64 54" fill="none" stroke="currentColor">
    <g transform="rotate(-24 32 27)">
      <ellipse cx="32" cy="27" rx="31" ry="15" opacity=".45"/>
      <ellipse className="nh-orbit" pathLength="100" cx="32" cy="27" rx="31" ry="15" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 49"/>
    </g>
    <path d="M23 37h18a7 7 0 0 0 0-14 10 10 0 0 0-19 2 6 6 0 0 0 1 12Z" strokeWidth="2" fill="#0c2537"/>
    <path d="M48 4v10m-5-5h10M17 37v6m-3-3h6" stroke="#c6a9ff" strokeWidth="2" strokeLinecap="round"/>
  </svg>
}
function Usage({workspace:w,own}:{workspace:Workspace,own:number}) {
  return <div className="nh-meters">
    <Meter label="Konto gesamt" value={w.accountJournalBytes} max={w.accountJournalByteLimit} unit={bytes}/>
    <Meter label="Dieser Workspace" value={w.journalBytes} max={w.journalByteLimit} unit={bytes}/>
    <Meter label="Änderungen" value={w.changeCount} max={w.changeLimit}/>
    <Meter label="Eigene Workspaces" value={own} max={w.workspaceLimit}/>
    <small>Inklusive früherer Versionen. Das Änderungslimit gilt pro Workspace.</small>
  </div>
}
type Props = {daily:boolean, preferred?:string, drafts:Drafts,session:BetaSession,linked:Linked,snapshot:Snapshot,close:()=>void,refresh:()=>void}
const tabs = [['summary','Übersicht','cloud'],['agent','Agent','spark'],['files','Dateien','folder'],['spaces','Workspaces','desktop']] as const
type Section = typeof tabs[number][0]

export default function CloudHub({session,linked,snapshot,close,refresh,drafts,focusChat,daily,preferred,remember}:Props & { focusChat?:boolean, remember:(chat:boolean,agent?:string)=>void }) {
  const { workspaces,active,agents }=snapshot
  const [tab,setTab]=useState<Section>(focusChat || drafts.size || (!agents.length && session.client==='mobile') ? 'agent' : 'summary')
  const [selected,setSelected]=useState(preferred ?? (agents.length===1 ? agents[0].id : ''))
  const agent=selectAgent(agents,selected)
  useEffect(()=>{
    if (agent && !selected) setSelected(agent.id)
  },[agent,selected])
  // Preserve the destination across an app switch. HubHost verifies access
  // again before remounting this view.
  useEffect(()=>{ remember(tab==='agent',selected || undefined) },[tab,selected,remember])
  const [query,setQuery]=useState('')
  const [notice,setNotice]=useState('')
  const [moving,setMoving]=useState(false)
  const [v,setVersion]=useState(0)
  const top = useRef<HTMLDivElement>(null)
  useEffect(()=>{ if (top.current) top.current.scrollTop=0; setNotice('') },[tab])
  const openSettings = (detail:'chat'|'devices'|'sync')=>{
    close()
    requestAnimationFrame(()=>{if(!linked.signal.aborted) window.dispatchEvent(new CustomEvent('nexus-cloud-settings',{detail}))})
  }
  const jump = async (target:Workspace)=>{
    if (linked.signal.aborted || moving || target.id===active.id) return
    if (!window.confirm('„'+active.name+'“ sichern und zur Auswahl von „'+target.name+'“ wechseln? Bestätige das Öffnen anschließend in Nexus.')) return
    setMoving(true)
    try {
      const scope = await localScope(session.client, linked.auth.account, target.id)
      if (linked.signal.aborted) return
      sessionStorage.setItem('nx-pick-cloud',scope)
      await session.exit('switch')
    } catch { setNotice('Wechsel nicht möglich. Prüfe deinen lokalen Speicher.'); setMoving(false) }
  }
  const openFile = async (file:HubFile)=>{
    const target=file.kind==='note'?'notes':file.kind
    const route=localRoute(target)
    if (linked.signal.aborted || !route || !linked.runtime.hubFiles?.().some(f=>f.id===file.id && f.kind===file.kind)) {
      setNotice('Der Eintrag ist in diesem Workspace nicht verfügbar.')
      return
    }
    try {
      if (file.kind==='code') linked.runtime.openCode?.(file.id)
      else if (!requestEntityNavigation(session.client,{kind:file.kind,id:file.id})) throw Error('busy')
      await route()
      close()
    } catch { setNotice('Der Workspace ist gerade beschäftigt. Versuche es gleich noch einmal.') }
  }
  const personal = workspaces.filter(w=>w.kind==='personal')
  const teams = workspaces.filter(w=>w.kind==='team' && w.teamName)
  const search = (w:Workspace)=>(w.name+' '+(w.teamName??'')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const rows = (items:Workspace[])=>items.map(w=><div key={w.id} className="nh-space">
    <span className={'nh-icon '+(w.kind==='team'?'violet':'')}><Glyph name="folder"/></span>
    <div><strong>{w.name}</strong><small>{w.teamName && w.teamName+' · '}{typeof w.journalBytes==='number'?bytes(w.journalBytes)+' · ':''}…{w.id.slice(-6)}</small></div>
    {w.id===active.id?<span className="nh-pill">Aktiv</span>:
      <button disabled={moving} onClick={()=>void jump(w)}>Öffnen <Glyph name="arrow" size={15}/></button>}
  </div>)
  const files=React.useMemo(()=>tab==='files' ? linked.runtime.hubFiles?.() ?? [] : [],[linked,tab,v,snapshot])
  const access=agent?.workspaceWide ? workspaceAccess(agent.scopes) : undefined
  const status=agents.length ? 'ChatGPT verbunden' : snapshot.unavailable ? 'Verbindung prüfen' : snapshot.pending ? 'Bestätigung ausstehend' : 'ChatGPT verbinden'
  const tier=active.planTier==='admin'?'Admin':active.planTier==='lifetime_pro'?'Lifetime Pro':active.planTier==='lifetime'?'Lifetime':'Pro'
  return <div className="nh-shell" data-page={tab}>
    <header className="nh-head">
      <Emblem/>
      <div className="nh-title"><h2>Cloud &amp; Agent</h2><small>{active.name} · {linked.auth.username}</small></div>
      <span className="nh-pill" data-ready={!!agents.length}><i/>{status}</span>
      <button className="nh-square" aria-label="Geräte verwalten" title="Geräte verwalten" onClick={()=>openSettings('devices')}><Glyph name="phone"/></button>
      <button className="nh-square" aria-label="Zurück zum Workspace" onClick={close}><Glyph name="close"/></button>
    </header>
    <nav aria-label="Cloud-Bereiche">
      {tabs.map(([id,label,icon])=><button key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}><Glyph name={icon} size={17}/>{label}</button>)}
      <button className="nh-end" onClick={()=>openSettings('chat')}>Freigaben <Glyph name="arrow" size={15}/></button>
    </nav>
    <div className="nh-content" ref={top} data-chat={tab==='agent' && !!agent}>
      {notice && <p role="status">{notice}</p>}
      <div className="nh-grid">
        {tab==='summary' && <div className="nh-stack">
          <button className="nh-mobile-status" onClick={()=>setTab('agent')}>
            <span className="nh-icon violet"><Glyph name="spark"/></span>
            <span>{status}<small>{access && <span>Workspace · {access.summary}<br/></span>}{agent?.reviews?.length ? agent.reviews.length+(agent.reviews.length===1?' Vorschlag':' Vorschläge')+' prüfen' : agents.length ? 'Aktivität und Nachrichten' : 'Zur Einrichtung'}</small></span>
            <Glyph name="arrow"/>
          </button>
          <section className="nh-card nh-usage">
            <div className="nh-row"><h3><span className="nh-icon"><Glyph name="cloud"/></span>Deine Cloud</h3><span className="nh-plan">Nexus {tier}</span></div>
            <strong className="nh-metric">{typeof active.journalBytes==='number'?bytes(active.journalBytes):'–'}</strong>
            <small>{active.name} · Belegter Speicher</small>
            <Usage workspace={active} own={personal.length}/>
            <div className="nh-tools">
              <button onClick={()=>openSettings('sync')}><Glyph name="sync"/>Abgleich</button>
              <button onClick={()=>openSettings('chat')}><Glyph name="spark"/>Freigaben</button>
            </div>
          </section>
          <section className="nh-card">
            <div className="nh-row"><h3><Glyph name="folder"/>Workspaces</h3><button className="nh-plain" onClick={()=>setTab('spaces')}>Alle {workspaces.length} <Glyph name="arrow" size={16}/></button></div>
            {rows([active,...workspaces.filter(w=>w.id!==active.id)].slice(0,3))}
          </section>
        </div>}
        <div key={agent?.id??'choose'} className="nh-agent" data-chat={!!agent} hidden={tab!=='summary'&&tab!=='agent'}>
          {agents.length===0 && <section className="nh-card nh-setup">
            <div className="nh-orbit-mark"><Emblem/></div>
            <small>{active.name}</small>
            <h3>{status}</h3>
            <p>{snapshot.unavailable ? 'Nexus kann die Freigabe gerade nicht prüfen. Dein Workspace bleibt verfügbar.' :
              snapshot.pending ? 'Schließe die Freigabe in ChatGPT ab. Nach der Bestätigung erscheint hier dein Chat.' :
              'Wähle die Inhalte, die ChatGPT sehen darf. Beim Verbinden bestätigst du die verfügbaren Aktionen.'}</p>
            <div className="nh-start-steps">
              <div><Glyph name="check"/>Workspace verknüpft</div>
              <div><Glyph name="spark"/>{snapshot.pending?'Verbindung mit Code bestätigen':'Umfang der Freigabe wählen'}</div>
              <div><Glyph name="plan"/>Anweisungen und Antworten im Chat</div>
            </div>
            <button onClick={()=>openSettings('chat')}><Glyph name="spark"/>{snapshot.pending?'Freigabe verwalten':'ChatGPT einrichten'} <Glyph name="arrow"/></button>
            <button className="nh-plain" onClick={refresh}><Glyph name="sync"/>Verbindung prüfen</button>
          </section>}
          {(agents.length>1 || (agents.length===1 && !agent)) && <label className="nh-choose">Verbindung auswählen
            <select value={agent?.id??''} onChange={e=>setSelected(e.target.value)}>
              <option value="" disabled>ChatGPT-Verbindung …</option>
              {agents.map(a=><option key={a.id} value={a.id}>ChatGPT · …{a.id.slice(-6)} · {a.workspaceWide?'Workspace · '+workspaceAccess(a.scopes).summary:a.scopes.length===1?'1 Recht':a.scopes.length+' Rechte'}</option>)}
            </select>
          </label>}
          {agent && <HubChat daily={daily} drafts={drafts} linked={linked} session={session} agent={agent} check={refresh}
            focused={tab==='agent'} review={()=>openSettings('chat')} expand={()=>setTab('agent')}/>}
        </div>
        {tab==='files' && <section className="nh-card nh-files">
          <div className="nh-row"><strong>{active.name}</strong><button className="nh-plain" onClick={()=>{setVersion(n=>n+1);refresh()}}><Glyph name="sync"/>Aktualisieren</button></div>
          <HubFiles files={files} onOpen={file=>void openFile(file)} cloud/>
        </section>}
        {tab==='spaces' && <section className="nh-card nh-spaces">
          <div className="nh-row"><h3><Glyph name="folder"/>Workspaces</h3><button className="nh-square" aria-label="Workspaces aktualisieren" onClick={refresh}><Glyph name="sync"/></button></div>
          <input type="search" value={query} placeholder={teams.length?'Nach Workspace oder Team suchen':'Nach Workspace suchen'} aria-label="Workspaces suchen" onChange={e=>setQuery(e.target.value)}/>
          {!!teams.length && <><h4>Team-Workspaces</h4>{rows(teams.filter(search))}</>}
          {!!personal.length && <h4>Meine Workspaces</h4>}
          {rows(personal.filter(search))}
          {!workspaces.some(search) && <p>Kein passender Workspace gefunden.</p>}
        </section>}
      </div>
    </div>
  </div>
}
