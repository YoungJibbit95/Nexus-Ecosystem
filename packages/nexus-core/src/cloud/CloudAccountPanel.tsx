import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Glyph } from './CloudGuide'
import { useCloudHubAvailable } from './hubAccess'
import { choiceKey, openAgentChat, useCloudControl } from './cloudControl'
import './cloudControl.css'

export function CloudAccount({compact=false}:{compact?:boolean}) {
  const control=useCloudControl()
  const eligible=useCloudHubAvailable()
  const [confirm,ask]=useState(false)
  const on=!!control?.connected
  const resume=control?.linkedProject && !on
  const stop=()=>{ask(false);control?.stop?.()}
  return <section className="nx-cloud-control" aria-label="Konto und Cloud">
    <div className="nc-line">
      <span className="nc-mark"><Glyph name="cloud" size={23}/></span>
      <div><h3>Nexus Cloud</h3><small>{control ? [control.username,control.name].filter(Boolean).join(' · ') : 'Auf diesem Gerät'}</small></div>
      <button role="switch" aria-label="Cloud für diesen Workspace" aria-checked={on}
        disabled={!control || (on&&!control.stop)}
        onClick={()=>on?ask(!confirm):control?.open(false)}><span/></button>
    </div>
    {!control ? <p>Diese Ausgabe enthält keine native Cloud-Verbindung. Öffne den Workspace in der Cloud-Ausgabe von Nexus.</p>
      : <p>{on ? 'Der Abgleich ist aktiv. ChatGPT-Freigaben verwaltest du separat.' :
        resume ? 'Dieser Workspace ist verknüpft. Prüfe das Konto, um den Abgleich auf diesem Gerät fortzusetzen.' :
        'Dieser Workspace bleibt lokal. Beim Einschalten prüfst du zuerst das Konto und bestätigst die Verknüpfung.'}</p>}
    {confirm && on && <div className="nc-confirm">
      <strong>Cloud auf diesem Gerät ausschalten?</strong>
      <p>Der Abgleich endet. Daten in der Cloud und bestehende Freigaben bleiben erhalten. Zum Entziehen öffne zuerst die Freigaben.</p>
      <button onClick={stop}>Abgleich beenden</button><button onClick={()=>ask(false)}>Abbrechen</button>
    </div>}
    {control && <div className="nc-actions">
      <button onClick={()=>control.open(false)}><Glyph name="sync"/>{on?'Abgleich':resume?'Cloud fortsetzen':'Cloud einrichten'}</button>
      {eligible && <button className="nc-main" aria-haspopup="dialog" onClick={()=>on?openAgentChat():control.open(true)}>
        <Glyph name="spark"/>{on?'Zum Agenten':'Mit ChatGPT nutzen'}
      </button>}
    </div>}
    {!compact && on && <div className="nc-actions">
      <button onClick={()=>control?.open(true)}><Glyph name="spark"/>Freigaben</button>
      <button onClick={()=>window.dispatchEvent(new CustomEvent('nexus-cloud-settings',{detail:'devices'}))}><Glyph name="phone"/>Meine Geräte</button>
    </div>}
  </section>
}

export function ProjectWelcome({id,name,open,done}:{id:string,name:string,open:(chat:boolean)=>void,done:()=>void}) {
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
    <div className="nc-path" aria-hidden="true"><Glyph name="desktop" size={22}/><i/><span className="nc-mark"><Glyph name="cloud" size={30}/></span><i/><Glyph name="spark" size={22}/></div>
    <h2 id="nc-welcome-title">Wo möchtest du arbeiten?</h2>
    <p>„{name}“ ist lokal gespeichert. Du kannst diese Entscheidung später unter Konto &amp; Cloud ändern.</p>
    <div className="nc-options">
      <button onClick={()=>choose('local')}><Glyph name="desktop"/><span><strong>Nur auf diesem Gerät</strong><small>Lokalen Workspace öffnen. Nichts hochladen.</small></span><Glyph name="arrow"/></button>
      <button onClick={()=>choose('sync')}><Glyph name="cloud"/><span><strong>Automatisch synchronisieren</strong><small>Auf weiteren Geräten nutzen. ChatGPT bleibt getrennt.</small></span><Glyph name="arrow"/></button>
      <button className="nc-main" onClick={()=>choose('agent')}><Glyph name="spark"/><span><strong>Cloud mit ChatGPT einrichten</strong><small>Projekt synchronisieren und eine Freigabe vorbereiten.</small></span><Glyph name="arrow"/></button>
    </div>
    <small>Vor dem ersten Upload bestätigst du das Konto. Für ChatGPT prüfst du die Berechtigungen separat.</small>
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
