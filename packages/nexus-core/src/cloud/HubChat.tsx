import React, { useEffect, useRef, useState } from 'react'
import type { AgentMail, Connection } from './betaAccount'
import type { BetaSession, Linked } from './betaSession'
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
  drafts:Map<string,string>, agent:Connection, linked:Linked, session:BetaSession, check:()=>void, review:()=>void
  focused:boolean, expand:()=>void
}

export function HubChat({drafts,agent,linked,session,check,review,focused,expand}:Props) {
  const [history, setHistory] = useState<AgentMail>()
  const [draft,display] = useState(()=>drafts.get(agent.id)??'')
  const [copied, setCopied] = useState(false)
  const request = 'Rufe meine neuen Agentennachrichten über Nexus ab und antworte über Nexus. Prüfe meine Freigaben vor jeder Änderung.'
  const setDraft = (value:string) => {
    if (value) drafts.set(agent.id,value)
    else drafts.delete(agent.id)
    display(value)
  }
  const [hint,setHint] = useState('')
  const [sending,setSending] = useState(false)
  const [busy,setBusy] = useState(false)
  const [all,setAll] = useState(false)
  const [help,setHelp] = useState(false)
  const pending = useRef<{text:string,id:string}|undefined>(undefined)
  const generation = useRef(0)
  const scroll = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const tick = useRef(0)
  const latest = useRef(check)
  latest.current=check

  async function update(action: 'poll'|'send'|'clear' = 'poll') {
    if (linked.signal.aborted || document.hidden || (action==='poll' &&
        (tick.current || box.current?.closest('[hidden]')))) return
    const stamp = ++generation.current
    tick.current = stamp
    if (action !== 'poll') { setSending(true); setHint('') }
    setBusy(true)
    try {
      const { mail } = await session.native.connections({
        account:linked.auth.account, workspace:linked.workspace.id, connectionId:agent.id, conversation:action,
        ...(action==='send' ? { messageId:pending.current!.id, text:pending.current!.text } : {}),
      })
      if (stamp !== generation.current || linked.signal.aborted) return
      if (!mail || (action==='send' && !mail.messages.some(m=>m.id===pending.current?.id))) throw Error('unconfirmed')
      setHistory(mail)
      setHint('')
      if (action==='send') { setDraft(''); setCopied(false); pending.current=undefined }
      if (action==='clear') pending.current=undefined
    } catch {
      if (stamp !== generation.current || linked.signal.aborted) return
      setHistory(undefined)
      setHint(action==='send'?'Senden nicht bestätigt. Dein Text ist noch da. Prüfe die Verbindung und versuche es erneut.':
        'Der Verlauf ist gerade nicht erreichbar. Die Verbindung wird erneut geprüft.')
      latest.current()
    } finally {
      if (stamp===generation.current) { tick.current=0; setSending(false); setBusy(false) }
    }
  }
  useEffect(()=>{
    void update()
    const timer=window.setInterval(()=>void update(),5000)
    return ()=>{ window.clearInterval(timer); generation.current++; tick.current=0 }
  },[agent.id,linked])
  const messages = history?.messages ?? []
  const events = history?.events ?? []
  const mostRecent = messages[messages.length-1]
  const read = messages.filter(m=>m.readAt && !m.reply).length
  const awaiting = messages.filter(m=>!m.readAt).length
  const full = messages.length>=8 && !messages.some(m=>m.reply)
  useEffect(()=>{
    const list=scroll.current
    if (list) list.scrollTop=mostRecent ? list.scrollHeight : 0
  },[mostRecent?.id,messages.filter(m=>m.reply).length])
  const send = () => {
    const value=draft.trim()
    if (!value || sending || full || !history || linked.signal.aborted) return
    if (pending.current?.text!==value) pending.current={ text:value, id:crypto.randomUUID() }
    void update('send')
  }
  const action = events[events.length-1]
  const suggestions: {label:string,text:string,icon:'search'|'plan'|'note'|'spark'|'folder'}[]=[]
  if(agent.workspaceWide) {
    suggestions.push({label:'Projektstand zusammenfassen',icon:'search',text:'Fasse den Projektstand anhand von Aufgaben, Notizen und Terminen zusammen. Nenne Quellen, Blocker und die nächsten drei Schritte.'})
    suggestions.push({label:'Workspace aufräumen',icon:'folder',text:'Prüfe Ordner, Sammlungen und Canvases auf unklare Namen. Lege mir bis zu drei konkrete Umbenennungen zur Bestätigung vor.'})
  } else if(agent.scopes.includes('notes:read')){
    suggestions.push({label:'Notizen zusammenfassen',icon:'note',text:'Fasse meine freigegebenen Notizen zusammen und nenne die nächsten Schritte.'})
  }
  if(agent.scopes.includes('planning:propose')) suggestions.push({label:'Nächste Aufgabe planen',icon:'plan',text:'Schlage eine Aufgabe für den nächsten Schritt vor.'})
  if(agent.scopes.includes('notes:create')) suggestions.push({label:'Ergebnisse festhalten',icon:'note',text:'Erstelle eine Notiz mit den Ergebnissen unseres Gesprächs.'})
  if(!suggestions.length) suggestions.push({label:'Letzte Aktionen',icon:'spark',text:'Was hast du in diesem Workspace zuletzt erledigt?'})
  return <section className="nh-card nh-chat" aria-label="Agentenchat">
    <div className="nh-row">
      <h3><span className="nh-icon violet"><Glyph name="spark"/></span>ChatGPT</h3>
      <button className="nh-plain" onClick={()=>setHelp(!help)} aria-expanded={help}>So funktioniert’s</button>
      {!focused && <button className="nh-square" aria-label="Chat vergrößern" onClick={expand}><Glyph name="arrow"/></button>}
    </div>
    {help && <div className="nh-tip">
      <strong>{agent.workspaceWide?'Gesamter Workspace · auch neue Inhalte':'Individuelle Freigabe'}</strong>
      <p>Nur gesendete Nachrichten gehen an diesen Agenten. Bitte ChatGPT bei aktivem Nexus-Plugin, deine Agentennachrichten abzurufen und in Nexus zu beantworten. Eine Nachricht startet keinen ChatGPT-Lauf.</p>
      <p>Bis zu acht Nachrichten mit Antworten sind 24 Stunden lang sichtbar. Beim Neustart oder Trennen endet der Verlauf.</p>
      {!!messages.length && <button className="nh-warn" disabled={sending} onClick={()=>{
        if (window.confirm('Verlauf und offene Nachrichten dieser Verbindung löschen? Bereits abgerufene Inhalte können in ChatGPT verbleiben.')) void update('clear')
      }}>Verlauf löschen</button>}
    </div>}
    <button className="nh-activity" aria-expanded={all} onClick={()=>setAll(!all)}>
      <span className={'nh-pulse'+(busy?' checking':'')}/>
      <span><strong>{action ? labels[action.name] ?? 'Werkzeug ausgeführt' : history ? 'Noch keine Aktivität' : 'Aktivität wird geprüft'}</strong>
      <small>{action ? 'Letzte Aktion um '+clock(action.at) : 'Hier erscheinen bestätigte Aktionen des Agenten.'}</small></span>
      <span>{all?'Weniger':'Verlauf'} <Glyph name="arrow" size={15}/></span>
    </button>
    {all && <ol className="nh-timeline">
      {[...events].reverse().map((event,i)=><li key={i}><time>{clock(event.at)}</time> {labels[event.name]??'Werkzeug ausgeführt'}</li>)}
      {!events.length && <li>Noch keine Werkzeugaufrufe in den letzten 24 Stunden.</li>}
    </ol>}
    {!!agent.reviews?.length && <button className="nh-review" onClick={review}><Glyph name="plan"/>{agent.reviews.length} {agent.reviews.length===1?'Vorschlag':'Vorschläge'} prüfen <Glyph name="arrow"/></button>}
    <div className="nh-history" role="log" aria-label="Nachrichten" ref={scroll}>
      {!messages.length && history && <div className="nh-empty">
        <Glyph name="spark" size={28}/><strong>Wobei soll ich helfen?</strong>
        <p>{agent.workspaceWide?'Gesamter Workspace freigegeben. ':''}Wähle einen Entwurf oder schreibe selbst.</p>
        <div className="nh-prompts">{suggestions.slice(0,focused?4:2).map(({label,text,icon})=><button key={label} onClick={()=>{setDraft(text);box.current?.focus()}}>
          <Glyph name={icon} size={16}/>{label}
        </button>)}</div>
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
      {(hint || full) && <p role="status">{full?'Acht offene Nachrichten. Warte auf eine Antwort oder lösche den Verlauf.':hint}</p>}
      {awaiting>0 && <button className="nh-retrieve" onClick={async()=>{
        try { await navigator.clipboard.writeText(request); setCopied(true) }
        catch { setHint(request) }
      }}><Glyph name="copy" size={16}/>{copied?'In ChatGPT einfügen':'Abrufanweisung für ChatGPT kopieren'}</button>}
      <form onSubmit={e=>{ e.preventDefault(); send() }}>
        <textarea rows={2} ref={box} aria-label="Anweisung an ChatGPT" maxLength={1200} placeholder="Anweisung schreiben …"
          value={draft} disabled={sending} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
        <button className="nh-send" aria-label="Nachricht senden" disabled={!draft.trim()||sending||full||!history}><Glyph name={sending?'sync':'arrow'} size={21}/></button>
      </form>
      <small>{draft.length>950 && draft.length+' / 1200 · '}{awaiting?awaiting+' zum Abruf bereit. Bitte ChatGPT, deine Nexus-Nachrichten abzurufen.':read?read+' abgerufen. Antwort steht aus.':'Zum Abrufen das Nexus-Plugin in ChatGPT aufrufen · 24 Std. Verlauf'}</small>
    </div>
  </section>
}
