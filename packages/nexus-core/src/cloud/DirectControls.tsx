import React from 'react'
import { Glyph } from './CloudGuide'

type Props = {
  daily:boolean, direct:boolean, available:boolean, confirm:boolean, disabled:boolean,
  ask:(value:boolean)=>void, choose:(value:boolean)=>void
}

export function DirectControls({daily,direct,available,confirm,disabled,ask,choose}:Props) {
  if (!available && !direct) return null
  return <section className="nh-direct" aria-label="Antwortmodus">
    <div role="group" aria-label="Versand wählen">
      <button type="button" aria-pressed={!direct} disabled={disabled}
        onClick={()=>choose(false)}><Glyph name="cloud" size={16}/>Plugin</button>
      <button type="button" aria-pressed={direct} disabled={disabled || !available}
        onClick={()=>{ if (!direct) ask(true) }}><Glyph name="spark" size={16}/>Direkt</button>
    </div>
    {confirm && available && <div className="nh-consent" role="group" aria-label="Direktantworten einschalten">
      <strong>Direkt in Nexus antworten</strong>
      <p>ChatGPT erhält jeweils nur die gesendete Nachricht. Der Verlauf und deine Workspace-Inhalte bleiben privat.</p>
      <p>Direktantworten nutzen dein ChatGPT-Kontingent. Die Wahl gilt für diese Verbindung bis zum Sitzungsende. Du kannst jederzeit zum Plugin wechseln.</p>
      <div>
        <button type="button" onClick={()=>ask(false)}>Abbrechen</button>
        <button type="button" className="nh-approve" disabled={disabled} onClick={()=>choose(true)}>Aktivieren</button>
      </div>
    </div>}
    {direct && (available
      ? <small>ChatGPT-Tarif{daily && <> · <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">Nutzung verwalten</a></>}</small>
      : <small role="status">Direktantworten sind gerade nicht verfügbar. Warte oder wechsle zum Plugin.</small>)}
  </section>
}
