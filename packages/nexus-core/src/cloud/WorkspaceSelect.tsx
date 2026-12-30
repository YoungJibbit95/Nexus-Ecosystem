import React, { useEffect, useMemo, useState } from 'react'
import { Glyph } from './CloudGuide'
import type { Workspace } from './betaAccount'
import { useCloudHubAvailable } from './hubAccess'
import { WorkspaceId } from './WorkspaceId'
import { workspaceFilter } from './transferUi'
import './AccountChoices.css'

function group(w: Workspace) {
  return w.kind==='team' ? 'Team' : w.kind==='personal' ? 'Privat' : 'Cloud'
}

function owner(w:Workspace) {
  return w.kind==='team' && w.teamName ? 'Team · '+w.teamName : group(w)
}

const fold=(text:string)=>text.trim().normalize('NFC').toLocaleLowerCase('de')

// Use the same ID suffix on all devices. Extend collisions before filtering.
function descriptions(items:Workspace[]) {
  const groups=new Map<string,Workspace[]>()
  const labels=new Map<string,string>()
  for(const item of items) {
    const key=JSON.stringify([fold(item.name),fold(owner(item))])
    const group=groups.get(key)
    if(group) group.push(item)
    else groups.set(key,[item])
  }
  for(const rows of groups.values()) {
    let length=8
    while(length<36 && new Set(rows.map(w=>w.id.slice(-length))).size<rows.length) length++
    for(const w of rows) labels.set(w.id,owner(w)+' · …'+w.id.slice(-length))
  }
  return labels
}

