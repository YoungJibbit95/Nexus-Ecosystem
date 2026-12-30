import React, { useEffect, useRef, useState } from 'react'
import type { Connection } from './betaAccount'
import type { BetaSession, Linked } from './betaSession'
import { ChangePreview } from './WorkspaceGrant'
import { Glyph } from './CloudGuide'
type Props = {session:BetaSession,linked:Linked,agent:Connection,check:()=>void}
export function ChatReviews({session,linked,agent,check}:Props) {
  const [opened,show]=useState<string>()
  const [done,setDone]=useState<string[]>([])
  const [notice,setNotice]=useState('')
  const [busy,lock]=useState(false)
  const current=useRef(false)
  const submitting=useRef(false)
  const items=agent.reviews?.filter(item=>!done.includes(item.id)) ?? []
  const review=items[0]
  const expanded=!!review && review.id===opened
  useEffect(()=>{
    current.current=true
    return ()=>{current.current=false}
  },[])
  const decide=async (decision:'accept'|'dismiss')=>{
    if (!review || submitting.current || linked.signal.aborted || document.hidden) return
    submitting.current=true
    lock(true)
    setNotice('')
    try {
      await session.native.connections({ account:linked.auth.account,workspace:linked.workspace.id,
        connectionId:agent.id,requestId:review.id,decision })
      if (linked.signal.aborted) return
      if (decision==='accept') window.dispatchEvent(new Event('nexus-cloud-sync'))
      if (!current.current) return
      setDone(previous=>[...previous,review.id])
      setNotice(decision==='accept'?'Übernommen. Nexus gleicht die Änderung ab.':'Vorschlag abgelehnt.')
      show(undefined)
    } catch {
      if (current.current) setNotice('Entscheidung nicht bestätigt. Prüfe den aktuellen Vorschlag erneut.')
    } finally {
      submitting.current=false
      if (current.current && !linked.signal.aborted) { lock(false); check() }
    }
  }
  if (!review && !notice) return null
  return <section className="nh-decisions" aria-label="Vorschläge prüfen">
    {notice && <div role="status">{notice}<button className="nh-square" aria-label="Hinweis schließen" onClick={()=>setNotice('')}><Glyph name="close"/></button></div>}
    {review && <>
      <button className="nh-review" aria-expanded={expanded} onClick={()=>show(expanded?undefined:review.id)}>
        <Glyph name="plan"/>{items.length} {items.length===1?'Vorschlag':'Vorschläge'} prüfen <Glyph name="arrow" size={16}/>
      </button>
      {expanded && <div className="nh-proposal" key={review.id}>
        <small>{linked.workspace.name} · ChatGPT · …{agent.id.slice(-6)}</small>
        <ChangePreview summary={review.summary}/>
        <small>Erst mit deiner Bestätigung wird diese Änderung für alle Geräte übernommen.</small>
        <div className="nh-tools">
          <button disabled={busy} onClick={()=>void decide('dismiss')}>Ablehnen</button>
          <button className="nh-approve" disabled={busy} onClick={()=>void decide('accept')}><Glyph name="check"/>Übernehmen</button>
        </div>
      </div>}
    </>}
  </section>
}
