import React, {useEffect,useSyncExternalStore} from 'react'
import {getSyncStatus,onSyncStatus} from './syncStatus'
import type { Workspace } from './betaAccount'
import { TransferOverview, transferState } from './CloudActivity'
import {useRetrySeconds} from './TransferReview'
import {SetupMotion} from './SetupMotion'
import {Glyph} from './CloudGuide'
import './SetupProgress.css'

export function FirstSync({agent,name,finish,review,close,pause,notice,workspace}:{
  workspace?:Workspace,
  agent:boolean,notice?:string,name:string,finish:()=>void,review:()=>void,close:()=>void,pause?:()=>void
}){
  const sync=useSyncExternalStore(onSyncStatus,getSyncStatus)
  const seconds=useRetrySeconds(sync)
  const {state}=sync
  const {title,description,done:ready,empty}=transferState(sync,workspace)
  const moving=['working','pending'].includes(state)
  const paused=['paused','conflict','waiting'].includes(state)
  useEffect(()=>{
    // Leave a confirmed empty workspace visible so the user can compare IDs first.
    if(ready&&agent&&!empty)finish()
  },[ready,agent,empty,finish])
  const phase=ready?'synced':moving?'sync':paused?'pause':state==='idle'?'preview':'offline'
  return <section className="nxb-first" aria-label="Erster Abgleich">
    <SetupMotion phase={phase} agent={agent} synced={ready}/>
    <div role="status">
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
    {workspace ? <TransferOverview workspace={workspace} sync={sync} first/> : <>
      <small>{name}</small>
      {moving&&<div className="nxb-indefinite" role="progressbar" aria-label="Abgleich läuft"><span/></div>}
    </>}
    {notice&&<p className="nxb-choice-note">{notice}</p>}
    {agent&&!ready&&<small>Die Auswahl für ChatGPT folgt nach dem Abgleich. Dieser Schritt erteilt keine Freigabe.</small>}
    <div className="nxb-row nxb-sync-buttons">
      {ready&&empty&&agent&&<button onClick={finish}>Weiter zu ChatGPT<Glyph name="arrow"/></button>}
      {paused&&<button onClick={review}>Zum Abgleich</button>}
      {state==='retrying'&&<button disabled={!!seconds} onClick={()=>window.dispatchEvent(new Event('nexus-cloud-sync'))}><Glyph name="sync"/>Jetzt prüfen</button>}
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
