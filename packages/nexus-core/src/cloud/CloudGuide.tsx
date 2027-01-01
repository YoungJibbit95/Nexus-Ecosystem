import React, { useEffect, useState } from 'react'
import { permissions, type Permission, type NoteLabel } from './betaAccount'
import './PluginStart.css'

const shapes = {
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14M12 17v.1',
  cloud: 'M6 18h12a4.5 4.5 0 0 0 0-9 6.5 6.5 0 0 0-12.5 1 4 4 0 0 0 .5 8Z',
  spark: 'M10 3Q10 12 1 12Q10 12 10 21Q10 12 19 12Q10 12 10 3ZM19 2v6m-3-3h6',
  phone: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2ZM11 18h2',
  desktop: 'M4 4h16q2 0 2 2v10H2V6q0-2 2-2ZM12 16v4m-5 0h10',
  sync: 'M20 5v5h-5m5 0a8 8 0 0 0-15-2M4 19v-5h5m-5 0a8 8 0 0 0 15 2',
  close: 'M5 5l14 14m0-14L5 19',
  note: 'M5 3h10l4 4v14H5ZM14 3v5h5m-10 4h6m-6 4h4',
  edit: 'M4 15 16 3l5 5L9 20l-6 1ZM13 6l5 5',
  add: 'M12 5v14M5 12h14',
  copy: 'M9 8h11v13H9ZM15 5V3H4v13h2',
  plan: 'M4 6h16v15H4ZM8 3v5m8-5v5M4 11h16m-11 5 2 2 4-4',
  check: 'm4 12 5 5L20 6',
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  folder: 'M3 5h7l2 3h9v12H3Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
}
export function Glyph({ name, size=18 }: { name: keyof typeof shapes, size?: number }) {
  return <svg width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor"
    viewBox="0 0 24 24" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={shapes[name]}/>
  </svg>
}

export function Bridge({ linked=false }: { linked?: boolean }) {
  return <div className="nxb-bridge" aria-hidden="true">
    <span><Glyph name="cloud" size={25}/></span>
    <svg viewBox="0 0 90 40" width="90" height="40" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M0 20h19l7-9 11 19 12-24 11 16 6-2h24"/>
      <circle cx="19" cy="20" r="2"/><circle cx="66" cy="20" r="2"/>
    </svg>
    <span><Glyph name={linked ? 'check' : 'spark'} size={24}/></span>
  </div>
}

export function Waiting({ children }: { children: React.ReactNode }) {
  return <div className="nxb-wait" role="status"><span aria-hidden="true"/>{children}</div>
}

const options = [
  ['notes:read', 'note', 'Zusammenfassen, vergleichen und Fragen zum Text beantworten.'],
  ['notes:write', 'edit', 'Titel und Text direkt ändern. Lesen ist dafür erforderlich.'],
  ['notes:create', 'add', 'Neue Notizen direkt im Workspace speichern.'],
  ['planning:propose', 'plan', 'Du entscheidest in Nexus, welche Vorschläge du übernimmst.'],
  ['drafts:write', 'folder', 'Entwürfe für Notizen und Erinnerungen an deine Geräte senden.'],
] as const
type Setup = {
  scopes: Permission[], selected: string[], notes: NoteLabel[], daily: boolean,
  toggle: (name: Permission) => void, select: (ids: string[]) => void,
  review: boolean, busy: boolean, workspace: string, back: () => void, next: () => void
}

