import React, { useEffect, useRef, useState } from 'react'
import { applyAgentAction } from './agentActions'
import { answer, entry, parseOrder, type Entry, type EntryKind } from './agentIntent'
import { canRead, readBrief, type Access } from './deskAccess'
import { hasPlanChat, PersonalChat, type PlanProfile } from './PersonalChat'
import { workspaceAccess } from './betaAccount'

const labels={task:'Aufgabe',note:'Notiz',reminder:'Erinnerung'}
const errors={
  invalid:'Prüfe den Titel, die Textlänge und den Zeitpunkt.',
  storage:'Speichern nicht bestätigt. Prüfe den Workspace, bevor du es erneut versuchst.',
  permission:'Die aktuelle Freigabe reicht dafür nicht aus.',
  inactive:'Verbindung unterbrochen. Prüfe den aktiven Workspace.',
  unconfirmed:'Bitte bestätige zuerst den Entwurf.',duplicate:'Dieser Auftrag wurde bereits übernommen.',
}
type RecordItem={question:string,result:string}
function Orders({access,proposal,propose}:{access:Access,proposal?:Entry,propose:(v?:Entry)=>void}) {
  const {agent,session,linked}=access
  const tasks=agent.scopes.includes('planning:propose'), notes=agent.scopes.includes('notes:create')
  const readable=canRead(agent) && !!linked.runtime.agentBrief
  const [text,setText]=useState('')
  const [items,setItems]=useState<RecordItem[]>([])
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const feed=useRef<HTMLDivElement>(null)
  const locked=useRef(false)
  const p=proposal
  const reject=()=>setError('Dafür fehlt die Freigabe in diesem Workspace.')
  function prepare(kind:EntryKind) {
    setError('')
    propose(entry(kind,text,crypto.randomUUID()))
  }
  function finish(question:string,result:string) {
    setItems(old=>[...old.slice(-11),{question,result}])
    setText('');setError('')
  }
  useEffect(()=>{
    const list=feed.current
    if(list) list.scrollTop=items.length || p || error ? list.scrollHeight : 0
  },[items,p?.id,error,busy])
  async function submit(value:string) {
    if(locked.current || !value.trim() || !session.isLinked(linked)) return
    const order=parseOrder(value,crypto.randomUUID())
    setError('')
    if(!order) return setError('Wähle einen Auftrag oder gib zum Beispiel „Aufgabe: Bericht prüfen“ ein. Freie Fragen beantwortet ChatGPT.')
    if('title' in order){
      if(order.kind==='note'?!notes:!tasks) return reject()
      return propose(order)
    }
    if(!readable) return reject()
    locked.current=true
    setBusy(true)
    try{
      const brief=await readBrief(access)
      if(brief && !linked.signal.aborted) {
        const response=answer(order,brief)
        if(text.trim() && text!==value) setItems(old=>[...old.slice(-11),{question:value,result:response}])
        else finish(value,response)
      }
      else reject()
    } catch {setError(errors.inactive)}
    finally {locked.current=false;setBusy(false)}
  }
  async function save(){
    if(!p||locked.current) return
    const date=new Date(p.time)
    if(p.kind==='reminder' && !(date.getTime()>Date.now())) return setError('Wähle einen Zeitpunkt in der Zukunft.')
    locked.current=true
    setBusy(true)
    try{
      const {id,title,content,kind}=p
      const result=await applyAgentAction(session,linked,agent,kind==='reminder'?
        {id,title,content,kind,datetime:date.toISOString()}:{id,title,content,kind},true)
      if(result.ok===false) return setError(errors[result.code])
      finish(labels[kind]+' · '+title,'In „'+linked.workspace.name+'“ gespeichert.')
      propose()
    } catch {setError(errors.storage)}
    finally {locked.current=false;setBusy(false)}
  }
  return <section className="na-chat" aria-label="Workspace-Aufträge">
    <div className="na-feed" ref={feed}>
      <div className="na-identity"><b>{linked.workspace.name}</b>
        <span>{agent.workspaceWide ? workspaceAccess(agent.scopes).summary : 'Ausgewählte Freigaben'}</span>
      </div>
      {!p && !items.length && <div className="na-intro">
        <strong>Was möchtest du erledigen?</strong>
        <p>Nexus führt diese Aufträge direkt im Workspace aus. Änderungen bestätigst du vor dem Speichern.</p>
        {readable && <p>Frage nach „Heute“, „Offene Aufgaben“ oder „Suche Projektname“.</p>}
        {tasks && <p>Zum Beispiel „Erinnere mich morgen um 09:00 an das Meeting“.</p>}
        {!readable && !tasks && !notes && <p>{agent.scopes.includes('notes:read') ? 'Öffne ChatGPT und wähle über „+“ Nexus Main, um freigegebene Notizen zu lesen.' : 'Für diese Verbindung sind keine lokalen Aufträge verfügbar. Prüfe die Freigaben für diesen Workspace.'}</p>}
      </div>}
      {!p && <div role="log">{items.map((item,i)=><React.Fragment key={i}>
        <div className="na-question">{item.question}</div>
        <div className="na-answer"><b>Nexus</b>{item.result}</div>
      </React.Fragment>)}</div>}
      {p && <div className="na-review">
        <strong>{labels[p.kind]} prüfen</strong>
        <label>Titel<input value={p.title} disabled={busy} maxLength={160} onChange={e=>propose({...p,title:e.target.value})}/></label>
        {p.kind==='reminder' && <label>Ortszeit<input type="datetime-local" value={p.time} disabled={busy} onChange={e=>propose({...p,time:e.target.value})}/></label>}
        <label>Inhalt<textarea rows={3} value={p.content} disabled={busy} onChange={e=>propose({...p,content:e.target.value})}/></label>
        <small>Ziel ist „{linked.workspace.name}“. Nach deiner Bestätigung wird der Eintrag synchronisiert.</small>
        <div className="na-line">
          <button disabled={busy} onClick={()=>{propose();setError('')}}>Verwerfen</button>
          <button className="na-primary" disabled={busy||!p.title.trim()||p.title.length>160}
            onClick={()=>void save()}>{labels[p.kind]} speichern</button>
        </div>
      </div>}
      {busy && <div role="status"><span className="na-pulse"/> Freigabe wird geprüft …</div>}
      {error && <div className="na-alert" role="alert">{error}</div>}
    </div>
    {!p && (readable||tasks||notes) && <div className="na-compose">
      <div className="na-line">
        {readable && ['Überblick','Heute','Offen'].map(q=><button key={q} disabled={busy} onClick={()=>void submit(q)}>{q}</button>)}
        {tasks && <button disabled={busy} onClick={()=>prepare('task')}>+ Aufgabe</button>}
        {notes && <button disabled={busy} onClick={()=>prepare('note')}>+ Notiz</button>}
        {tasks && <button disabled={busy} onClick={()=>prepare('reminder')}>+ Erinnerung</button>}
      </div>
      <div className="na-entry">
        <textarea rows={2} placeholder="Auftrag in Nexus" aria-label="Auftrag in Nexus" value={text} readOnly={busy} maxLength={16000}
          onChange={e=>setText(e.target.value)} onKeyDown={e=>{
            if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.shiftKey&&e.currentTarget.matches(':focus')&&matchMedia('(pointer:fine)').matches){
              e.preventDefault();void submit(text)
            }
          }}/>
        <button className="na-primary" disabled={busy||!text.trim()} onClick={()=>void submit(text)}>Prüfen</button>
      </div>
      <small>Direkt in Nexus · Kein Versand an ChatGPT</small>
    </div>}
  </section>
}

