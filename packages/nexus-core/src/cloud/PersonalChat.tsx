import React, { useEffect, useRef, useState } from 'react'
import './agentDesk.css'
import { bridge } from './personalBridge'
export { hasPlanChat } from './personalBridge'

export type PlanProfile={id:string,name:string,model:string,label:string}
export { errors as planErrors }
type Model = {slug:string,name:string}
type Profile = {id:string,name:string,email:string,signedIn:boolean,planEnabled:boolean}
type Status = {active:string|null, profiles:Profile[],revocationConfirmed?:boolean}
type Pair = {question:string,answer:string}
const errors:Record<string,string> = {
  PLAN_NETWORK:'Keine Verbindung zu OpenAI. Bitte prüfe deine Internetverbindung.',
  PLAN_BUSY:'Eine Anfrage läuft schon. Warte kurz, bevor du weitermachst.',
  PLAN_DENIED:'Anmeldung abgelehnt. Du kannst es erneut versuchen.',
  PLAN_SIGN_IN:'Bitte melde dich erneut bei ChatGPT an.',
  PLAN_SCOPE:'Bitte erlaube die Nutzung deines ChatGPT-Tarifs.',
  PLAN_TIMEOUT:'Zeit abgelaufen. Prüfe deine Verbindung.',
  PLAN_INVALID:'Anfrage ungültig. Bitte prüfe Konto und Modell.',
  PLAN_ABORTED:'Abgebrochen. Es wird nichts erneut gesendet.',
  PLAN_STORAGE:'Der sichere Schlüsselspeicher ist nicht verfügbar.',
  PLAN_LIMIT:'ChatGPT-Limit erreicht. Prüfe das Limit deines Tarifs und dieser App.',
  PLAN_SIZE:'Die Anfrage oder Antwort ist zu lang. Versuche es mit weniger Verlauf.',
  PLAN_MODELS:'Für dieses Konto ist gerade kein Modell verfügbar.',
  PLAN_INTERRUPTED:'Die Antwort war unvollständig. Deine Nachricht bleibt hier erhalten.',
}
function hasActivePlan(profile?: Profile): profile is Profile {
  return typeof profile?.id==='string' && !!profile.id.trim() && profile.signedIn===true && profile.planEnabled===true
}
function validModel(model: Model) {
  return typeof model?.slug==='string' && !!model.slug.trim() && typeof model.name==='string' && !!model.name.trim()
}
const usage=()=>void bridge()?.('usage').catch(()=>undefined)
const statusEvent='nexus-personal-plan-changed'

function Welcome({close}:{close:()=>void}) {
  const panel=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=panel.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog className="na-welcome" ref={panel} onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <h3>Du nutzt deinen ChatGPT-Tarif</h3>
    <p>Nachrichten an ChatGPT verbrauchen dein Kontingent oder verfügbare Credits. In ChatGPT kannst du die Nutzung für Nexus verwalten.</p>
    <button onClick={usage}>Nutzung verwalten</button> <button className="na-primary" onClick={close}>Verstanden</button>
  </dialog>
}