export function SetupGuide({ scopes, selected, notes, daily, toggle, select, review, busy, workspace, back, next }: Setup) {
  const [query, search] = useState('')
  const read = scopes.includes('notes:read')
  const stale = selected.some(id => !notes.some(n => n.id === id))
  const counts = new Map<string, number>()
  for (const note of notes) counts.set(note.title, (counts.get(note.title) || 0) + 1)
  const titleOf = (note?: NoteLabel) => note ? <>{note.title || 'Ohne Titel'}{(!note.title || (counts.get(note.title) ?? 0) > 1) && <small> · …{note.id.slice(-6)}</small>}</> : 'Nicht mehr verfügbar'
  const titles = notes.filter(n => (n.title || 'Ohne Titel').toLowerCase().includes(query.trim().toLowerCase()))
  const ready = scopes.length > 0 && (!read || selected.length > 0) && !stale
  return <fieldset className="nxb-wizard" disabled={busy}>
    <legend>Freigabe für „{workspace}“</legend>
    <ol className="nxb-steps" aria-label="Einrichtung">
      {['Auswählen','Prüfen','Verbinden'].map((step,i) =>
        <li key={step} aria-current={i === Number(review) ? 'step' : undefined} data-done={review && !i}>
          {i+1} {step}</li>)}
    </ol>
    {review ? <div className="nxb-page">
      <h3>Deine Freigabe prüfen</h3>
      <ul className="nxb-rights">{scopes.map(s => <li key={s}><Glyph name="check"/>{permissions[s]}</li>)}</ul>
      {read ? <details open><summary>{selected.length} ausgewählte Notizen</summary>
        <ul>{selected.map(id => <li key={id}>{titleOf(notes.find(n => n.id === id))}</li>)}</ul>
      </details> : <p>Bestehende Notizen bleiben privat.</p>}
      {scopes.includes('notes:write') && <p className="nxb-warning">ChatGPT darf die gewählten Notizen direkt ändern.</p>}
      <small>Der Code gilt höchstens fünf Minuten. Du kannst diese Freigabe hier jederzeit trennen.</small>
    </div> : <div className="nxb-page">
      <h3>Was darf ChatGPT tun?</h3>
      <small>Für eine Zusammenfassung genügt „Ausgewählte Notizen lesen“. Du wählst die Notizen unten aus.</small>
      <div className="nxb-options">{options.map(([name, icon, hint]) =>
        daily && name === 'drafts:write' ? null :
        <label key={name}><span className={'nxb-tile nxb-' + icon}><Glyph name={icon}/></span>
          <span><strong>{permissions[name]}</strong><small>{hint}</small></span>
          <input type="checkbox" checked={scopes.includes(name)} onChange={() => toggle(name)}/>
        </label>)}</div>
      {scopes.includes('planning:propose') && <small>Du hast zehn Minuten, um Vorschläge zu prüfen. Dein Kalender bleibt privat.</small>}
      {read && <section className="nxb-page">
        <div className="nxb-row"><h3>Welche Notizen?</h3><span className="nxb-count" aria-live="polite">{selected.length} / 32</span></div>
        <input aria-label="Notizen suchen" type="search" value={query} onChange={e => search(e.target.value)} placeholder="Nach Titel suchen"/>
        <div className="nxb-notes">
          {titles.map(note => <label key={note.id}>
            <input type="checkbox" checked={selected.includes(note.id)}
              disabled={selected.length >= 32 && !selected.includes(note.id)}
              onChange={e => select(e.target.checked ? [...selected,note.id] : selected.filter(id => id !== note.id))}/>
            <span>{titleOf(note)}</span></label>)}
          {!titles.length && <p>{notes.length ? 'Kein passender Titel.' : 'Erstelle und synchronisiere zuerst eine Notiz.'}</p>}
        </div>
      </section>}
    </div>}
    {!review && !ready && !stale && <small role="status">{read ? 'Wähle mindestens eine Notiz aus.' : 'Wähle mindestens eine Aktion aus.'}</small>}
    {stale && <p role="alert">Eine Auswahl ist nicht mehr verfügbar. <button onClick={() => select(selected.filter(id => notes.some(n => n.id === id)))}>Auswahl bereinigen</button></p>}
    <div className="nxb-row nxb-actions">
      <button onClick={back}>{review ? 'Zurück' : 'Abbrechen'}</button>
      <button className="nxb-primary" disabled={!ready} onClick={next}>
        {review ? 'Einmalcode erstellen' : 'Freigabe prüfen'} <Glyph name="arrow"/></button>
    </div>
  </fieldset>
}

export function PairCode({ code, daily, hide, workspace, device, collaborate }: { collaborate?:boolean, workspace:string, device:string, code: { id:string,text:string,end:number }, daily: boolean, hide: () => void }) {
  const [now, setNow] = useState(Date.now)
  const [copy,setCopy] = useState<'idle'|'done'|'select'>('idle')
  useEffect(() => {
    setCopy('idle')
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [code.end])
  const seconds = Math.max(0, Math.ceil((code.end - now) / 1000))
  const copied = copy === 'done'
  const copyCode = async () => {
    if (document.hidden || Date.now() >= code.end) return
    try { await navigator.clipboard.writeText(code.text); setCopy('done') }
    catch { setCopy('select') }
  }
  if (!seconds) return null
  return <section className="nxb-code nxb-handoff">
    <div className="nxb-row"><h3>In ChatGPT bestätigen</h3>
      <span className="nxb-count" role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2,'0')}</span></div>
    <progress max={300} value={seconds} aria-label="Verbleibende Zeit in Sekunden"/>
    <strong><bdi>{workspace}</bdi></strong>
    <small>Dieses Gerät …{device.slice(-6)} · Anfrage …{code.id.slice(-6)}</small>
    {collaborate && <p className="nxb-warning">Nutze <strong>Nexus Main</strong> für alle vier Rechte. Steht dort nur „Lesen“, brich die Anmeldung ab und prüfe das gewählte Plugin.</p>}
    <p>Beim App-Wechsel verschwindet dieser Code. Kopiere ihn zuerst.</p>
    <output aria-label="Einmalcode" aria-live="off">{code.text}</output>
    <div className="nxb-row">
      <button type="button" className={copied ? '' : 'nxb-primary'} onClick={copyCode}>
        <Glyph name={copied ? 'check' : 'copy'}/>{copied ? 'Code kopiert' : 'Code kopieren'}</button>
      <button type="button" onClick={hide}>Ausblenden</button>
    </div>
    <div role="status">
      {copy==='select' && <p>Markiere und kopiere den Code oben. <button type="button" onClick={()=>setCopy('done')}>Manuell kopiert</button></p>}
      {copied && daily && <a className="nxb-link nxb-next nxb-open-plugin" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer"
        onClick={event=>{ if (document.hidden || Date.now() >= code.end) event.preventDefault() }}>
        ChatGPT-Plugins öffnen <Glyph name="arrow"/></a>}
    </div>
    <ol className="nxb-directions" data-next={copied}>
      <li><span>1</span><div>Wähle in ChatGPT <strong>Plugins → Nexus Main → Verbinden</strong>. Schon verbunden? Nutze „Weiteres Konto verbinden“, falls angeboten. Behalte die bisherige Verbindung.</div></li>
      <li><span>2</span><div>Code nur auf <strong>nexus-api.cloud</strong> einfügen, niemals im Chat. Prüfe den Workspace und die Rechte vor dem Bestätigen.</div></li>
      <li><span>3</span><div>Zurück in Nexus wird die Verbindung automatisch geprüft.</div></li>
    </ol>
    <small>Leere danach die Zwischenablage. Du kannst die Freigabe jederzeit in Nexus zurückziehen.</small>
  </section>
}