const ManagerPanel=React.lazy(()=>import('./ManagerPanel'))
export function AgentDesk({access,children,terminal=false,focused=true,settings,leave}:{
  focused?:boolean,settings?:()=>void,leave?:()=>void,key?:string,access?:Access,children?:React.ReactNode,terminal?:boolean}){
  const plan=hasPlanChat()
  const [selected,select]=useState(plan?'personal':'orders')
  const [proposal,propose]=useState<Entry>()
  const [profile,setProfile]=useState<PlanProfile>()
  const mode=selected==='manage'&&!(access&&plan)?(plan?'personal':'orders'):selected==='plugin'&&!children ? (access?'orders':'personal') :
    selected==='orders'&&!access?(plan?'personal':'plugin'):selected
  return <div className="na-desk">
    <div className="na-tabs" role="group" aria-label="Chatmodus">
      {plan && <button aria-pressed={mode==='personal'} onClick={()=>select('personal')}>ChatGPT</button>}
      {access && plan && <button aria-pressed={mode==='manage'} onClick={()=>select('manage')}>Verwalter</button>}
      {access && <button aria-pressed={mode==='orders'} onClick={()=>select('orders')}>Aufträge{proposal?' · 1':''}</button>}
      {children && <button aria-pressed={mode==='plugin'} onClick={()=>select('plugin')}>{terminal?'Chat & Zeiten':'Plugin'}</button>}
      {terminal && access && <button onClick={()=>window.dispatchEvent(new CustomEvent('nexus-cloud-hub',{detail:'chat'}))}>Agent öffnen ↗</button>}
    </div>
    {plan && <div className="na-screen" hidden={mode!=='personal'}><PersonalChat onProfile={setProfile}
      tasks={access?.agent.scopes.includes('planning:propose')} notes={access?.agent.scopes.includes('notes:create')}
      onImport={!access||proposal?undefined:(kind,body)=>{
        const title=body.trim().split('\n')[0].slice(0,160)
        propose({...entry(kind,'',crypto.randomUUID()),title,content:body})
        select('orders')
      }}/></div>}
    {access && mode==='manage' && focused && <div className="na-screen">
      <React.Suspense fallback={<p role="status">Verwalter wird geladen …</p>}>
        <ManagerPanel access={access} profile={profile} leave={leave}
          key={JSON.stringify([access.linked.auth.account,access.linked.auth.role,access.linked.device,access.linked.workspace.id,
            access.agent.id,access.agent.workspaceWide,access.agent.scopes,profile?.id,profile?.model])}
          personal={()=>select('personal')} settings={settings??(()=>window.dispatchEvent(new CustomEvent('nexus-cloud-settings',{detail:'chat'})))}/>
      </React.Suspense>
    </div>}
    {access && <div className="na-screen" hidden={mode!=='orders'}><Orders access={access} proposal={proposal} propose={propose}/></div>}
    {/* Unmount on a mode change so a pending time transfer cannot survive it.
        Ordinary drafts remain owned by the linked session. */}
    {children && mode==='plugin' && <div className="na-plugin">{children}</div>}
  </div>
}