type Props = {
  items:Workspace[], busy:boolean, loaded:boolean, agent:boolean, prepare:(agent:boolean)=>void, selected:string, lastChoice?:string, select:(value:string)=>void,
  open:(item:Workspace)=>void, reload:()=>void, create:(name:string)=>void
}
export function WorkspaceSelect({items,busy,loaded,agent,prepare,selected,lastChoice,select,open,reload,create}:Props) {
  const eligible=useCloudHubAvailable()
  const [scope,setScope]=useState('Alle')
  const [query,filter]=useState('')
  const [name,rename]=useState('')
  const [adding,add]=useState(false)
  useEffect(()=>{
    // Creation can succeed even when device pairing fails. Keep the new
    // workspace selected so the next attempt doesn't create another one.
    setScope('Alle')
    add(false)
    rename('')
    filter('')
  },[items.length])
  const labels=useMemo(()=>descriptions(items),[items])
  const matchesQuery=workspaceFilter(query)
  const teams=items.filter(w=>group(w)==='Team').length
  const personal=items.filter(w=>group(w)==='Privat').length
  const groups=[['Alle',items.length],['Privat',personal],['Team',teams]] as const
  const active=teams>0 && teams<items.length && groups.some(([label,count])=>count && label===scope) ? scope : 'Alle'
  const matches=items.filter(w=>(active==='Alle'||group(w)===active) && matchesQuery(w))
  const destination=matches.find(item=>item.id===selected)
  const duplicate=items.some(w=>fold(w.name)===fold(name))
  const showCreate=loaded && (!items.length || adding)
  const offerAgent=eligible || (!showCreate && destination?.agentEligible===true)
  const setup=offerAgent && <label className="nxb-consent"><input type="checkbox" checked={agent} disabled={busy}
    onChange={event=>prepare(event.target.checked)}/>Anschließend ChatGPT einrichten</label>
  const showAll=()=>{setScope('Alle');filter('')}
  if (!loaded) return busy ? null : <button onClick={reload}>Workspaces erneut laden</button>
  return <section className="nxb-picker">
    <div className="nxb-row">
      <h3>{showCreate ? items.length?'Neuer Workspace':'Dein erster Cloud-Workspace' : 'Deine Workspaces'}</h3>
      <button disabled={busy} aria-label="Liste aktualisieren" onClick={reload}><Glyph name="sync"/></button>
    </div>
    {!showCreate && <>
      <small>Die Workspace-ID findest du auf dem anderen Gerät unter „Sync &amp; Import“.</small>
      {teams>0 && teams<items.length && <div className="nxb-segments nc-groups" role="group" aria-label="Workspaces filtern">
        {groups.map(([label,count])=>count>0 && <button key={label} disabled={busy} aria-pressed={active===label}
          onClick={()=>setScope(label)}>{label} <span>{count}</span></button>)}
      </div>}
      {(items.length>1 || query) && <input type="search" value={query} placeholder="Name, Team oder Workspace-ID" aria-label="Cloud-Workspaces durchsuchen"
        autoCapitalize="none" autoCorrect="off" enterKeyHint="search" disabled={busy} onChange={event=>filter(event.target.value)} />}
      <div className="nxb-choices" role="group" aria-label="Cloud-Workspace">
        {matches.map(w => <button key={w.id} disabled={busy} aria-pressed={selected===w.id} onClick={()=>select(w.id)}>
          <span className={w.kind==='team'?'nxb-tile nxb-edit':'nxb-tile'}><Glyph name={w.kind==='team'?'cloud':'folder'}/></span>
          <span className="nxb-flex"><bdi>{w.name}</bdi><small><bdi>{labels.get(w.id)}</bdi>{w.id===lastChoice && ' · Zuletzt geöffnet'}</small>
            <small>{w.changeCount===0?'Noch keine Änderungen in der Cloud':w.changeCount===undefined?'Abgleich beim Öffnen prüfen':
              new Intl.NumberFormat('de-DE').format(w.changeCount)+(w.changeCount===1?' Änderung':' Änderungen')+' in der Cloud'}</small></span>
          {selected===w.id && <Glyph name="check"/>}
        </button>)}
      </div>
      {!matches.length && <p role="status">Kein passender Workspace. <button disabled={busy} onClick={showAll}>Alle anzeigen</button></p>}
      {setup}
      <button className="nxb-primary nxb-next" disabled={busy || !destination}
        onClick={()=>destination && open(destination)}><Glyph name="sync"/>Öffnen und synchronisieren</button>
      <div className="nxb-destination" aria-live="polite">
        {destination ? <WorkspaceId id={destination.id}>
          „<bdi>{destination.name}</bdi>“ · <bdi>{labels.get(destination.id)}</bdi>
        </WorkspaceId> : <small>Wähle einen Workspace aus der Liste.</small>}
      </div>
      <button className="nxb-next" disabled={busy} onClick={()=>add(true)}><Glyph name="add"/>Neuer Cloud-Workspace</button>
    </>}
    {showCreate && <form onSubmit={event=>{
      event.preventDefault()
      if (busy || !name.trim()) return
      create(name.trim())
    }}>
      <p>Der neue Workspace startet leer. Bestehende Projekte kannst du nach dem lokalen Öffnen unter „Konto &amp; Cloud“ verbinden.</p>
      <label className="nxb-name">Name des Workspace
        <input value={name} onChange={e=>rename(e.target.value)} maxLength={72} aria-label="Workspace-Name" placeholder="z. B. Studio Nord" disabled={busy}/>
      </label>
      {duplicate && <div className="nc-duplicate">
        <p className="nxb-warning" role="status">Es gibt schon einen Workspace mit diesem Namen. Ein neuer startet leer und bleibt getrennt.</p>
        <button type="button" disabled={busy} onClick={()=>{setScope('Alle');filter(name.trim());add(false)}}>Vorhandene anzeigen</button>
      </div>}
      {setup}
      <button type="submit" className="nxb-primary nxb-next" disabled={busy || !name.trim()}>{duplicate?'Trotzdem neu erstellen':'Erstellen und synchronisieren'} <Glyph name="arrow"/></button>
      {!!items.length && <button className="nxb-next" type="button" onClick={()=>add(false)} disabled={busy}>Zurück zur Auswahl</button>}
    </form>}
  </section>
}
