import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { workspaceAccess, type Connection, type NoteLabel, type Workspace } from './betaAccount'
import { localRoute, type Destination } from './localNavigation'
import { Glyph } from './CloudGuide'
import { followChanges, followUntil, onFollowChange } from './syncCadence'
import { getSyncStatus, onSyncStatus, type SyncStatus } from './syncStatus'
import { WorkspaceId } from './WorkspaceId'
import { transferGroups } from './transferUi'
import './TransferOverview.css'

const digits = new Intl.NumberFormat('de-DE')
const stamp = new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short'})
const known = (value?: number): value is number => Number.isSafeInteger(value) && value! >= 0
const count = (value?: number) => known(value) ? digits.format(value) : '–'

export function transferState(sync: SyncStatus, workspace?: Workspace) {
  const { state, sequence, highWater, remoteCount, pending, more, waiting, conflicts, blocked, quotaFull } = sync
  const partial = more || (known(sequence) && known(highWater) && sequence < highWater)
  const confirmed = known(remoteCount) && !partial
  const empty = confirmed && remoteCount === 0
  const done = state === 'ready' && (!workspace || confirmed) && !partial && !pending && !blocked && !quotaFull && !waiting && !conflicts
  const listed = workspace?.changeCount
  const title = state === 'offline' ? 'Du bist offline'
    : state === 'retrying' ? 'Verbindung unterbrochen'
    : state === 'conflict' ? 'Beide Fassungen prüfen'
    : quotaFull ? 'Upload pausiert'
    : blocked ? 'Einträge bleiben lokal'
    : state === 'paused' ? 'Abgleich pausiert'
    : partial ? 'Cloud-Inhalte werden geladen'
    : state === 'waiting' ? 'Einträge werden zugeordnet'
    : done && empty ? 'Dieser Cloud-Workspace ist leer'
    : done ? 'Auf dem neuesten Stand'
    : pending ? 'Lokale Änderungen werden übertragen'
    : !confirmed ? 'Cloud-Stand wird geprüft' : 'Abgleich läuft'
  const description = state === 'offline' || state === 'retrying'
    ? 'Deine lokalen Inhalte bleiben auf diesem Gerät. Nexus versucht es automatisch wieder.'
    : state === 'conflict' ? 'Wähle im Abgleich für jeden Konflikt die passende Fassung.'
    : quotaFull ? 'Das Cloud-Limit ist erreicht. Änderungen bleiben lokal vorgemerkt. Downloads sind weiterhin möglich.'
    : blocked ? 'Prüfe im Abgleich, welche Einträge noch nicht übertragen werden können.'
    : state === 'paused' ? 'Prüfe die Verbindung, die Gerätefreigabe und den lokalen Speicher.'
    : partial ? 'Der Import ist noch nicht abgeschlossen. Weitere Einträge können hinzukommen.'
    : state === 'waiting' ? 'Nexus wartet auf zugehörige Einträge. Du kannst im Workspace weiterarbeiten.'
    : done && empty ? 'Es sind keine aktiven Einträge in der Cloud. Vergleiche die Workspace-ID mit dem Ausgangsgerät und prüfe dort den letzten Upload.'
    : done ? 'Öffne auf deinen anderen Geräten den Workspace mit derselben ID und demselben Konto.'
    : pending ? 'Du kannst weiterarbeiten. Nexus überträgt die ausstehenden Änderungen im Hintergrund.'
    : !confirmed && known(listed) && listed > 0
      ? 'Beim Öffnen waren Änderungen in der Cloud gemeldet. Der erste Abruf steht noch aus.'
    : !confirmed && listed === 0
      ? 'Bei der Auswahl waren noch keine Änderungen gemeldet. Nexus prüft den aktuellen Stand.'
    : 'Nexus prüft den Stand auf beiden Seiten. Du kannst im Workspace weiterarbeiten.'
  return { title, description, done, empty, partial, confirmed }
}

const areas = new Map([
  ['note','Notiz'], ['task','Aufgabe'], ['event','Termin'], ['reminder','Erinnerung'],
  ['canvas','Canvas'], ['folder','Ordner'], ['code','Code'], ['collection','Sammlung'],
  ['block','Zeitblock'], ['availability','Verfügbarkeit'], ['reminderOccurrence','Wiederholung'],
])

function BlockedRecords({sync}: {sync: SyncStatus}) {
  const [limit, setLimit] = useState(5)
  const records = React.useMemo(() => {
    const rows = sync.blockedRecords ?? []
    return rows.filter(row => row.reason === 'id').concat(rows.filter(row => row.reason !== 'id'))
  }, [sync.blockedRecords])
  if (!sync.blocked) return null
  return <details className="nxb-obstacles">
    <summary>Blockierte Einträge prüfen ({count(sync.blocked)})</summary>
    <small>Prüfe die Einträge auf diesem Gerät. Nach der Korrektur werden sie beim nächsten Abgleich erneut geprüft.</small>
    {!!records.length && <ul>
      {records.slice(0,limit).map(({kind,reason,position},i) => <li key={i}>
        <strong>{areas.get(kind) ?? 'Eintrag'}{known(position) && position > 0 ? ' · Position ' + count(position) : ''}</strong>
        <span>{reason === 'id' ? 'Fehlende oder ungültige ID' : reason === 'size' ? 'Größer als 32 KiB' : 'Datenformat prüfen'}</span>
      </li>)}
    </ul>}
    {records.length > limit && <button type="button" onClick={() => setLimit(n => n + 10)}>Weitere anzeigen</button>}
  </details>
}

