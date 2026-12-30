import React, { lazy, Suspense, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Glyph } from './CloudGuide'
import type { AgentMail } from './betaAccount'
import { timeDraft, timeTransfer, type ChatCapture, type ChatContext, type TimeDraft, type TimeTransfer } from './cerebriChat'
import { getSyncStatus, onSyncStatus } from './syncStatus'

const Finder=lazy(async()=>({default:(await import('../planning/cerebri/TimeFinder')).TimeFinder}))
type Props=ChatContext & {
  direct:boolean
  disabled:boolean
  mail:AgentMail
  send(transfer:TimeTransfer):Promise<boolean|undefined>
}

export function ChatTimeFinder(props:Props) {
  const {linked,direct,disabled,send}=props
  const source=linked.runtime.chatPlanning!
  const [capture,setCapture]=useState<ChatCapture>()
  const [draft,setDraft]=useState<TimeDraft>()
  const [error,setError]=useState(false)
  const live=useRef<ChatCapture | undefined>(undefined)
  const sync=useSyncExternalStore(onSyncStatus,getSyncStatus)
  function close(stale=false) {
    live.current=undefined
    setCapture(undefined)
    setDraft(undefined)
    setError(stale)
  }
  useLayoutEffect(()=>close(),[linked,props.session])
  useLayoutEffect(()=>{
    if (!capture) return
    live.current=capture
    const invalidate=()=>close(true)
    const check=()=>{
      if (!capture.current(true) || (draft && Date.now()>=draft.until)) invalidate()
    }
    const off=capture.subscribe(check)
    linked.signal.addEventListener('abort',invalidate)
    window.addEventListener('storage',check)
    const until=Math.min(draft?.until ?? Infinity,linked.auth.expiresAt,Date.parse(props.agent.expiresAt),
      (sync.lastSync ?? 0)+60_000)
    const timer=window.setTimeout(invalidate,Math.max(0,until-Date.now()))
    check()
    return ()=>{
      live.current=undefined
      off()
      window.clearTimeout(timer)
      window.removeEventListener('storage',check)
      linked.signal.removeEventListener('abort',invalidate)
    }
  },[capture,draft,linked,props.agent.expiresAt,sync.lastSync])
  const ready=source.ready(props)
  const blocked=disabled || !ready
  const toggle=()=>{
    if (capture) return close()
    const next=source.open(props)
    setError(!next)
    setCapture(next)
  }
  async function submit() {
    if (!capture || !draft || blocked) return
    const transfer=timeTransfer(props,capture,()=>live.current===capture,draft,direct,props.mail)
    if (!transfer) return close(true)
    const sent=await send(transfer)
    if (live.current===capture) close(!sent)
  }
  return <section className="nh-time" data-open={!!capture}>
    <button type="button" className="nh-plain" aria-expanded={!!capture} onClick={toggle} disabled={!capture && blocked}>
      <Glyph name={capture?'close':'plan'} size={17}/>{capture?'Zeitsuche schließen':'Zeit mit Cerebri finden'}
    </button>
    {error ? <small role="status">Die Planung oder Freigabe ist nicht mehr aktuell. Prüfe den Abgleich und suche erneut.</small>
      : !ready && !capture && <small role="status">Für die Zeitsuche muss der Workspace vollständig synchronisiert sein.</small>}
    {capture && (draft ? <div className="nh-time-draft">
      <strong>Entwurf für ChatGPT · {direct?'Direkt':'Plugin'}</strong>
      <p>{draft.text}</p>
      <button type="button" disabled={blocked} onClick={submit}>{direct?'Direkt an ChatGPT senden':'Für ChatGPT im Plugin bereitstellen'}</button>
      <button type="button" onClick={()=>close()}>Verwerfen</button>
    </div> : <Suspense fallback={<small role="status">Lokale Zeitsuche wird geladen …</small>}>
      <small>Du prüfst den Entwurf vor dem Senden. Er enthält bis zu drei Zeiten, Dauer, Zeitzone und Suchstatus.</small>
      <Finder tasks={capture.tasks} planning={capture.planning} disabled={disabled}
        onShare={solution=>{
          if (live.current!==capture) return
          const next=capture.current() && timeDraft(solution)
          if (!next) return close(true)
          setDraft(next)
        }}/>
    </Suspense>)}
  </section>
}
