import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { bridge } from './personalBridge'
import { planErrors, type PlanProfile } from './PersonalChat'
import { localRoute } from './localNavigation'
import { requestEntityNavigation } from '../planning/entityNavigation'
import { workspaceOperation } from '../storage/workspaceOperation'
import { AgentVisual } from '../devtools/AgentVisual'
import { openAgentStudio } from '../devtools/studioBridge'
import type { Access } from './deskAccess'
import { fullGrant, managerPermit, type ManagerPermit } from './managerPermission'
import { managerItems, type ManagerItem } from './managerStore'
import { ManagerReview, type Jump, type RunSelection } from './ManagerReview'
import { areas, names, contextFor, type ContextFilter } from './managerContext'
import { managerPrompt, parsePlan, sections, type Plan } from './managerProtocol'
import { applySelection, type Receipt } from './managerBatch'
import { Glyph } from './CloudGuide'
import './manager.css'

const prompts=[
  ['Überblick','Fasse den Projektstand zusammen. Wo fehlt eine Entscheidung?'],
  ['Plan erstellen','Plane die nächsten Schritte mit Teilaufgaben und realistischen Zeitblöcken. Berücksichtige offene Abhängigkeiten.'],
  ['Engpässe','Welche Aufgaben blockieren andere? Schlage Prioritäten vor.'],
  ['Zusammenhänge','Zeige die wichtigsten Zusammenhänge als verknüpfte Projektkarte.'],
  ['UI-Prototyp','Erstelle einen interaktiven UI-Prototyp für '],
]
const initial:ContextFilter={coverage:'index',kind:'all',query:''}
const inactive='Freigabe abgelaufen oder nicht bestätigt. Bitte prüfe die Verbindung.'
type Props={access:Access,profile?:PlanProfile,personal:()=>void,settings:()=>void,leave?:()=>void}
type Turn={id:string,question:string,plan:Plan,count:number}
function Orbit(){
  return <svg className="nm-orbit" viewBox="0 0 124 90" fill="none" stroke="currentColor" aria-hidden="true">
    <g strokeDasharray="3 4"><path d="M22 18 62 45 100 19M23 70 62 45 105 68"/></g>
    {[[22,18],[100,19],[23,70],[105,68]].map(([x,y],i)=><g key={x} transform={'translate('+x+','+y+')'}>
      <rect x="-10" y="-10" width="20" height="20" rx="6" fill="var(--na-surface)"/>
      <path d={['M-5 0-1 4 5-4','M-4-4H4V4H-4Z M-4-1H4','M-5 3V-2M0 3V-5M5 3V0','M-4-4H4M-4 0H4M-4 4H1'][i]}/></g>)}
    <circle cx="62" cy="45" r="20" fill="var(--na-surface)"/>
    <path d="M62 31Q64 43 75 45Q64 47 62 59Q60 47 49 45Q60 43 62 31Z" fill="currentColor"/>
  </svg>
}