export type ImportReply = (kind:'task'|'note', text:string)=>void
export function PersonalChat({onImport,tasks,notes,settings=false,onProfile}:{
  onProfile?:(p?:PlanProfile)=>void
  onImport?:ImportReply,tasks?:boolean,notes?:boolean,settings?:boolean
}) {
  const [accounts,setAccounts]=useState<Status>()
  const [welcome,setWelcome]=useState('')
  const [models,setModels]=useState<Model[]>([])
  const [model,setModel]=useState('')
  const [text,setText]=useState('')
  const [pairs,setPairs]=useState<Pair[]>([])
  const [include,setInclude]=useState(false)
  const [error,setError]=useState('')
  const [needsLogin,setNeedsLogin]=useState(false)
  const [partial,setPartial]=useState('')
  const [busy,setBusy]=useState('')
  const [attempt,setAttempt]=useState('')
  const current=useRef('')
  const transcript=useRef<HTMLDivElement>(null)
  const account=accounts?.profiles.find(p=>p.id===accounts.active)
  const enabled=hasActivePlan(account) && !needsLogin
  const history=pairs.slice(-4)
  const canSend=!!enabled && !!model && !!text.trim() && !busy
  const api=bridge()
  const label=models.find(m=>m.slug===model)?.name
  React.useLayoutEffect(()=>{
    onProfile?.(enabled && account && label && !busy ? {id:account.id,name:account.name,model,label}:undefined)
  },[enabled,account,model,label,busy,onProfile])

  function resetView() {
    setPartial(''); setAttempt(''); setWelcome('')
    setPairs([]); setInclude(false); setText(''); setModel(''); setModels([])
  }
  function cancel() {
    if (current.current) void api?.('cancel',{key:current.current}).catch(()=>undefined)
  }
  function failed(code:string) {
    if(code==='PLAN_SIGN_IN' || code==='PLAN_SCOPE') setNeedsLogin(true)
    setError(code)
  }
  async function run(op:string,input:Record<string,unknown>={}) {
    if (!api || current.current || (op==='send' && !canSend)) return
    const key=current.current=crypto.randomUUID()
    if(op==='logout' || op==='switch' || op==='login') {
      setPartial(''); setAttempt(''); setWelcome('')
      if(op==='logout') resetView()
    }
    // Never use a previous model catalogue if this account check fails or is superseded.
    if(op!=='send') { setModels([]); setModel('') }
    setBusy(op)
    setError('')
    let frame=0, content=''
    const receive=(chunk:string)=>{
      if (current.current!==key) return
      content+=chunk
      if (!frame) frame=requestAnimationFrame(()=>{
        frame=0
        if(current.current===key) setPartial(content)
      })
    }
    try {
      if(op==='send'){
        setAttempt(text)
        const result=await api<{answer:string}>('send',{
          key, id:account!.id,model,text,confirm:true,
          ...(include ? {includeHistory:true,history}:{}),
        },receive)
        if(current.current!==key) return
        if (result.error || !result.value?.answer) return failed(result.error || 'PLAN_INTERRUPTED')
        const answer=result.value.answer
        setPairs(old=>[...old.slice(-15),{question:text,answer}])
        setInclude(false)
        setText('')
        return
      }
      const result=await api<Status>(op,{key,...input})
      if(current.current!==key) return
      if(result.error || !result.value) return failed(result.error || 'PLAN_NETWORK')
      const next=result.value
      const active=next.profiles.find(p=>p.id===next.active)
      if (next.active!==accounts?.active || op==='logout') {
        resetView()
      }
      setAccounts(next)
      try {
        if(hasActivePlan(active)) localStorage.setItem('nexus.chat.shortcut','enabled')
        else localStorage.removeItem('nexus.chat.shortcut')
      } catch { /* Typed commands still work if storage is unavailable. */ }
      if (op!=='status') window.dispatchEvent(new CustomEvent(statusEvent,{detail:key}))
      if(next.revocationConfirmed===false) setError('REVOKE')
      if (!hasActivePlan(active)) return
      if(op==='login' || op==='switch') {
        const marker='nexus.chat.welcome.'+active.id
        try { if(!localStorage.getItem(marker)) setWelcome(marker) } catch { setWelcome(marker) }
      }
      if(settings) { setNeedsLogin(false); return }
      setBusy('models')
      const choices=await api<Model[]>('models',{key,id:active.id})
      if(current.current!==key) return
      const list=choices.value
      if (choices.error || !Array.isArray(list) || !list.length || !list.every(validModel)) {
        return failed(choices.error || 'PLAN_MODELS')
      }
      setModels(list)
      setModel(active.id===account?.id && list.some(m=>m.slug===model) ? model : list[0].slug)
      setNeedsLogin(false)
    } catch { if(current.current===key) setError('PLAN_NETWORK') }
    finally {
      cancelAnimationFrame(frame)
      if(current.current===key){
        current.current=''
        setPartial(''); setAttempt(''); setBusy('')
      }
    }
  }
  useEffect(()=>{
    if(!api) return
    const update=(e:Event)=>{
      if((e as CustomEvent).detail===current.current) return
      cancel()
      current.current=''
      setAccounts(undefined); resetView()
      void run('status')
    }
    void run('status')
    window.addEventListener(statusEvent,update)
    return ()=>{window.removeEventListener(statusEvent,update);cancel(); current.current=''}
  },[])
  useEffect(()=>{
    const node=transcript.current
    if(node) node.scrollTop=pairs.length || attempt || error ? node.scrollHeight : 0
  },[pairs,attempt,partial,busy,error])

  if(!api) return null
  return <section className="na-chat na-plan" aria-label="Persönlicher ChatGPT-Tarif">
    {welcome && <Welcome close={()=>{try{localStorage.setItem(welcome,'1')}catch{} setWelcome('')}}/>}
    <div className="na-feed" ref={transcript}>
      <div className="na-identity">
        <b>{settings?'Persönliches ChatGPT':'ChatGPT'}</b>
        {account && <span>{account.name} · {account.email}</span>}
        {pairs.length>0 && <button disabled={!!busy} onClick={()=>{setPairs([]);setInclude(false)}}>Verlauf leeren</button>}
        {accounts && !!accounts.profiles.length && <details>
          <summary>Konten</summary>
          {accounts.profiles.map(p=><div key={p.id} className="na-line">
            <span>{p.id===accounts.active?'Aktiv · ':''}{p.name} · {p.email}</span>
            <button disabled={!!busy} onClick={()=>void run('switch',{id:p.id,confirm:true})}>{p.id===accounts.active?'Erneut anmelden':'Auswählen'}</button>
            {p.signedIn && <button disabled={!!busy && busy!=='send'} onClick={()=>{
              cancel()
              current.current=''
              void run('logout',{id:p.id})
            }}>Abmelden</button>}
          </div>)}
          <button disabled={!!busy} onClick={()=>void run('login',{confirm:true})}>Weiteres Konto hinzufügen</button>
        </details>}
      </div>
      {(settings || !enabled) && <div className="na-intro">
        <strong>Mit deinem ChatGPT-Tarif in Nexus schreiben</strong>
        <p>Deine Anmeldung gilt auf diesem Gerät. ChatGPT verwendet dein Kontingent oder Credits. Dieser Textchat lädt keine Nexus-Projekte oder Plugins.</p>
        {settings && <p>Öffne den Chat mit <code>agent</code> im Nexus-Terminal.</p>}
        {!enabled && <p>Bestätige die Freigabe im Browser. Danach kannst du hier in Nexus schreiben.</p>}
        {!enabled && accounts && error!=='PLAN_SIGN_IN' && error!=='PLAN_SCOPE' && <button className="na-continue" disabled={!!busy}
          onClick={()=>void run('login',{confirm:true,id:account?.id,consent:!!account})}>Continue with ChatGPT</button>}
        {enabled && <button onClick={usage}>Nutzung verwalten</button>}
      </div>}
      {enabled && !settings && model && !pairs.length && !attempt && <div className="na-intro">
        <strong>Woran möchtest du arbeiten?</strong>
        <p>Dieser Chat sieht nur den gesendeten Text und den ausgewählten Verlauf. Für freigegebene Notizen öffne ChatGPT und wähle über „+“ Nexus Main.</p>
        <div className="na-line">{['Schlage die nächsten Schritte vor','Fasse den Text zusammen'].map(h=><button key={h} disabled={!!busy} onClick={()=>setText(v=>(h+'\n'+v).slice(0,12000))}>{h}</button>)}</div>
      </div>}
      {pairs.map((pair,i)=><React.Fragment key={i}>
        <div className="na-question">{pair.question}</div>
        <div className="na-answer"><b>ChatGPT</b>{pair.answer}
          {onImport && (tasks || notes) && <div className="na-line">
            {tasks && <button onClick={()=>onImport('task',pair.answer)}>Als Aufgabe prüfen</button>}
            {notes && <button onClick={()=>onImport('note',pair.answer)}>Als Notiz prüfen</button>}
          </div>}
        </div>
      </React.Fragment>)}
      {attempt && <div className="na-question">{attempt}</div>}
      {partial && <div className="na-answer"><b>ChatGPT</b>{partial}</div>}
      {busy && <div role="status" className="na-line"><span className="na-pulse"/>
        {busy==='send'?'ChatGPT schreibt …':busy==='models'?'Modelle werden geladen …':busy==='login'||busy==='switch'?'Im Browser bestätigen …':'Konto wird geprüft …'}
        <button onClick={cancel}>Abbrechen</button>
      </div>}
      {error && <div role="alert" className="na-alert">
        {error==='REVOKE'?'Lokal abgemeldet. Bitte trenne Nexus auch in den ChatGPT-Einstellungen.':errors[error] || errors.PLAN_NETWORK}
        {error==='PLAN_LIMIT' || error==='REVOKE'?<button className="na-primary" onClick={usage}>Nutzung verwalten</button>:
          error==='PLAN_SIGN_IN'||error==='PLAN_SCOPE'?<button onClick={()=>void run('login',{confirm:true,consent:true,id:account?.id})}>Continue with ChatGPT</button>:
          !model && <button onClick={()=>void run('status')}>Konto prüfen</button>}
      </div>}
    </div>
    {enabled && !settings && model && <div className="na-compose">
      <div className="na-line">
        {models.length>0 && <select aria-label="ChatGPT-Modell" value={model} disabled={!!busy} onChange={e=>setModel(e.target.value)}>
          {models.map(m=><option key={m.slug} value={m.slug}>{m.name}</option>)}
        </select>}
        <button className="na-usage" aria-label="ChatGPT-Tarif aktiv · Nutzung verwalten" onClick={usage}>
          <small>ChatGPT-Tarif aktiv</small><span>Nutzung verwalten ↗</span>
        </button>
      </div>
      <div className="na-entry">
        <textarea rows={2} placeholder="Nachricht an ChatGPT" aria-label="Nachricht an ChatGPT" maxLength={12000} value={text} readOnly={!!busy}
          onChange={e=>setText(e.target.value)} onKeyDown={e=>{
            if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing && canSend && matchMedia('(pointer:fine)').matches){e.preventDefault();void run('send')}
          }}/>
        <button className="na-primary" disabled={!canSend} onClick={()=>void run('send')}>Senden</button>
      </div>
      <div className="na-line">
        <small>{include?'Mit ausgewähltem Verlauf an OpenAI':'Nur diese Nachricht an OpenAI'}</small>
        {!!pairs.length && <label><input type="checkbox" checked={include} disabled={!!busy} onChange={e=>setInclude(e.target.checked)}/>Letzte {history.length} {history.length===1?'Frage und Antwort':'Fragen und Antworten'} mitschicken</label>}
      </div>
    </div>}
  </section>
}
