import React, { useEffect, useRef, useState } from 'react'
import { workspaceAccess, type AgentMail, type Connection, type Workspace } from './betaAccount'
import type { BetaSession, Linked } from './betaSession'
import { ChatReviews } from './ChatReviews'
import { DirectControls } from './DirectControls'
import { chatFailure, chatProblem, grantHint, loginHint, mailPrompt, noteCapabilities, acceptsPost, inProgress, preparePost, acknowledge, mailStatus, type Drafts } from './agentPost'
import { Glyph } from './CloudGuide'
import { ChatTimeFinder } from './ChatTimeFinder'
import { isTimeMessage, permitsPlanning, type TimeTransfer } from './cerebriChat'
import { previewEnabled } from '../planning/cerebri/localPreview'

const delivery = {queued:'In der Warteschlange',running:'Antwort wird erstellt',failed:'Direktantwort fehlgeschlagen',answered:'Direkt beantwortet'}
const labels: Record<string,string> = {
  read_agent_messages:'Nachrichten abgerufen', reply_agent_message:'Eine Antwort gesendet',
  workspace_overview:'Projektüberblick abgerufen', search_workspace:'Workspace durchsucht',
  read_workspace_item:'Eintrag gelesen', suggest_workspace_change:'Änderung vorgeschlagen',
  list_shared_notes:'Freigegebene Notizen durchsucht', read_note:'Eine Notiz gelesen',
  create_note:'Notiz erstellt', edit_note:'Notiz bearbeitet', suggest_task:'Aufgabe vorgeschlagen',
  suggest_subtask:'Teilaufgabe vorgeschlagen', suggest_reminder:'Erinnerung vorgeschlagen',
  suggest_event:'Termin vorgeschlagen', suggestion_status:'Freigabestatus abgefragt',
  propose_note:'Notizentwurf gesendet', propose_reminder:'Erinnerungsentwurf gesendet', draft_status:'Eingang geprüft',
}
const clock = (at:number) => new Date(at).toLocaleTimeString('de-DE',{ hour:'2-digit',minute:'2-digit' })
type Props = {
  drafts:Drafts, agent:Connection, linked:Linked, session:BetaSession, check:()=>void, review:()=>void
  daily:boolean, focused:boolean, expand:()=>void, workspace:Workspace
}

// Copy only a visible, generic prompt. Never include a draft, workspace name,
// one-time code or message history in the clipboard or an external link.
function PluginPrompt({text, daily, first=false}:{text:string,daily:boolean,first?:boolean}) {
  const [copy,setCopy]=useState<'idle'|'done'|'select'>('idle')
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(text); setCopy('done') }
    catch { setCopy('select') }
  }
  return <>
    {first && <bdi>{text}</bdi>}
    <span role="status">{copy==='select'?'Markiere den Text zum Kopieren. ':copy==='done'?'Text kopiert. ':''}
      {first?'Wähle in ChatGPT über „+“ Nexus Main für denselben Workspace und füge das Beispiel ein.':
        'Nur mit Nachrichtenabruf und Antwortwerkzeug in ChatGPT nutzbar. Fehlen sie, stelle deine Frage direkt in ChatGPT mit Nexus Main.'}</span>
    <div>
      <button type="button" onClick={copyPrompt}>
        <Glyph name={copy==='done'?'check':'copy'} size={16}/>{copy==='done'?'Kopiert':first?'Beispiel kopieren':'Auftrag kopieren'}</button>
      {daily && <a target="_blank" rel="noopener noreferrer" href="https://chatgpt.com/">ChatGPT öffnen <Glyph name="arrow" size={16}/></a>}
    </div>
    {!first && copy==='select' && <bdi>{text}</bdi>}
  </>
}

