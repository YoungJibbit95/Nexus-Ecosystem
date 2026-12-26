import React, { useState, useSyncExternalStore } from 'react'
import { CalendarDays, ListChecks } from 'lucide-react'
import { workspace } from '../../app/mobileWorkspace'
import { appleAvailable, enableAppleExport, getAppleStatus, retryAppleExport, stopAppleExport, subscribeApple } from '../../lib/appleExport'
import type { AppleTarget } from '../../lib/appleProjection'
import './appleSettings.css'

function Destination({ target }: { target: AppleTarget }) {
  const { enabled, busy, updated, error } = useSyncExternalStore(subscribeApple, getAppleStatus)[target]
  const [confirm, setConfirm] = useState(false)
  const [existing, setExisting] = useState(false)
  const calendar = target === 'calendar'
  const Icon = calendar ? CalendarDays : ListChecks
  const label = calendar ? 'Apple Kalender' : 'Apple Erinnerungen'
  return <section className="nx-apple-target">
    <button className="nx-apple-toggle" role="switch" aria-checked={enabled} disabled={!appleAvailable || (busy && !enabled)}
      onClick={() => {
        if (enabled) stopAppleExport(target)
        else { setExisting(false); setConfirm(!confirm) }
      }}>
      <Icon aria-hidden size={21}/><strong>{label}</strong><i aria-hidden/>
    </button>
    <p>{calendar ? 'Eigene Termine, Zeitblöcke, Aufgaben mit Datum und Erinnerungen im Standardkalender. Ohne Zeitblock gilt die Aufgabendauer oder 30 Minuten. Erinnerungen belegen 15 Minuten.'
      : 'Aufgaben und Erinnerungen in der Standardliste. Fälligkeit, Wiederholungen und Erledigt-Status werden übernommen.'}</p>
    {confirm && !enabled && <div className="nx-apple-confirm">
      <p>Neue und geänderte Einträge dieses Workspace werden mit Titel, Notizen und Zeit übertragen. Zum Aktualisieren eigener Einträge benötigt Nexus vollständigen Zugriff.</p>
      <label><input type="checkbox" checked={existing} onChange={event => setExisting(event.target.checked)}/>Auch vorhandene Einträge übertragen</label>
      <button className="nx-apple-primary" disabled={busy} onClick={() => {
        setConfirm(false)
        void enableAppleExport(target, existing)
      }}>Freigeben</button>
      <button disabled={busy} onClick={() => setConfirm(false)}>Abbrechen</button>
    </div>}
    {error ? <div role="alert"><p>{error}</p>{enabled && <button disabled={busy} onClick={retryAppleExport}>Erneut versuchen</button>}</div>
      : <small role="status">{busy ? 'Wird geprüft …' : enabled ? (updated ? 'Zuletzt geprüft um ' + new Date(updated).toLocaleTimeString('de-DE') : 'Aktiv') : 'Aus'}</small>}
  </section>
}

export function AppleSettings() {
  return <div className="nx-apple-settings">
    <p>Workspace <strong>{workspace.name}</strong></p>
    {!appleAvailable && <p role="status">Die Übertragung ist in der iOS-App auf iPhone und iPad verfügbar.</p>}
    <Destination target="calendar"/>
    <Destination target="reminders"/>
    <h3>Von Nexus zu Apple</h3>
    <p>Änderungen in Apple gelangen nicht zurück zu Nexus. Beim nächsten Bearbeiten in Nexus können sie überschrieben werden. Beim Ausschalten oder Löschen in Nexus bleiben die Apple-Einträge bestehen.</p>
    <p>Bei aktiven Hinweisen in mehreren Apps kann derselbe Alarm mehrfach erscheinen. Importierte Kalender werden übersprungen.</p>
  </div>
}
