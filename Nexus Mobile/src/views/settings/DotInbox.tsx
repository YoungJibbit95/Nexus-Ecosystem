import React, { useSyncExternalStore } from 'react'
import { appleAvailable } from '../../lib/appleExport'
import { connectInbox, detachInbox, inboxStatus, refreshInbox, subscribeInbox } from '../../lib/appleInbox'

export function DotInbox() {
  const { name, busy, error, message } = useSyncExternalStore(subscribeInbox, inboxStatus)
  return <section className="nx-dots">
    <h3>iPhone-Eingang</h3>
    <p>Mit dem ChatGPT-Plugin „Apple Reminders“ kannst du deinen Dot bitten, in einer eigenen Liste einen Eintrag anzulegen. Nexus übernimmt beim Öffnen einmalig die neuen, offenen Einträge dieser Liste.</p>
    {!appleAvailable ? <p>Die Einrichtung erfolgt in der iOS-App.</p> : <>
      {name ? <>
        <p>Verbunden mit <strong>{name}</strong></p>
        <p>Beispiel für deinen Dot</p>
        <blockquote>Lege in Apple Erinnerungen in der Liste „{name}“ für morgen um 9 Uhr „Rückruf“ an.</blockquote>
        <p>Ein Titel mit „Notiz“ oder „Aufgabe“ und anschließendem Doppelpunkt legt den entsprechenden Typ an. Ohne Präfix wird ein Eintrag mit Uhrzeit zur Erinnerung, sonst zur Aufgabe.</p>
        <div className="nd-actions">
          <button className="nd-main" disabled={busy} onClick={() => void refreshInbox()}>Jetzt prüfen</button>
          <button disabled={busy} onClick={detachInbox}>Trennen</button>
        </div>
      </> : <details>
        <summary>Eingang einrichten</summary>
        <p>Für diesen Workspace erstellt Nexus eine eigene Liste im Standardkonto. Zum Lesen ist vollständiger Zugriff auf Erinnerungen nötig. Alle Personen mit Schreibzugriff auf diese Liste könnten Inhalte in Nexus anlegen. Halte die Liste privat.</p>
        <button className="nd-main" disabled={busy} onClick={() => void connectInbox()}>Liste verbinden und automatisch übernehmen</button>
      </details>}
      <p>Wiederholungen werden übersprungen. Apple-Einträge bleiben erhalten. Spätere Änderungen werden nicht abgeglichen. In beiden Apps können Hinweise erscheinen.</p>
      {(busy || message) && <p role={error ? 'alert' : 'status'}>{busy ? 'Eingang wird geprüft …' : message}</p>}
    </>}
  </section>
}
