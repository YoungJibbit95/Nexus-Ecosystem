import React, {useEffect,useSyncExternalStore} from 'react'
import {getSyncStatus,onSyncStatus} from './syncStatus'
import {SetupMotion} from './SetupMotion'
import {Glyph} from './CloudGuide'
import './SetupProgress.css'

export function FirstSync({agent,name,finish,review,close,pause,notice}:{
  agent:boolean,notice?:string,name:string,finish:()=>void,review:()=>void,close:()=>void,pause?:()=>void
}){
  const sync=useSyncExternalStore(onSyncStatus,getSyncStatus)
  const {state,pending,conflicts}=sync
  const ready=state==='ready'
  const moving=['working','pending'].includes(state)
  const paused=['paused','conflict','waiting'].includes(state)
  useEffect(()=>{
    if(ready&&agent)finish()
  },[ready,agent,finish])
  const phase=ready?'synced':moving?'sync':paused?'pause':state==='idle'?'preview':'offline'
  const heading=ready?'Auf dem neuesten Stand':state==='conflict'?'Beide Fassungen prüfen':
    state==='offline'?'Du bist offline':state==='retrying'?'Verbindung unterbrochen':
    state==='paused'?'Abgleich pausiert':state==='waiting'?'Einträge werden zugeordnet':'Erster Abgleich'
  return <section className="nxb-first" aria-label="Erster Abgleich">
    <SetupMotion phase={phase} agent={agent} synced={ready}/>
    <div role="status">
      <h3>{heading}</h3>
      <p>{ready?'Öffne „'+name+'“ mit demselben Konto auf deinen weiteren Geräten.':
          state==='conflict'?conflicts+' offene Konflikte. Wähle im Abgleich für jeden Eintrag die passende Fassung.':
          state==='waiting'?'Nexus wartet auf zugehörige Einträge. Du kannst im Workspace weiterarbeiten.':
          state==='paused'?'Prüfe den lokalen Stand und den Speicher, bevor du fortfährst.':
          state==='offline'||state==='retrying'?'Deine lokalen Inhalte bleiben auf diesem Gerät. Nexus versucht es automatisch wieder.':
          pending?'Noch '+pending+' lokale Änderungen ausstehend. Weitere Einträge können hinzukommen.':
          'Nexus gleicht „'+name+'“ mit der Cloud ab. Du kannst das Fenster schließen und weiterarbeiten.'}</p>
    </div>
    {moving&&<div className="nxb-indefinite" role="progressbar" aria-label="Abgleich läuft"><span/></div>}
    {notice&&<p className="nxb-choice-note">{notice}</p>}
    {agent&&!ready&&<small>Die Auswahl für ChatGPT folgt nach dem Abgleich. Dieser Schritt erteilt keine Freigabe.</small>}
    <div className="nxb-row nxb-sync-buttons">
      {paused&&<button onClick={review}>Zum Abgleich</button>}
      {state==='retrying'&&<button onClick={()=>window.dispatchEvent(new Event('nexus-cloud-sync'))}><Glyph name="sync"/>Jetzt prüfen</button>}
      <button className="nxb-primary" onClick={close}>{ready?'Workspace öffnen':'Weiterarbeiten'}<Glyph name="arrow"/></button>
    </div>
    {pause&&!ready&&moving&&<button onClick={pause}>Abgleich pausieren</button>}
  </section>
}

export function GrantMotion({agent,linked,pending}:{agent:boolean,linked:boolean,pending:boolean}){
  const {lastSync,state}=useSyncExternalStore(onSyncStatus,getSyncStatus)
  return <SetupMotion phase={linked?'ready':pending?'verify':'rights'} agent={agent}
    synced={!!lastSync&&state!=='offline'&&state!=='paused'} linked={linked}/>
}
