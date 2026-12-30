import React from 'react'
import { Glyph } from './CloudGuide'

export function WorkspaceGrant({name,busy,back,grant,readOnly=false}:{readOnly?:boolean,name:string,busy:boolean,back:()=>void,grant:()=>void}) {
  return <section className="nxb-page nxb-wide-review" aria-label="Workspace-Freigabe">
    <div className="nxb-grant-title"><span className="nxb-tile"><Glyph name="spark" size={23}/></span>
      <div><small>Freigabe für ChatGPT</small><h3>{name}</h3></div></div>
    {readOnly?<p>ChatGPT darf alle aktuellen und künftigen synchronisierten Inhalte dieses Workspaces lesen. Es kann keine Notizen ändern oder neue Einträge vorschlagen.</p>:<p>Du forderst vier Rechte für den gesamten Workspace an, auch für künftige synchronisierte Inhalte. ChatGPT kann weniger Rechte anfragen. Entscheidend ist, was du auf der Nexus-Seite bestätigst.</p>}
    <ul className="nxb-grant-list">
      <li><Glyph name="search"/><div><strong>Inhalte lesen und durchsuchen</strong><small>Auch Code, Canvas, Termine, Aufgaben und Erinnerungen.</small></div></li>
      {!readOnly&&<><li><Glyph name="edit"/><div><strong>Notizen erstellen und bearbeiten</strong><small>Änderungen erscheinen auf deinen verbundenen Geräten.</small></div></li>
      <li><Glyph name="plan"/><div><strong>Änderungen zur Prüfung vorlegen</strong><small>Du bestätigst Aufgaben, Erinnerungen und Termine sowie neue Namen für Ordner, Canvases und Sammlungen oder eine geänderte Sammlungsbeschreibung.</small></div></li></>}
    </ul>
    <p className="nxb-warning">Der Zugriff beginnt erst nach deiner Bestätigung auf der Nexus-Seite. Lokale Dateien außerhalb von Nexus, Systembefehle und Kontoeinstellungen bleiben gesperrt.</p>
    <div className="nxb-row nxb-actions">
      <button disabled={busy} onClick={back}>Zurück</button>
      <button className="nxb-primary" disabled={busy} onClick={grant}>{readOnly?'Lesecode erstellen':'Einmalcode erstellen'} <Glyph name="arrow"/></button>
    </div>
  </section>
}

export function ChangePreview({summary}:{summary:string}) {
  const [title,before,after,...extra]=summary.split('\n')
  if (extra.length || !before?.startsWith('Bisher · ') || !after?.startsWith('Neu · ')) {
    return <p style={{whiteSpace:'pre-wrap',unicodeBidi:'plaintext'}}>{summary}</p>
  }
  return <div className="nxb-change">
    <strong>{title}</strong>
    <div><small>Bisher</small><bdi>{before.slice('Bisher · '.length)}</bdi></div>
    <div><small>Neu</small><bdi>{after.slice('Neu · '.length)}</bdi></div>
  </div>
}
