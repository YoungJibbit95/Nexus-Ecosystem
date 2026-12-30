import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Glyph } from './CloudGuide'
import { useCloudHubAvailable } from './hubAccess'
import { choiceKey, openAgentChat, useCloudControl } from './cloudControl'
import { SetupMotion } from './SetupMotion'
import './cloudControl.css'
import './AccountChoices.css'

export function CloudAccount({compact=false}:{compact?:boolean}) {
  const control=useCloudControl()
  const eligible=useCloudHubAvailable()
  const [confirm,ask]=useState(false)
  const on=!!control?.connected
  const resume=control?.linkedProject && !on
  useEffect(()=>ask(false),[control])
  const stop=()=>{ask(false);control?.stop?.()}
  const inspect=()=>{ask(false);control?.open(true)}
  return <section className="nx-cloud-control" aria-label="Konto und Cloud">
    <div className="nc-line">
      <span className="nc-mark"><Glyph name="cloud" size={23}/></span>
      <div><h3>Nexus Cloud</h3><small>{control ? [control.username,control.name].filter(Boolean).join(' · ') : 'Auf diesem Gerät'}</small></div>
      <button role="switch" aria-label="Cloud für diesen Workspace" aria-checked={on}
        disabled={!control || (on&&!control.stop)}
        onClick={()=>on?ask(!confirm):control?.open(false)}><span/></button>
    </div>
    {!control ? <p>Hier arbeitest du lokal. Für den Abgleich auf mehreren Geräten brauchst du die Cloud-Ausgabe von Nexus.</p>
      : <div className="nc-status" data-state={on?'on':resume?'linked':'local'}>
        <strong>{on?'Mit der Cloud verbunden':resume?'Bereits verknüpft':'Nur auf diesem Gerät'}</strong>
        <p>{on ? 'Unter „Abgleich“ kannst du den Status prüfen und jetzt synchronisieren.' :
          resume ? 'Setze den Abgleich mit demselben Konto fort. Bestehende Freigaben gelten auch während einer Pause.' :
          'Deine Daten bleiben hier, bis du die Synchronisierung bestätigst.'}</p>
      </div>}
    {confirm && on ? <div className="nc-confirm">
      <strong>Abgleich auf diesem Gerät beenden?</strong>
      <p>Cloud-Daten und bestehende Freigaben bleiben erhalten. Zugriffe kannst du separat entziehen.</p>
      <button onClick={inspect}><Glyph name="cloud"/>Freigaben prüfen</button>
      <div className="nc-actions"><button onClick={()=>ask(false)}>Abbrechen</button><button onClick={stop}>Abgleich beenden</button></div>
    </div> : control && <>
      <div className="nc-actions">
        <button onClick={()=>control.open(false)}><Glyph name="sync"/>{on?'Abgleich':resume?'Abgleich fortsetzen':'Cloud einrichten'}</button>
        {eligible && <button className="nc-main" aria-haspopup="dialog" onClick={()=>on?openAgentChat():control.open(true)}>
          <Glyph name="spark"/>{on?'Zum Agenten':'Mit ChatGPT arbeiten'}
        </button>}
      </div>
      {!compact && on && <div className="nc-actions">
        <button onClick={inspect}><Glyph name="cloud"/>Freigaben</button>
        <button onClick={()=>window.dispatchEvent(new CustomEvent('nexus-cloud-settings',{detail:'devices'}))}><Glyph name="phone"/>Meine Geräte</button>
      </div>}
    </>}
  </section>
}

export function ProjectWelcome({id,name,open,done}:{id:string,name:string,open:(chat:boolean)=>void,done:()=>void}) {
  const eligible=useCloudHubAvailable()
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const choose=(choice:'local'|'sync'|'agent')=>{
    try { localStorage.setItem(choiceKey(id),choice==='local'?'local':'asked') } catch { /* No implicit sync */ }
    done()
    if(choice!=='local') open(choice==='agent')
  }
  return <dialog ref={dialog} className="nx-cloud-control nc-welcome" aria-labelledby="nc-welcome-title"
    onCancel={e=>{e.preventDefault();choose('local')}}>
    <SetupMotion phase="choose" agent={eligible}/>
    <div>
      <h2 id="nc-welcome-title">Wie möchtest du arbeiten?</h2>
      <p>„{name}“ ist lokal gespeichert. Du kannst deine Wahl unter „Konto &amp; Cloud“ ändern.</p>
    </div>
    <div className="nc-options nc-intent">
      <button onClick={()=>choose('local')}><span className="nc-icon"><Glyph name="folder"/></span><span><strong>Nur auf diesem Gerät</strong><small>Lokalen Workspace öffnen. Nichts hochladen.</small></span><Glyph name="arrow"/></button>
      <button onClick={()=>choose('sync')}><span className="nc-icon"><Glyph name="cloud"/></span><span><strong>Auf meinen Geräten</strong><small>Automatisch über die Cloud abgleichen.</small></span><Glyph name="arrow"/></button>
      {eligible && <button className="nc-main" onClick={()=>choose('agent')}><span className="nc-icon"><Glyph name="spark"/></span><span><strong>Mit ChatGPT arbeiten</strong><small>Synchronisieren und dann den Zugriff auswählen.</small></span><Glyph name="arrow"/></button>}
    </div>
    <small>Vor dem ersten Upload bestätigst du das Konto.{eligible && ' ChatGPT braucht eine eigene Freigabe.'}</small>
  </dialog>
}

function CloudProfile({done}:{done:()=>void}) {
  const panel=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const node=panel.current!
    node.showModal()
    return ()=>node.close()
  },[])
  return <dialog ref={panel} className="nx-cloud-control nc-welcome" aria-labelledby="nc-profile-title"
    onCancel={e=>{e.preventDefault();done()}}>
    <div className="nc-line"><span className="nc-mark"><Glyph name="cloud" size={23}/></span>
      <h2 id="nc-profile-title">Cloud &amp; Agent</h2></div>
    <strong>Die Cloud-Verbindung fehlt in dieser Ausgabe.</strong>
    <p>Öffne die Cloud-Ausgabe von Nexus auf deinem Gerät und melde dich mit deinem bestätigten Konto an.</p>
    <p>Wähle dort den Workspace und aktiviere unter „Konto &amp; Cloud“ die Synchronisierung. Nach der ChatGPT-Freigabe findest du hier Nachrichten und Aktivitäten.</p>
    <button className="nc-main" onClick={done}>Zurück zum Workspace</button>
  </dialog>
}

export const showCloudProfile=()=>mountPanel(done=><CloudProfile done={done}/>)

export function offerProject(id:string,name:string,open:(chat:boolean)=>void) {
  return mountPanel(done=><ProjectWelcome id={id} name={name} open={open} done={done}/>)
}

function mountPanel(render:(done:()=>void)=>React.ReactNode) {
  const node=document.createElement('div')
  document.body.append(node)
  const root=createRoot(node)
  let active=true
  const done=()=>{
    if (!active) return
    active=false
    queueMicrotask(()=>{root.unmount();node.remove()})
  }
  root.render(render(done))
  return done
}
