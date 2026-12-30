import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { workspaceAccess, type Connection, type NoteLabel } from './betaAccount'
import { localRoute, type Destination } from './localNavigation'
import { Glyph } from './CloudGuide'
import { followChanges, followUntil, onFollowChange } from './syncCadence'

export function LiveSync() {
  const end = useSyncExternalStore(onFollowChange, followUntil)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!end) return
    const update = () => { setNow(Date.now()); if (Date.now() >= end) followChanges(false) }
    update()
    const timer = window.setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [end])
  const active = end > now
  const remaining = Math.max(0, Math.ceil((end-now)/1000))
  return <section className="nxb-live">
    <div><h3>Schnellabgleich</h3>
      <small>{active ? 'Noch ' + Math.floor(remaining/60) + ':' + String(remaining%60).padStart(2,'0') +
        ' Min. · Nur im Vordergrund' : 'Zehn Minuten lang etwa alle vier Sekunden nach Änderungen suchen.'}</small></div>
    <button aria-pressed={active} onClick={() => followChanges(!active)}>
      <Glyph name="sync"/>{active ? 'Stoppen' : 'Starten'}
    </button>
  </section>
}

export function Activity({ connections, notes, open }: {
  connections: Connection[], notes: NoteLabel[], open: (target:Destination) => void
}) {
  const [hint, setHint] = useState('')
  const [query, setQuery] = useState('')
  const areas = [
    ['tasks', 'Aufgaben'], ['reminders', 'Erinnerungen'], ['calendar', 'Kalender'],
  ] as const
  const groups = connections.filter(c=>c.status==='connected' && Date.parse(c.expiresAt)>Date.now()).flatMap(c=>{
    const access=c.workspaceWide ? workspaceAccess(c.scopes) : undefined
    if (access && !access.valid) return []
    const planning=c.scopes.includes('planning:propose')
    const prompts=[
      access && 'Erstelle eine Übersicht über den Workspace. Gleiche die aktuellen Aufgaben mit Terminen und Notizen ab und belege offene Punkte mit Titeln und Daten.',
      access?.canChange && 'Finde unklare Namen für Ordner, Sammlungen und Canvases. Lege mir Umbenennungen zur Prüfung in Nexus vor.',
      c.scopes.includes('notes:read') && 'Fasse meine freigegebenen Nexus-Notizen zusammen. Nenne pro Entscheidung und offener Frage den Notiztitel.',
      c.scopes.includes('notes:write') && 'Lies zuerst die aktuelle Version meiner freigegebenen Notiz. Zeig mir eine kürzere Fassung und warte vor dem Ändern auf mein Okay.',
      c.scopes.includes('notes:create') && 'Erstelle in Nexus eine neue Notiz mit dem Titel „Gesprächsprotokoll“ und den vereinbarten nächsten Schritten aus diesem Chat.',
      planning && 'Schlage in Nexus für die nächsten Schritte einzelne Aufgaben vor. Prüfe nach meiner Freigabe den Status, bevor du Teilaufgaben vorschlägst.',
    ].filter((text):text is string=>typeof text==='string')
    return prompts.length ? [{id:c.id, label:access?'Workspace · '+access.summary:'Individuelle Freigabe',prompts,planning}] : []
  })
  return <>
    <LiveSync/>
    {!!groups.length && <details><summary>Beispiele für deine Freigaben</summary>
      <small>Tippe auf ein Beispiel, um den Auftrag für ChatGPT zu kopieren.</small>
      {groups.map(group=><div key={group.id}>
        {groups.length>1 && <small><strong>…{group.id.slice(-6)} · {group.label}</strong></small>}
        {group.prompts.map(text => <button className="nxb-example" key={text} onClick={async () => {
          try { await navigator.clipboard.writeText(text); setHint('Auftrag kopiert.') }
          catch { setHint('Kopieren nicht möglich. Markiere den Auftrag manuell.') }
        }}><Glyph name="copy"/>{text}</button>)}
      </div>)}
      <small role="status">{hint}</small>
    </details>}
    {groups.some(group=>group.planning) && <div className="nxb-row">{areas.map(([view, label]) => localRoute(view) &&
      <button key={view} onClick={() => open({ view })}>{label} <Glyph name="arrow"/></button>)}</div>}
    <details><summary>Notiz im Workspace finden</summary>
      <small>Tippe auf einen Titel, um die Notiz hier zu öffnen. Die Suche bleibt auf diesem Gerät.</small>
      <input type="search" aria-label="Lokale Notizen suchen" value={query} placeholder="Titel eingeben" onChange={e => setQuery(e.target.value)}/>
      {notes.filter(n => n.title && n.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0,5).map(n =>
        <button className="nxb-example" key={n.id} onClick={() => open({ view:'notes', id:n.id, title:n.title })}>
          <Glyph name="arrow"/><span>{n.title} <small>…{n.id.slice(-6)}</small></span></button>)}
      <button onClick={() => open({ query })}>In Spotlight suchen <Glyph name="arrow"/></button>
    </details>
  </>
}