export default function ManagerPanel({access,profile,personal,settings,leave}:Props){
  const {linked,agent,session}=access
  const allowed=fullGrant(agent)
  const [permit,setPermit]=useState<ManagerPermit>()
  const current=useRef<ManagerPermit|undefined>(undefined)
  const operation=useRef('')
  const [busy,work]=useState('')
  const [items,setItems]=useState<ManagerItem[]>([])
  const [text,write]=useState('')
  const [filter,filterBy]=useState(initial)
  const [single,isolate]=useState<ManagerItem>()
  const [peek,preview]=useState(false)
  const [include,remember]=useState(false)
  const [error,warn]=useState('')
  const [turns,show]=useState<Turn[]>([])
  const [receipts,record]=useState<Receipt[]>([])
  const [finished,finish]=useState(false)
  const feed=useRef<HTMLDivElement>(null)
  const input=useRef<HTMLTextAreaElement>(null)
  const ctx=useMemo(()=>single
    ? {...contextFor([single],{...initial,coverage:filter.coverage}),total:items.length}
    : contextFor(items,filter),[items,filter,single])
  const last=turns[turns.length-1]
  const prior=useMemo(()=>last&&!last.plan.invalid?JSON.stringify({question:last.question,answer:last.plan.answer,visual:last.plan.visual}):'', [last])
  const fits=prior&&prior.length+ctx.json.length<63900
  const previous=include&&fits?prior:''
  const packet='{"entries":'+ctx.json+(previous?',"previous":'+previous:'')+'}'
  const pending=!!last?.plan.steps.length&&!finished
  const offset=single?0:filter.offset??0
  const count=ctx.refs.size
  const end=offset+count
  const setFilter=(patch:Partial<ContextFilter>)=>{
    if(!patch.coverage||patch.coverage==='none')isolate(undefined)
    remember(false);warn('');filterBy({...filter,offset:0,...patch})}

  function refreshSources(){
    const next=managerItems(linked.runtime)
    setItems(next)
    remember(false)
    // Keep an explicit selection by identity, even after a rename. A deleted
    // item or a changed page must never silently widen the next request.
    if(single){
      const updated=next.find(item=>item.kind===single.kind&&item.id===single.id)
      isolate(updated)
      if(updated)return
    }else{
      const keys=new Set(Array.from(ctx.refs.values(),({original:i})=>i.kind+':'+i.id))
      const refreshed=contextFor(next,filter)
      if(Array.from(refreshed.refs.values()).every(({original:i})=>keys.has(i.kind+':'+i.id)))return
    }
    filterBy({...filter,offset:0,coverage:'none'})
    warn('Die Quellenauswahl hat sich geändert. Bis du neu auswählst, wird nur dein Auftrag gesendet.')
  }

  function cancel(){
    const key=operation.current
    operation.current=''
    if(key)void bridge()?.('cancel',{key}).catch(()=>undefined)
  }
  function stop(message=''){
    current.current?.close();current.current=undefined
    cancel();setPermit(undefined);work('');show([]);setItems([]);record([]);write('');warn(message)
    isolate(undefined);filterBy(initial);preview(false);remember(false);finish(false)
  }
  useLayoutEffect(()=>{
    const reset=()=>stop(inactive)
    window.addEventListener('nexus-personal-plan-changed',reset)
    linked.signal.addEventListener('abort',reset)
    return ()=>{
      window.removeEventListener('nexus-personal-plan-changed',reset)
      linked.signal.removeEventListener('abort',reset)
      current.current?.close();current.current=undefined;cancel()
    }
  },[linked.signal])
  useEffect(()=>{
    if(!permit)return
    const check=()=>{if(current.current===permit&&!permit.valid())stop(inactive)}
    const timer=setTimeout(check,Math.max(0,permit.end-Date.now()+10))
    document.addEventListener('visibilitychange',check)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',check)}
  },[permit])
  useLayoutEffect(()=>{
    const area=feed.current
    if(!area)return
    const target=area.querySelector<HTMLElement>(finished?'[data-current=true] .nm-review':'[data-current=true]')
    area.scrollTop=peek?0:busy||error?area.scrollHeight:target?target.offsetTop:0
  },[peek,last,busy,error,finished,offset,single])

  async function begin(){
    if(!profile||!allowed||current.current)return
    if(workspaceOperation.isActive())return warn('Bitte warte, bis der Workspace bereit ist.')
    const token=current.current=managerPermit(access,profile.id)
    work('Freigabe prüfen')
    const ok=await token.verify()
    if(current.current!==token)return
    if(!ok||!token.valid())return stop(inactive)
    try { setItems(managerItems(linked.runtime));setPermit(token);work('');warn('') }
    catch {stop('Projekt konnte nicht eingelesen werden.')}
  }

  async function reload(){
    if(!permit||busy||operation.current)return
    const key=operation.current=crypto.randomUUID()
    work('Quellen prüfen …');warn('')
    const ok=await permit.verify()
    if(current.current!==permit||operation.current!==key)return
    if(!ok||!permit.valid())return stop(inactive)
    try{
      if(workspaceOperation.isActive())throw Error()
      refreshSources()
    }catch{warn('Einlesen nicht möglich. Die bisherige Auswahl bleibt erhalten.')}
    finally{operation.current='';work('')}
  }
  async function send(){
    const api=bridge(),question=text.trim()
    if(!profile||!api||!question||!permit||busy||pending||operation.current||packet.length>64000)return
    const key=operation.current=crypto.randomUUID()
    const live=()=>operation.current===key&&current.current===permit
    work('Zugriff prüfen');warn('')
    try{
      const ok=await permit.verify()
      if(!live())return
      if(!ok||!permit.valid())return stop(inactive)
      if(workspaceOperation.isActive()||document.hidden)return warn('Bitte warte, bis der Workspace wieder bereit ist.')
      work('ChatGPT arbeitet am Auftrag …')
      const result=await api<{answer:string}>('send',{key,id:profile.id,model:profile.model,confirm:true,
        text:managerPrompt(question,ctx,previous),confirmProject:true,projectPacket:packet})
      if(!live())return
      if(!permit.valid())return stop(inactive)
      if(!result.value?.answer)return warn(planErrors[result.error||'PLAN_INTERRUPTED']||planErrors.PLAN_NETWORK)
      const plan=parsePlan(result.value.answer,ctx)
      show(old=>[...old.slice(-4).map(t=>({...t,plan:{...t.plan,steps:[]}})),{id:key,question,plan,count}])
      write('');remember(false);record([]);finish(false);preview(false)
    } catch {if(live())warn(planErrors.PLAN_NETWORK)}
    finally {if(live()){operation.current='';work('')}}
  }

  const save:RunSelection=async(selected,allowUnknown)=>{
    if(!permit||busy||operation.current||!pending)return
    const key=operation.current=crypto.randomUUID()
    const active=()=>current.current===permit&&operation.current===key
    work('Auswahl speichern …');warn('')
    try{
      await applySelection({access,permit,steps:last.plan.steps,selected,allowUnknown,active,
        receipt:(index,result)=>record(list=>{const out=list.slice();out[index]=result;return out})})
      if(!active())return
      if(!permit.valid())return stop(inactive)
      refreshSources();finish(true)
    }catch{if(active()){finish(true);warn('Bitte prüfe den Stand im Workspace, bevor du fortfährst.')}}
    finally{if(active()){operation.current='';work('')}}
  }
  const jump:Jump=async(view,ref)=>{
    if(!permit?.valid()||busy)return
    const route=localRoute(view)
    if(!route)return warn('Dieser Bereich ist in dieser Ansicht nicht verfügbar.')
    try{
      if(ref?.kind==='code')linked.runtime.openCode?.(ref.id)
      if(ref&&(ref.kind==='note'||ref.kind==='canvas')&&!requestEntityNavigation(session.client,{kind:ref.kind,id:ref.id}))throw Error()
      await route()
      if(permit.valid())leave?.()
    }catch{warn('Bereich gerade nicht verfügbar.')}
  }

  if(!permit)return <section className="na-chat nm-manager"><div className="na-feed">
    <div className="nm-hero"><Orbit/><small>{linked.workspace.name}</small>
      <h3>Workspace verwalten</h3><p>Bring Struktur ins Projekt. Lass dir Abhängigkeiten zeigen, einen Plan erstellen oder einen Prototyp entwerfen.</p>
    </div>
    <ol className="nm-path">
      <li><b>Quellen auswählen</b>Du entscheidest bei jeder Nachricht, welche Projektdaten an dein persönliches ChatGPT gehen.</li>
      <li><b>Änderungen prüfen</b>Nexus zeigt dir neue und geänderte Einträge. Nur deine bestätigte Auswahl wird gespeichert.</li>
      <li><b>Kontrolle behalten</b>Keine Löschungen und keine Codeausführung. Beim Wechsel des Modus oder nach spätestens 15 Minuten endet die Sitzung.</li>
    </ol>
    {error&&<p role="alert" className="na-alert">{error}</p>}
    {!allowed?<><p>Für diesen Modus braucht der gesamte Workspace die Freigabe zum Lesen, Erstellen und Bearbeiten von Notizen und für Planungsvorschläge.</p>
      <button className="na-primary" onClick={settings}>Workspace-Freigabe prüfen ↗</button></>:!profile?
      <button className="na-primary" onClick={personal}>ChatGPT-Konto und Modell wählen</button>:
      <div className="nm-row"><small>{profile.name} · {profile.label}</small>
        <button className="na-primary" disabled={!!busy} onClick={()=>void begin()}>{busy||'Verwalter starten'} <Glyph name="arrow"/></button></div>}
  </div></section>

  return <section className="na-chat nm-manager">
    <div className="nm-row nm-head"><strong><Glyph name="spark"/> {linked.workspace.name}</strong>
      <small>bis {new Date(permit.end).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}</small>
      <button disabled={busy.startsWith('Auswahl')} onClick={()=>stop()}>Beenden</button></div>
    <div className="na-feed" ref={feed}>
      {peek?<div className="nm-picker">
        <div className="nm-row"><strong>Quellen für ChatGPT</strong>
          <div className="na-line"><button disabled={!!busy} onClick={()=>void reload()}>{busy||'Neu einlesen'}</button>
            <button disabled={!!busy} className="na-primary" onClick={()=>preview(false)}>Fertig</button></div></div>
        <div className="nm-grid">
          <label>Umfang<select value={filter.coverage} onChange={e=>setFilter({coverage:e.target.value as ContextFilter['coverage']})}>
            <option value="index">Übersicht ohne Texte</option><option value="details">Mit Inhalten</option><option value="none">Nur mein Auftrag</option>
          </select></label>
          {filter.coverage!=='none'&&!single&&<label>Bereich<select value={filter.kind} onChange={e=>setFilter({kind:e.target.value as ContextFilter['kind']})}>
            <option value="all">Alle Bereiche</option>{Object.entries(areas).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select></label>}
        </div>
        {filter.coverage!=='none'&&<>
          {single?<button onClick={()=>setFilter({})}>← Zur Trefferliste</button>:<input type="search" aria-label="Quellen filtern" placeholder={filter.coverage==='details'?'Titel, Tag oder Text suchen …':'Titel oder Tag suchen …'} value={filter.query} onChange={e=>setFilter({query:e.target.value})}/>}
          <div className="nm-row"><small>{count?offset+1+'–'+end:'0'} von {ctx.matched} Treffern · {items.length} insgesamt</small>
            {!!offset&&<button onClick={()=>setFilter({})}>Zum Anfang</button>}
            {count>0&&end<ctx.matched&&<button onClick={()=>setFilter({offset:end})}>Weitere →</button>}</div>
          <small>{single?'Nur dieser Eintrag':'Nur diese Seite'} geht mit deinem Auftrag an OpenAI. Prüfe sensible Angaben. {filter.coverage==='index'?'Enthält Titel, Tags, Termine, Status und Verknüpfungen.':'Lange Texte können gekürzt sein.'}</small>
          {JSON.parse(ctx.json).map((row:Record<string,unknown>)=><details key={String(row.ref)+String(single!==undefined)+String(row.title)}>
            <summary>{names[row.kind as ManagerItem['kind']]} · {String(row.title)}{row.excerpt?' · Auszug':''}</summary>
            {!single&&<button className="na-primary" onClick={()=>{
              const source=ctx.refs.get(String(row.ref))?.original
              if(source){isolate(source);remember(false)}
            }}>Nur diesen Eintrag auswählen</button>}
            <pre>{JSON.stringify(row,null,2)}</pre></details>)}
        </>}
      </div>:<>
        {!turns.length&&!busy&&<div className="nm-empty"><Orbit/><h3>Was steht an?</h3>
          <p>Wähle die passenden Quellen oder beginne mit einem Auftrag.</p>
          <div className="na-line">{prompts.map(([name,value])=><button key={name} onClick={()=>{write(value);input.current?.focus()}}>{name}</button>)}</div></div>}
        {turns.map(t=><article key={t.id} data-current={t===last}>
          <div className="nm-question">{t.question}<small>{t.count} {t.count===1?'Quelle':'Quellen'}</small></div>
          <p className="nm-answer">{t.plan.answer}</p>
          {t.plan.visual&&<><AgentVisual spec={t.plan.visual}/>
            <div className="nm-studio"><small>Momentaufnahme aus dieser Antwort</small>
              <div className="na-line">
                <button disabled={!!busy} onClick={()=>{if(permit.valid()&&!openAgentStudio(t.plan.visual))warn('Studio ist gerade nicht verfügbar.')}}>Im Studio öffnen ↗</button>
                {t.plan.visual.kind==='graph'&&<button disabled={!!busy} onClick={()=>{
                  if(permit.valid()&&!openAgentStudio(t.plan.visual,'project'))warn('Projektkarte ist gerade nicht verfügbar.')
                }}>Aktuelle Projektkarte ↗</button>}
              </div></div></>}
          {t===last&&t.plan.open&&!pending&&<button disabled={!!busy} onClick={()=>void jump(t.plan.open!)}>{sections[t.plan.open]} öffnen ↗</button>}
          {t===last&&!!t.plan.steps.length&&<ManagerReview steps={t.plan.steps} receipts={receipts} save={save}
            busy={!!busy} finished={finished} jump={jump} clear={()=>show(turns.map(a=>a===t?{...a,plan:{...a.plan,steps:[]}}:a))}/>}
        </article>)}
        {busy&&<div role="status" className="nm-row nm-working">{busy}
          {busy.startsWith('ChatGPT')&&<button onClick={()=>{cancel();work('');warn('Anfrage abgebrochen.')}}>Abbrechen</button>}</div>}
      </>}
      {error&&<p className="na-alert" role="alert">{error}</p>}
    </div>
    {!pending&&!busy&&!peek&&<div className="na-compose">
      <div className="nm-row"><button onClick={()=>preview(true)}>{count} von {items.length} Quellen · {filter.coverage==='details'?'Mit Texten':count?'Übersicht':'Ohne Daten'} ›</button>
        {!!fits&&<label className="nm-choice"><input type="checkbox" checked={include} onChange={e=>remember(e.target.checked)}/>Letzten Austausch mitsenden</label>}</div>
      <div className="na-entry"><textarea ref={input} rows={2} placeholder="Was soll ich für dich tun?" aria-label="Verwalter beauftragen" maxLength={3000} value={text} onChange={e=>write(e.target.value)}/>
        <button className="na-primary" disabled={!text.trim()} onClick={()=>void send()}>Senden</button></div>
      <small>{profile?.label} · Auftrag{count?' und Auswahl':''} an OpenAI{ctx.shortened?' · '+ctx.shortened+' gekürzt':''}</small>
    </div>}
  </section>
}