export function HubChat({drafts,agent,linked,session,workspace,check,review,daily,focused,expand}:Props) {
  const [history, setHistory] = useState<AgentMail>()
  const [draft,display] = useState(()=>drafts.get(agent.id)?.text??'')
  const [direct,setDirect]=useState(()=>drafts.get(agent.id)?.direct===true)
  const [confirmDirect,askDirect]=useState(false)
  const available=history?.autoReply===true
  const working=inProgress(history)
  const [example, showExample] = useState(false)
  const [unavailable,setUnavailable]=useState<ReturnType<typeof chatProblem>>()
  const problem=()=>chatProblem(session,linked,workspace,agent)
  const targetIssue=unavailable ?? problem()
  const setDraft = (value:string) => {
    const saved=drafts.get(agent.id)
    if (value || saved?.pending || saved?.direct) drafts.set(agent.id,{...saved,text:value})
    else drafts.delete(agent.id)
    display(value)
  }
  const [hint,setHint] = useState('')
  const [sending,setSending] = useState(false)
  const [busy,setBusy] = useState(false)
  const [all,setAll] = useState(false)
  const [help,setHelp] = useState(false)
  const [templates,setTemplates]=useState(false)
  const [newReply,flagReply]=useState(false)
  const choose=(value:boolean)=>{
    if (sending || (value && !available)) return
    const saved=drafts.get(agent.id)
    if (value || draft || saved?.pending) drafts.set(agent.id,{...saved,text:draft,direct:value?true:undefined})
    else drafts.delete(agent.id)
    setTemplates(false)
    showExample(false)
    setAll(false)
    setHint('')
    setDirect(value)
    askDirect(false)
  }
  const nearEnd=useRef(true)
  const posting=useRef(false)
  const generation = useRef(0)
  const scroll = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const tick = useRef(0)
  const latest = useRef(check)
  latest.current=check

  async function update(action: 'poll'|'send'|'clear' = 'poll', transfer?:TimeTransfer) {
    if (linked.signal.aborted || document.hidden || posting.current ||
        (action==='poll' && (tick.current || !box.current?.getClientRects().length))) return
    const issue=problem()
    if (issue) { setUnavailable(issue); return }
    const post=action==='send' ? (transfer ? transfer.post : preparePost(drafts,agent.id,history)) : undefined
    if (action==='send' && !post) {
      setHint(drafts.get(agent.id)?.pending?.text===draft.trim()
        ? 'Der vorherige Versand ist noch offen. Lade den Verlauf neu oder nutze den ursprünglichen Modus.'
        : 'Bitte prüfe deine Nachricht und den gewählten Versand.')
      return
    }
    const stamp = ++generation.current
    tick.current = stamp
    if (action !== 'poll') { posting.current=true; setSending(true); setHint('') }
    setBusy(true)
    try {
      if (transfer) {
        const verified=await transfer.verify()
        if (stamp!==generation.current || linked.signal.aborted || document.hidden || !transfer.current()) return
        if (!verified) { latest.current(); return }
      }
      if (problem()) return
      const { mail } = await session.native.connections({
        account:linked.auth.account, workspace:linked.workspace.id, connectionId:agent.id, conversation:action,
        ...(post ? { messageId:post.id, text:post.text, ...(post.autoReply?{autoReply:true as const}:{}) } : {}),
      })
      if (stamp !== generation.current || linked.signal.aborted) return
      const stale=problem()
      if (stale) { setUnavailable(stale); return }
      if (!mail || (post && !mail.messages.some(m=>acceptsPost(m,post)))) throw Error('unconfirmed')
      if (acknowledge(drafts,agent.id,mail)) {
        display(drafts.get(agent.id)?.text??'')
        showExample(false)
        nearEnd.current=true
      }
      if (action==='clear') {
        const saved=drafts.get(agent.id)
        if (saved) delete saved.pending
      }
      if (!mail.autoReply) askDirect(false)
      setHistory(mail)
      setHint('')
      return true
    } catch (error) {
      if (stamp !== generation.current || linked.signal.aborted) return
      setHistory(undefined)
      const blocked=chatFailure(error)
      if (blocked) { setUnavailable(blocked); latest.current(); return }
      setHint(transfer?'Versand der Zeiten nicht bestätigt. Prüfe den Verlauf vor einem neuen Versuch.':
        action==='send'?'Senden noch nicht bestätigt. Nexus prüft den Eingang. Dein Entwurf bleibt erhalten.':
        'Verlauf nicht erreichbar. Deine Eingabe bleibt erhalten.')
      latest.current()
    } finally {
      if (stamp===generation.current) { tick.current=0; posting.current=false; setSending(false); setBusy(false) }
    }
  }
  useEffect(()=>{
    // A compact overview hides the chat. Start immediately on reveal instead of
    // waiting for an interval or polling an invisible tab.
    if (targetIssue) return
    const watch=window.matchMedia('(max-width:850px)')
    const resume=()=>void update()
    const frame=requestAnimationFrame(resume)
    const timer=window.setInterval(resume,working?1500:5000)
    watch.addEventListener('change',resume)
    document.addEventListener('visibilitychange',resume)
    return ()=>{
      cancelAnimationFrame(frame)
      window.clearInterval(timer)
      watch.removeEventListener('change',resume)
      document.removeEventListener('visibilitychange',resume)
    }
  },[agent,linked,workspace,focused,!!working,targetIssue])
  useEffect(()=>()=>{ generation.current++;tick.current=0;posting.current=false },[])
  const messages = history?.messages ?? []
  const events = history?.events ?? []
  const mostRecent = messages[messages.length-1]
  const {ready:awaiting,retrieved:read,full}=mailStatus(history??{messages:[],events:[]})
  const jump=()=>{
    if (scroll.current) scroll.current.scrollTop=scroll.current.scrollHeight
    nearEnd.current=true
    flagReply(false)
  }
  useEffect(()=>{
    const list=scroll.current
    if (!list || !mostRecent || typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(()=>{
      // Shrinking for the keyboard should keep the last message visible,
      // but never interrupt somebody reading farther up the conversation.
      if (nearEnd.current && list.clientHeight) list.scrollTop=list.scrollHeight
    })
    observer.observe(list)
    return ()=>observer.disconnect()
  },[!!mostRecent])
  useEffect(()=>{
    if (nearEnd.current || !mostRecent) jump()
    else flagReply(true)
  },[mostRecent?.id,messages.filter(m=>m.reply).length])
  if (targetIssue) return <section className="nh-card" aria-label="Agentenchat">
    <p role="status">{targetIssue==='login' ? loginHint : targetIssue==='grant' ? grantHint :
      'Der aktive Workspace hat sich geändert. Öffne den Agenten im gewünschten Workspace erneut.'}</p>
    {targetIssue==='grant' && <button className="nh-plain" onClick={review}>Freigaben prüfen</button>}
    <button className="nh-plain" onClick={()=>{setUnavailable(undefined);check()}}>Verbindung prüfen</button>
  </section>
  const capabilities=noteCapabilities(agent)
  const canSend=!!draft.trim() && !sending && !full && !!history && !confirmDirect &&
    (!direct || (available && !working)) && !linked.signal.aborted
  const send = () => { if (canSend) void update('send') }
  const action = events[events.length-1]
  const access=agent.workspaceWide ? workspaceAccess(agent.scopes) : undefined
  const suggestions: {label:string,text:string,icon:'search'|'plan'|'note'|'spark'|'folder'}[]=[]
  if (direct) {
    suggestions.push({label:'Text kürzen',icon:'note',text:'Fasse den folgenden Text in drei kurzen Punkten zusammen.\n\n'})
    suggestions.push({label:'Ideen entwickeln',icon:'spark',text:'Nenne drei Ansätze für folgendes Ziel. Vergleiche Aufwand und Nutzen.\n\n'})
  } else if(access?.valid) {
    suggestions.push({label:'Projektstand zusammenfassen',icon:'search',text:'Fasse den Projektstand anhand von Aufgaben, Notizen und Terminen zusammen. Nenne Quellen, Blocker und die nächsten drei Schritte.'})
    if (access.canChange) suggestions.push({label:'Workspace aufräumen',icon:'folder',text:'Prüfe Ordner, Sammlungen und Canvases auf unklare Namen. Lege mir bis zu drei konkrete Umbenennungen zur Bestätigung vor.'})
  } else if(!agent.workspaceWide && capabilities.read){
    suggestions.push({label:'Notizen zusammenfassen',icon:'note',text:'Fasse meine freigegebenen Notizen zusammen und nenne die nächsten Schritte.'})
  }
  const plugin=!direct && (!access || access.valid)
  if(plugin && !access?.canChange && capabilities.edit) suggestions.push({label:'Notiz überarbeiten',icon:'note',text:'Frage mich, welche freigegebene Notiz du kürzen sollst. Zeige mir zuerst den Entwurf und warte auf meine Bestätigung.'})
  if(plugin && agent.scopes.includes('planning:propose')) {
    suggestions.push({label:'Nächste Aufgabe planen',icon:'plan',text:'Schlage eine Aufgabe für den nächsten Schritt vor. Frage nach dem Ziel, falls es noch unklar ist.'})
    suggestions.push({label:'Erinnerung vorschlagen',icon:'plan',text:'Schlage mir in Nexus für morgen um 9 Uhr eine Erinnerung vor, den Tag zu planen.'})
  }
  if(plugin && capabilities.create) suggestions.push({label:'Notiz erstellen',icon:'note',text:'Zeige mir zuerst eine Vorlage für Besprechungsnotizen. Speichere sie erst nach meiner Bestätigung in Nexus.'})
  if(plugin && agent.scopes.includes('drafts:write')) suggestions.push({label:'Entwurf anfordern',icon:'note',text:'Schicke mir einen Entwurf für eine kurze Checkliste zur Wochenplanung an Nexus.'})
  const starter=suggestions[0]?.text
  const trying=example && plugin && starter && !draft && !messages.length
  const compose=(text:string)=>{
    if (draft.trim() && !window.confirm('Deinen Entwurf durch diese Vorlage ersetzen?')) return
    setTemplates(false)
    setDraft(text)
    box.current?.focus()
  }
  const shortcuts=<div className="nh-prompts">{suggestions.slice(0,focused?6:2).map(({label,text,icon})=><button key={label} onClick={()=>compose(text)}>
    <Glyph name={icon} size={16}/>{label}
  </button>)}</div>
  return <section className="nh-card nh-chat" aria-label="Agentenchat">
    <div className="nh-row nh-chat-title">
      <span className="nh-icon violet"><Glyph name="spark"/></span>
      <div><h3>ChatGPT</h3><small>{direct?'Direkt · Nur diese Nachricht':access?'Gesamter Workspace · '+access.summary:'Individuelle Freigabe'}</small></div>
      <button className="nh-square" aria-label="So funktioniert’s" title="So funktioniert’s" onClick={()=>{setHelp(!help);setAll(false)}} aria-expanded={help}><Glyph name="help"/></button>
      {!focused && <button className="nh-square" aria-label="Chat vergrößern" onClick={expand}><Glyph name="arrow"/></button>}
    </div>
    {help && <div className="nh-tip">
      <button className="nh-plain" onClick={review}>Freigaben verwalten <Glyph name="arrow" size={16}/></button>
      <strong>{direct?'Direktantworten':access?'Rechte für diesen Workspace':'Individuelle Freigabe'}</strong>
      {direct ? <p>Du erhältst die Antwort hier in Nexus. Jede Nachricht steht für sich. Für Zugriffe auf freigegebene Inhalte oder Aktionen wechsle zum Plugin.</p> : <>
        {access && <p>{access.details}</p>}
        <p>Ziel in Nexus · <bdi>{workspace.name}</bdi> · <bdi>{workspace.id}</bdi> · Verbindung …{agent.id.slice(-6)}</p>
        <p>Die Projektliste findest du in Nexus unter „Workspaces“. Diese Freigabe gilt nur für das angezeigte Ziel.</p>
        <p>{capabilities.read ? 'In ChatGPT mit Nexus Main kannst du freigegebene Notizen auflisten und einzeln mit Versionsnummer lesen.' : 'Keine Notizen zum Lesen freigegeben.'}
          {' '}{capabilities.edit ? 'Bearbeiten ist nach Bestätigung möglich. Lies die Version vorher und danach.' : 'Bestehende Notizen lassen sich mit dieser Freigabe nicht bearbeiten.'}
          {capabilities.create && ' Neue Notizen darfst du erstellen.'}</p>
        <p>Welche Werkzeuge dein externer Chat anbietet, siehst du dort. Prüfe unter „+“ die Nexus-Main-Verbindung für denselben Workspace. Bei unklarem Ziel keine Änderung beauftragen.</p>
        <p>Nur mit „read_agent_messages“ und „reply_agent_message“ kannst du hier bereitgestellte Nachrichten in ChatGPT abrufen und beantworten lassen. Fehlen diese Werkzeuge, frage direkt in ChatGPT. Die Antwort bleibt dort.</p>
        {!available && <p>Direktantworten sind für diese Verbindung derzeit nicht aktiviert.</p>}
      </>}
      <p>Bis zu acht Nachrichten mit Antworten sind 24 Stunden lang sichtbar. Nach einem Serverneustart oder dem Trennen kann der Verlauf nicht mehr verfügbar sein.</p>
      {!!messages.length && <button className="nh-warn" disabled={sending} onClick={()=>{
        if (window.confirm('Verlauf und offene Nachrichten dieser Verbindung löschen? Bereits abgerufene Inhalte können in ChatGPT verbleiben.')) void update('clear')
      }}>Verlauf löschen</button>}
    </div>}
    {!direct && !confirmDirect && <><button className="nh-activity" aria-expanded={all} onClick={()=>{setAll(!all);setHelp(false)}}>
      <span className={'nh-pulse'+(busy?' checking':'')}/>
      <span><strong>{action ? labels[action.name] ?? 'Werkzeug ausgeführt' : history ? 'Noch keine Aktivität' : 'Aktivität wird geprüft'}</strong>
      <small>{action ? 'Letzte Aktion um '+clock(action.at) : 'Hier erscheinen bestätigte Aktionen des Agenten.'}</small></span>
      <span>{all?'Weniger':'Verlauf'} <Glyph name="arrow" size={15}/></span>
    </button>
    {all && <ol className="nh-timeline">
      {[...events].reverse().map((event,i)=><li key={i}><time>{clock(event.at)}</time> {labels[event.name]??'Werkzeug ausgeführt'}</li>)}
      {!events.length && <li>Noch keine Werkzeugaufrufe in den letzten 24 Stunden.</li>}
    </ol>}</>}
    <React.Fragment key={agent.id}><ChatReviews session={session} linked={linked} agent={agent} check={check}/></React.Fragment>
    <div className="nh-history" role="log" aria-label="Nachrichten" ref={scroll} onScroll={event=>{
      const list=event.currentTarget
      nearEnd.current=list.scrollHeight-list.clientHeight-list.scrollTop<35
      if (nearEnd.current) flagReply(false)
    }}>
      {!history && !hint && <div className="nh-wait" role="status"><progress aria-label="Nachrichten laden"/>Nachrichten werden geladen …</div>}
      {!messages.length && history && !confirmDirect && <div className="nh-empty">
        {trying ? <>
          <strong>In ChatGPT ausprobieren</strong>
          <div className="nh-handoff nh-example" key={starter}>
            <PluginPrompt daily={daily} text={starter} first/>
          </div>
          <button type="button" className="nh-try" onClick={()=>showExample(false)}>Zurück zu den Vorlagen</button>
        </> : <>
          <Glyph name="spark" size={28}/><strong>{direct?'Direkt in Nexus':'Mit ChatGPT starten'}</strong>
          <p>{direct?'Jede Nachricht steht für sich. Nur ihr Text wird gesendet.':'Nexus stellt deine Nachricht bereit. Eine Antwort hier braucht den Nachrichtenabruf in ChatGPT.'}</p>
          {!direct && starter && !draft && <button type="button" className="nh-try" onClick={()=>showExample(true)}>
            <Glyph name="spark" size={17}/>In ChatGPT ausprobieren<Glyph name="arrow" size={16}/>
          </button>}
          {shortcuts}
        </>}
      </div>}
      {messages.flatMap(m=>[
        <div key={m.id} className="nh-msg mine">
          <small>Du · {clock(m.at)} · {m.autoStatus?delivery[m.autoStatus]:m.reply?'Beantwortet':m.readAt?'Abgerufen':'Bereitgestellt'}</small>
          <div>{m.text}</div>
          {m.autoStatus==='failed' && <div className="nh-failed">
            <small>Keine Antwort erhalten. Es wird nichts automatisch erneut gesendet.</small>
            {direct && available && !isTimeMessage(m.text) && <button type="button" disabled={sending} onClick={()=>compose(m.text)}>Als Entwurf übernehmen</button>}
          </div>}
        </div>,
        m.reply && <div key={'reply'+m.id} className="nh-msg">
          <small>ChatGPT{m.autoStatus?' · Direkt':''} · {clock(m.repliedAt!)}</small><div>{m.reply}</div>
        </div>,
      ])}
    </div>
    {previewEnabled === true && focused && history && linked.runtime.chatPlanning && permitsPlanning({session,linked,workspace,agent}) &&
      <ChatTimeFinder session={session} linked={linked} workspace={workspace} agent={agent} direct={direct} mail={history}
        disabled={sending || full || confirmDirect || (direct && (!available || !!working))}
        send={transfer=>update('send',transfer)}/>}
    <div className="nh-compose">
      {newReply && <button className="nh-retrieve" onClick={jump}>Zu den neuesten Nachrichten ↓</button>}
      {hint && <div className="nh-alert" role="status">{hint} <button className="nh-plain" onClick={()=>void update()}>Neu laden</button></div>}
      {full && <p role="status">Acht Nachrichten sind offen. Warte auf eine Antwort oder leere den Verlauf unter „So funktioniert’s“.</p>}
      {awaiting>0 && !direct && !confirmDirect && <div className="nh-handoff" key={mostRecent?.id}>
        <strong>{awaiting===1?'Nachricht bereit':awaiting+' Nachrichten bereit'}</strong>
        <PluginPrompt text={mailPrompt} daily={daily}/>
      </div>}
      {templates && !confirmDirect && !!messages.length && shortcuts}
      <DirectControls daily={daily} direct={direct} available={available} confirm={confirmDirect}
        disabled={sending || !history} ask={askDirect} choose={choose}/>
      <form onSubmit={e=>{ e.preventDefault(); send() }}>
        {!!messages.length && <button type="button" className="nh-square" aria-label="Auftragsvorlagen" aria-expanded={templates} disabled={confirmDirect} onClick={()=>setTemplates(!templates)}><Glyph name={templates?'close':'add'}/></button>}
        <textarea rows={1} ref={box} aria-label="Anweisung an ChatGPT" maxLength={1200} placeholder="Nachricht …"
          value={draft} onFocus={()=>showExample(false)} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
        <button className="nh-send" aria-label="Nachricht senden" disabled={!canSend}><Glyph name={sending?'sync':'arrow'} size={21}/></button>
      </form>
      <small role="status">{draft.length>950 && draft.length+' / 1200 · '}{sending?'Warte auf Bestätigung …':confirmDirect?'Beim Aktivieren wird noch nichts gesendet.':direct ? working ? <span className="nh-progress"><i/>{delivery[working.autoStatus!]}</span> : 'Nur Nachrichtentext · Ohne Workspace-Zugriff' :read?read+' abgerufen · Antwort steht aus':awaiting?'Noch nicht abgerufen':messages.length?<>Verlauf bis zu 24 Stunden<span className="nh-key-hint"> · ⌘/Strg + Eingabe sendet</span></>:'Prüfe in ChatGPT zuerst, ob Nexus Main Nachrichten abrufen kann.'}</small>
    </div>
  </section>
}
