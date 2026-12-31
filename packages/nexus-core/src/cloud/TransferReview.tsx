import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getSyncConflict, getSyncStatus, requestSyncNow, onSyncStatus, type SyncStatus } from './syncStatus'
import { Glyph } from './CloudGuide'

export function useRetrySeconds(sync:SyncStatus) {
  const until = sync.nextAttemptAt ?? 0
  const [, refresh] = useState(0)
  const left = Math.max(0, Math.ceil((until - Date.now()) / 1000))
  useEffect(() => {
    if (!left) return
    const id = window.setTimeout(() => refresh(n => n + 1), Math.max(1,until - Date.now() - (left - 1) * 1000))
    return () => clearTimeout(id)
  }, [until,left])
  return left
}

export function SyncNow() {
  const sync = useSyncExternalStore(onSyncStatus, getSyncStatus)
  const seconds = useRetrySeconds(sync)
  const [refused, setRefused] = useState<SyncStatus>()
  const inactive = sync.state==='idle' || (sync.pauseReason && sync.pauseReason!=='storage')
  if (inactive || refused===sync) return <small role="status">{
    sync.pauseReason==='update' ? 'Aktualisiere Nexus und öffne den Workspace erneut.' :
    sync.pauseReason==='account' ? 'Prüfe deine Anmeldung und die Gerätefreigabe. Öffne den Workspace erneut.' :
    sync.pauseReason==='recovery' ? 'Sichere lokale Änderungen und wähle „Cloud neu einlesen“.' :
    'Abgleich nicht verfügbar. Öffne den Workspace erneut und prüfe die Verbindung.'
  }</small>
  const active = sync.state === 'working'
  return <button type="button" disabled={active || !!seconds || sync.state==='offline'} onClick={()=>{
    if (!requestSyncNow(sync)) setRefused(sync)
  }}><Glyph name="sync"/>{active ? 'Abgleich läuft' : seconds ? 'Warten · '+seconds+' s' :
    'Jetzt abgleichen'}</button>
}

type Choice = 'local' | 'remote'
type Entry = NonNullable<ReturnType<typeof getSyncConflict>>

export function ConflictReview({sync, locked}:{sync:SyncStatus, locked:boolean}) {
  const [choice, setChoice] = useState<{entry:Entry, side:Choice}>()
  // Polling temporarily withdraws all actions. Keep a pending choice disabled
  // until the same live conflict is available again, never across replacements.
  const entry = sync.state === 'working' ? choice?.entry : getSyncConflict()
  const [sent, setSent] = useState<Entry>()
  const first = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const selected = choice?.entry === entry ? choice?.side : undefined
  const disabled = locked || !entry || sent === entry || sync.state !== 'conflict'
  useEffect(() => {
    if (choice && choice.entry !== entry) setChoice(undefined)
    if (sent && sent !== entry) setSent(undefined)
  },[choice,sent,entry])
  useEffect(() => {
    if (selected) cancel.current?.focus({preventScroll:true})
  },[selected])

  function submit() {
    if (!selected || !entry || disabled || getSyncConflict() !== entry || getSyncStatus() !== sync ||
        (sync.nextAttemptAt ?? 0) > Date.now()) return
    setSent(entry)
    setChoice(undefined)
    if (selected === 'local') entry.keepLocal()
    else entry.takeRemote()
  }

  return <section className="nxb-review" aria-label="Konflikt lösen">
    <strong>{sync.conflicts === 1 ? '1 offener Konflikt' : sync.conflicts+' offene Konflikte'}</strong>
    {entry ? <>
      <bdi>{entry.title}</bdi>
      {selected ? <div role="group" aria-label="Auswahl bestätigen">
        <p>{selected === 'local' ?
          'Die lokale Fassung gilt künftig auch in der Cloud. Eine lokale Löschung wird dabei übernommen.' :
          'Die Cloud-Fassung ersetzt deine lokale Änderung. Wurde der Eintrag in der Cloud gelöscht, wird er auch hier entfernt.'}</p>
        <div className="nxb-review-buttons">
          <button type="button" ref={cancel} onClick={()=>{
            setChoice(undefined)
            requestAnimationFrame(()=>first.current?.focus({preventScroll:true}))
          }}>Abbrechen</button>
          <button type="button" className="nxb-primary" disabled={disabled} onClick={submit}>
            {selected === 'local' ? 'Lokal bestätigen' : 'Cloud bestätigen'}
          </button>
        </div>
      </div> : <>
        <small>{sent === entry ? 'Auswahl wird geprüft.' : 'Welche Fassung soll für alle Geräte gelten? Entscheide für diesen Eintrag.'}</small>
        <div className="nxb-review-buttons">
          <button type="button" ref={first} disabled={disabled} onClick={()=>setChoice({entry,side:'local'})}>Lokal behalten</button>
          <button type="button" disabled={disabled} onClick={()=>setChoice({entry,side:'remote'})}>Cloud übernehmen</button>
        </div>
      </>}
    </> : <small>Die Auswahl wird verfügbar, sobald Nexus beide Fassungen geprüft hat.</small>}
  </section>
}
