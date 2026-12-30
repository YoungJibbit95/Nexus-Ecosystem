import React, { useEffect, useRef, useState } from 'react'
import { workspaceAccess, type AgentMail, type Connection } from './betaAccount'
import type { BetaSession, Linked } from './betaSession'
import { ChatReviews } from './ChatReviews'
import { preparePost, acknowledge, mailStatus, type Drafts } from './agentPost'
import { Glyph } from './CloudGuide'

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
  daily:boolean, focused:boolean, expand:()=>void
}

export function HubChat({drafts,agent,linked,session,check,review,daily,focused,expand}:Props) {
  const [history, setHistory] = useState<AgentMail>()
  const [draft,display] = useState(()=>drafts.get(agent.id)?.text??'')
  const [copied, setCopied] = useState(false)
  const request = 'Rufe meine neuen Agentennachrichten über Nexus ab und antworte über Nexus. Prüfe meine Freigaben vor jeder Änderung.'
  const setDraft = (value:string) => {
    const saved=drafts.get(agent.id)
    if (value || saved?.pending) drafts.set(agent.id,{...saved,text:value})
    else drafts.delete(agent.id)
    display(value)
  }
  const [hint,setHint] = useState('')
  const [sending,setSending] = useState(false)
  const [busy,setBusy] = useState(false)
  const [all,setAll] = useState(false)
  const [help,setHelp] = useState(false)
  const [templates,setTemplates]=useState(false)
  const [manual,setManual]=useState(false)
  const [newReply,flagReply]=useState(false)
  const nearEnd=useRef(true)
  const posting=useRef(false)
  const generation = useRef(0)
  const scroll = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const tick = useRef(0)
  const latest = useRef(check)
  latest.current=check

  async function update(action: 'poll'|'send'|'clear' = 'poll') {
    if (linked.signal.aborted || document.hidden || posting.current ||
        (action==='poll' && (tick.current || !box.current?.getClientRects().length))) return
    const post=action==='send' ? preparePost(drafts,agent.id) : undefined
    if (action==='send' && !post) { setHint('Bitte prüfe deine Nachricht auf ungültige Zeichen.'); return }
    const stamp = ++generation.current
    tick.current = stamp
    if (action !== 'poll') { posting.current=true; setSending(true); setHint('') }
    setBusy(true)
    try {
      const { mail } = await session.native.connections({
        account:linked.auth.account, workspace:linked.workspace.id, connectionId:agent.id, conversation:action,
        ...(post ? { messageId:post.id, text:post.text } : {}),
      })
      if (stamp !== generation.current || linked.signal.aborted) return
      if (!mail || (post && !mail.messages.some(m=>m.id===post.id && m.text===post.text))) throw Error('unconfirmed')
      if (acknowledge(drafts,agent.id,mail)) {
        display(drafts.get(agent.id)?.text??'')
        setCopied(false)
        setManual(false)
        nearEnd.current=true
      }
      if (action==='clear') {
        const saved=drafts.get(agent.id)
        if (saved) delete saved.pending
      }
      setHistory(mail)
      setHint('')
    } catch {
      if (stamp !== generation.current || linked.signal.aborted) return
      setHistory(undefined)
      setHint(action==='send'?'Senden noch nicht bestätigt. Nexus prüft den Eingang. Dein Entwurf bleibt erhalten.':
        'Verlauf nicht erreichbar. Deine Eingabe bleibt erhalten.')
      latest.current()
    } finally {
      if (stamp===generation.current) { tick.current=0; posting.current=false; setSending(false); setBusy(false) }
    }
  }
  useEffect(()=>{
    // A compact overview hides the chat. Start immediately on reveal instead of
    // waiting for an interval or polling an invisible tab.
    const watch=window.matchMedia('(max-width:850px)')
    const resume=()=>void update()
    const frame=requestAnimationFrame(resume)
    const timer=window.setInterval(resume,5000)
    watch.addEventListener('change',resume)
    return ()=>{ cancelAnimationFrame(frame); window.clearInterval(timer); watch.removeEventListener('change',resume) }
  },[agent.id,linked,focused])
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
  const send = () => {
    if (draft.trim() && !sending && !full && history && !linked.signal.aborted) void update('send')
  }
  const action = events[events.length-1]
  const access=agent.workspaceWide ? workspaceAccess(agent.scopes) : undefined
  const suggestions: {label:string,text:string,icon:'search'|'plan'|'note'|'spark'|'folder'}[]=[]
  if(access?.valid) {
    suggestions.push({label:'Projektstand zusammenfassen',icon:'search',text:'Fasse den Projektstand anhand von Aufgaben, Notizen und Terminen zusammen. Nenne Quellen, Blocker und die nächsten drei Schritte.'})
    if (access.canChange) suggestions.push({label:'Workspace aufräumen',icon:'folder',text:'Prüfe Ordner, Sammlungen und Canvases auf unklare Namen. Lege mir bis zu drei konkrete Umbenennungen zur Bestätigung vor.'})
  } else if(agent.scopes.includes('notes:read')){
    suggestions.push({label:'Notizen zusammenfassen',icon:'note',text:'Fasse meine freigegebenen Notizen zusammen und nenne die nächsten Schritte.'})
  }
  if(access && !access.canChange && agent.scopes.includes('notes:write')) suggestions.push({label:'Notiz überarbeiten',icon:'note',text:'Lies die aktuelle Notiz und schlage mir eine kürzere Fassung vor. Warte vor dem Bearbeiten auf meine Bestätigung.'})
  if(agent.scopes.includes('planning:propose')) suggestions.push({label:'Nächste Aufgabe planen',icon:'plan',text:'Schlage eine Aufgabe für den nächsten Schritt vor.'})
  if(agent.scopes.includes('notes:create')) suggestions.push({label:'Ergebnisse festhalten',icon:'note',text:'Erstelle eine Notiz mit den Ergebnissen unseres Gesprächs.'})
  if(!suggestions.length) suggestions.push({label:'Letzte Aktionen',icon:'spark',text:'Was hast du in diesem Workspace zuletzt erledigt?'})
  const compose=(text:string)=>{
    if (draft.trim() && !window.confirm('Deinen Entwurf durch diese Vorlage ersetzen?')) return
    setTemplates(false)
    setDraft(text)
    box.current?.focus()
  }
  const shortcuts=<div className="nh-prompts">{suggestions.slice(0,focused?4:2).map(({label,text,icon})=><button key={label} onClick={()=>compose(text)}>
    <Glyph name={icon} size={16}/>{label}
  </button>)}</div>
  return <section className="nh-card nh-chat" aria-label="Agentenchat">
    <div className="nh-row nh-chat-title">
      <span className="nh-icon violet"><Glyph name="spark"/></span>
      <div><h3>ChatGPT</h3><small>{access?'Gesamter Workspace · '+access.summary:'Individuelle Freigabe'}</small></div>
      <button className="nh-square" aria-label="So funktioniert’s" title="So funktioniert’s" onClick={()=>{setHelp(!help);setAll(false)}} aria-expanded={help}><Glyph name="help"/></button>
      {!focused && <button className="nh-square" aria-label="Chat vergrößern" onClick={expand}><Glyph name="arrow"/></button>}
    </div>
    {help && <div className="nh-tip">
      <button className="nh-plain" onClick={review}>Freigaben verwalten <Glyph name="arrow" size={16}/></button>
      <strong>{access?'Rechte für diesen Workspace':'Individuelle Freigabe'}</strong>
      {access && <p>{access.details}</p>}
      <p>Nur gesendete Nachrichten gehen an diesen Agenten. Bitte ChatGPT bei aktivem Nexus-Plugin, deine Agentennachrichten abzurufen und in Nexus zu beantworten. Eine Nachricht startet keinen ChatGPT-Lauf.</p>
      <p>Bis zu acht Nachrichten mit Antworten sind 24 Stunden lang sichtbar. Nach einem Serverneustart oder dem Trennen kann der Verlauf nicht mehr verfügbar sein.</p>
      {!!messages.length && <button className="nh-warn" disabled={sending} onClick={()=>{
        if (window.confirm('Verlauf und offene Nachrichten dieser Verbindung löschen? Bereits abgerufene Inhalte können in ChatGPT verbleiben.')) void update('clear')
      }}>Verlauf löschen</button>}
    </div>}
    <button className="nh-activity" aria-expanded={all} onClick={()=>{setAll(!all);setHelp(false)}}>
      <span className={'nh-pulse'+(busy?' checking':'')}/>
      <span><strong>{action ? labels[action.name] ?? 'Werkzeug ausgeführt' : history ? 'Noch keine Aktivität' : 'Aktivität wird geprüft'}</strong>
      <small>{action ? 'Letzte Aktion um '+clock(action.at) : 'Hier erscheinen bestätigte Aktionen des Agenten.'}</small></span>
      <span>{all?'Weniger':'Verlauf'} <Glyph name="arrow" size={15}/></span>
    </button>
    {all && <ol className="nh-timeline">
      {[...events].reverse().map((event,i)=><li key={i}><time>{clock(event.at)}</time> {labels[event.name]??'Werkzeug ausgeführt'}</li>)}
      {!events.length && <li>Noch keine Werkzeugaufrufe in den letzten 24 Stunden.</li>}
    </ol>}
    <ChatReviews session={session} linked={linked} agent={agent} check={check}/>
    <div className="nh-history" role="log" aria-label="Nachrichten" ref={scroll} onScroll={event=>{
      const list=event.currentTarget
      nearEnd.current=list.scrollHeight-list.clientHeight-list.scrollTop<35
      if (nearEnd.current) flagReply(false)
    }}>
      {!history && !hint && <div className="nh-wait" role="status"><progress aria-label="Nachrichten laden"/>Nachrichten werden geladen …</div>}
      {!messages.length && history && <div className="nh-empty">
        <Glyph name="spark" size={28}/><strong>Wobei soll ich helfen?</strong>
        <p>Wähle einen Entwurf oder schreibe selbst.</p>
        {shortcuts}
      </div>}
      {messages.flatMap(m=>[
        <div key={m.id} className="nh-msg mine">
          <small>Du · {clock(m.at)} · {m.reply?'Beantwortet':m.readAt?'Abgerufen':'Bereitgestellt'}</small>
          <div>{m.text}</div>
        </div>,
        m.reply && <div key={'reply'+m.id} className="nh-msg">
          <small>ChatGPT · {clock(m.repliedAt!)}</small><div>{m.reply}</div>
        </div>,
      ])}
    </div>
    <div className="nh-compose">
      {newReply && <button className="nh-retrieve" onClick={jump}>Zu den neuesten Nachrichten ↓</button>}
      {hint && <div className="nh-alert" role="status">{hint} <button className="nh-plain" onClick={()=>void update()}>Neu laden</button></div>}
      {full && <p role="status">Acht Nachrichten sind offen. Bitte ChatGPT um eine Antwort oder leere den Verlauf unter „So funktioniert’s“.</p>}
      {awaiting>0 && <div className="nh-handoff">
        <strong>{awaiting===1?'Nachricht bereit':awaiting+' Nachrichten bereit'}</strong>
        <span>Bitte ChatGPT mit dem Nexus-Plugin, deine Nachrichten abzurufen und hier zu antworten.</span>
        <div>
          <button onClick={async()=>{
            try { await navigator.clipboard.writeText(request); setCopied(true); setManual(false) }
            catch { setManual(true) }
          }}><Glyph name={copied?'check':'copy'} size={15}/>{copied?'Kopiert':'Auftrag kopieren'}</button>
          {daily && <a target="_blank" rel="noopener noreferrer" href="https://chatgpt.com/">ChatGPT öffnen <Glyph name="arrow" size={15}/></a>}
        </div>
        {manual && <p role="status">Zum Kopieren markieren <bdi>{request}</bdi></p>}
      </div>}
      {templates && !!messages.length && shortcuts}
      <form onSubmit={e=>{ e.preventDefault(); send() }}>
        {!!messages.length && <button type="button" className="nh-square" aria-label="Auftragsvorlagen" aria-expanded={templates} onClick={()=>setTemplates(!templates)}><Glyph name={templates?'close':'add'}/></button>}
        <textarea rows={1} ref={box} aria-label="Anweisung an ChatGPT" maxLength={1200} placeholder="Nachricht …"
          value={draft} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
        <button className="nh-send" aria-label="Nachricht senden" disabled={!draft.trim()||sending||full||!history}><Glyph name={sending?'sync':'arrow'} size={21}/></button>
      </form>
      <small role="status">{draft.length>950 && draft.length+' / 1200 · '}{sending?'Warte auf Bestätigung …':read?read+' abgerufen · Antwort steht aus':awaiting?'Noch nicht abgerufen':messages.length?<>Verlauf bis zu 24 Stunden<span className="nh-key-hint"> · ⌘/Strg + Eingabe sendet</span></>:'Nach dem Senden in ChatGPT über Nexus abrufen.'}</small>
    </div>
  </section>
}
