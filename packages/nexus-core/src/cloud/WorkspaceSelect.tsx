import React, { useEffect, useState } from 'react'
import { Glyph } from './CloudGuide'
import type { Workspace } from './betaAccount'
type Props = {
  items:Workspace[], busy:boolean, loaded:boolean, agent:boolean, prepare:(agent:boolean)=>void, selected:string, select:(value:string)=>void,
  open:(item:Workspace)=>void, reload:()=>void, create:(name:string)=>void
}
export function WorkspaceSelect({items,busy,loaded,agent,prepare,selected,select,open,reload,create}:Props) {
  const [query,filter]=useState('')
  const [name,rename]=useState('')
  const [adding,add]=useState(false)
  useEffect(()=>{
    // Creation can succeed even when device pairing fails. Keep the new
    // workspace selected so the next attempt doesn't create another one.
    add(false)
    rename('')
    filter('')
  },[items.length])
  const setup=<label className="nxb-consent"><input type="checkbox" checked={agent} disabled={busy}
    onChange={event=>prepare(event.target.checked)}/>ChatGPT nach dem Koppeln einrichten</label>
  const q=query.trim().toLocaleLowerCase()
  const matches=items.filter(w=>[w.name,w.teamName,w.id].some(s=>s?.toLocaleLowerCase().includes(q)))
  const destination=matches.find(item=>item.id===selected)
  const duplicate=items.some(w=>w.name.trim().toLocaleLowerCase()===name.trim().toLocaleLowerCase())
  const showCreate=loaded && (!items.length || adding)
  if (!loaded) return busy ? null : <button onClick={reload}>Workspaces erneut laden</button>
  return <section className="nxb-picker">
    <div className="nxb-row">
      <h3>{items.length ? 'Deine Workspaces' : 'Dein erster Cloud-Workspace'}</h3>
      <button disabled={busy} aria-label="Liste aktualisieren" onClick={reload}><Glyph name="sync"/></button>
    </div>
    {!showCreate && <>
      <small>Wähle auf allen Geräten denselben Workspace. Bei gleichen Namen helfen die letzten Zeichen der ID.</small>
      {items.length>4 && <input type="search" value={query} placeholder="Workspace, Team oder ID" aria-label="Cloud-Workspaces durchsuchen"
        onChange={event=>filter(event.target.value)} />}
      <div className="nxb-choices" role="group" aria-label="Cloud-Workspace">
        {matches.map(w => <button key={w.id} disabled={busy} aria-pressed={selected===w.id} onClick={()=>select(w.id)}>
          <span className="nxb-tile"><Glyph name="folder"/></span>
          <span className="nxb-flex">{w.name}<small>{w.teamName || 'Persönlich'} · …{w.id.slice(-6)}</small></span>
          {selected===w.id && <Glyph name="check"/>}
        </button>)}
      </div>
      {!matches.length && <p>Kein passender Workspace. <button onClick={()=>filter('')}>Alle anzeigen</button></p>}
      {setup}
      <button className="nxb-primary nxb-next" disabled={busy || !destination}
        onClick={()=>destination && open(destination)}><Glyph name="sync"/>Gerät koppeln und synchronisieren</button>
      {destination && <small className="nxb-destination">Mit „{destination.name}“ · …{destination.id.slice(-6)}</small>}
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
      {duplicate && <p className="nxb-warning">Der Name ist schon vergeben. Ein neuer Workspace mit diesem Namen bleibt unabhängig.</p>}
      {setup}
      <button type="submit" className="nxb-primary nxb-next" disabled={busy || !name.trim()}>Erstellen und Gerät koppeln <Glyph name="arrow"/></button>
      {!!items.length && <button className="nxb-next" type="button" onClick={()=>add(false)} disabled={busy}>Zurück zur Auswahl</button>}
    </form>}
  </section>
}