function RetryUpload() {
  const [requested, setRequested] = useState(false)
  useEffect(() => {
    if (!requested) return
    const timeout = window.setTimeout(() => setRequested(false),5000)
    return () => clearTimeout(timeout)
  }, [requested])
  return <div className="nxb-upload-retry">
    <small>Wenn wieder Speicher verfügbar ist, kannst du den Upload erneut anstoßen.</small>
    <button type="button" disabled={requested} onClick={() => {
      setRequested(true)
      window.dispatchEvent(new Event('nexus-cloud-retry-upload'))
    }}><Glyph name="sync"/>{requested ? 'Upload angefordert' : 'Upload erneut versuchen'}</button>
  </div>
}

export function TransferOverview({ workspace, sync, first = false }: {workspace: Workspace, sync: SyncStatus, first?: boolean}) {
  const {title,description,partial,confirmed,empty,done} = transferState(sync,workspace)
  const {state,sequence,highWater,lastUpload} = sync
  const groups = transferGroups(sync)
  const moving = state === 'working' || state === 'pending'
  const measured = known(sequence) && known(highWater) && highWater > 0 && sequence < highWater
  const observed = known(sync.remoteCount) || known(sync.downloaded) || known(sync.uploaded)
  const uploadDate = known(lastUpload) && Number.isFinite(new Date(lastUpload).getTime()) ? new Date(lastUpload) : undefined
  return <section className="nxb-transfer-overview" aria-label="Transferübersicht" data-first={first}
    data-tone={done && !empty ? 'done' : moving || state === 'idle' ? 'busy' : 'attention'}>
    <header>
      <span title={workspace.name}><Glyph name="cloud"/><bdi>{workspace.name}</bdi></span>
      <WorkspaceId id={workspace.id}/>
    </header>
    {!first && <div role="status" className="nxb-transfer-headline">
      <h3>{title}</h3>
      {(!done || empty) && <small>{description}</small>}
    </div>}
    {measured && <div className="nxb-transfer-progress">
      <small>{count(sequence)} von {count(highWater)} Änderungen verarbeitet</small>
      <progress aria-label="Verarbeitete Änderungen" max={highWater} value={sequence}/>
    </div>}
    {moving && !measured && <div className="nxb-indefinite" role="progressbar" aria-label="Abgleich läuft"><span/></div>}
    <dl className="nxb-cloud-stamp">
      <div><dt>{partial ? 'Bisher erfasste Einträge' : 'Cloud-Einträge'}</dt>
        <dd>{known(sync.remoteCount) ? count(sync.remoteCount) : 'Unbekannt'}</dd>
      </div>
      <div><dt>Letzter Upload hier</dt>
        <dd>{uploadDate ? <time dateTime={uploadDate.toISOString()}>{stamp.format(uploadDate)}</time> : 'Nicht bestätigt'}</dd>
      </div>
    </dl>
    {groups.length > 0 && <details className="nxb-transfer-groups">
      <summary>Cloud-Einträge nach Typ</summary>
      <dl>{groups.map(({kind,label,value}) => <div key={kind}>
        <dt>{label}</dt><dd>{count(value)}</dd>
      </div>)}</dl>
      {groups.some(row => row.kind==='reminderOccurrence') &&
        <small>Der Status einer Erinnerung zählt separat. Er ist keine zusätzliche Erinnerung.</small>}
    </details>}
    <small>Änderungen seit dem Öffnen</small>
    <dl className="nxb-cloud-metrics">
      <div><dt>Geladen</dt><dd>{count(sync.downloaded)}</dd></div>
      <div><dt>Hochgeladen</dt><dd>{count(sync.uploaded)}</dd></div>
      <div data-warn={!!sync.pending}><dt>Ausstehend</dt><dd>{observed || sync.pending ? count(sync.pending) : '–'}</dd></div>
      <div data-warn={!!sync.blocked}><dt>Blockiert</dt><dd>{observed || sync.blocked ? count(sync.blocked ?? 0) : '–'}</dd></div>
    </dl>
    {done && empty && !!sync.downloaded && <small>Auch Löschungen zählen zu den geladenen Änderungen.</small>}
    {confirmed && empty && !done && <small>Beim letzten vollständigen Abruf war die Cloud leer.</small>}
    {!!sync.waiting && <small>Warten auf Zuordnung · {count(sync.waiting)}</small>}
    {!!sync.conflicts && <small>Offene Konflikte · {count(sync.conflicts)}</small>}
    {!first && <>
      {sync.quotaFull && state !== 'offline' && <RetryUpload/>}
      <BlockedRecords sync={sync}/>
    </>}
  </section>
}

export function LiveSync({workspace}: {workspace?: Workspace} = {}) {
  const sync = useSyncExternalStore(onSyncStatus, getSyncStatus)
  return <>
    {workspace && <TransferOverview workspace={workspace} sync={sync}/>}
    <QuickSync/>
  </>
}

function QuickSync() {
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
