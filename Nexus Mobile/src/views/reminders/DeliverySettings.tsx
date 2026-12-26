import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { mobileReminderController, mobileReminderService } from '../../lib/mobileReminderService'

const key = 'nx-mobile-reminder-quiet-hours'
type Quiet = { enabled: boolean; start: string; end: string }
function readQuiet(): Quiet {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    if (value) return { enabled: Boolean(value.enabled), start:value.start || '22:00', end:value.end || '07:00' }
  } catch { /* User can still replace malformed settings. */ }
  return { enabled:false, start:'22:00', end:'07:00' }
}
const date = (value: string | null) => value ? new Date(value).toLocaleString('de-DE',{ dateStyle:'short',timeStyle:'short' }) : '–'

export function DeliverySettings({frozen}: {frozen: boolean}) {
  const [quiet,setQuiet] = useState(readQuiet)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const status = mobileReminderController.useStatus()
  const health = mobileReminderService.getStatus()
  async function run(action: 'ask' | 'sync' | 'save') {
    if (busy || frozen) return
    setBusy(true)
    setMessage('')
    try {
      if (action === 'ask') {
        const response = await mobileReminderService.requestPermissions()
        setMessage(response.canSchedule ? 'Mitteilungen erlaubt.' : 'Bitte erlaube Mitteilungen in den Systemeinstellungen.')
      } else {
        if (action === 'save') localStorage.setItem(key,JSON.stringify(quiet))
        await mobileReminderService.rescheduleFromStore()
        setMessage(action === 'save' ? 'Ruhezeiten gespeichert.' : 'Zustellung aktualisiert.')
      }
    } catch { setMessage('Änderung nicht bestätigt. Bitte Einstellungen und Speicher prüfen.') }
    finally { setBusy(false) }
  }
  return <div className="stack">
    <h3>{health.fallback ? 'Erinnerungen im Vordergrund' : 'Systemmitteilungen'}</h3>
    <p>{health.fallback ? 'Lass Nexus für Erinnerungen geöffnet. Das System übernimmt die Zustellung derzeit nicht.' : 'Das Gerät kann die Zustellung verzögern.'}</p>
    <div className="paper stack">
      <span>Berechtigung · {health.nativeAvailable ? ({granted:'Erlaubt',denied:'Abgelehnt',prompt:'Anfrage möglich',unknown:'Unbekannt'})[health.permission] : 'Auf diesem Gerät nicht verfügbar'}</span>
      <span>Eingeplant · {health.scheduled}</span>
      <span>Nächste Erinnerung · {date(health.nextReminderAt)}</span>
      <span>Letzter Abgleich · {date(health.lastRescheduleAt)}</span>
      {health.uncertain > 0 && <span role="alert">{health.uncertain} unbestätigte Zustellungen</span>}
      {status.error && <span role="alert">{status.error}</span>}
    </div>
    {health.nativeAvailable && health.permission !== 'granted' && <button className="primary" disabled={busy || frozen} onClick={() => void run('ask')}>Mitteilungen erlauben</button>}
    <button disabled={busy || frozen} onClick={() => void run('sync')}><RefreshCw size={17}/>Jetzt abgleichen</button>
    <label><input type="checkbox" checked={quiet.enabled} onChange={event => setQuiet({...quiet,enabled:event.target.checked})}/>Ruhezeiten verwenden</label>
    {quiet.enabled && <>
      <div className="pair">
        <label>Von<input type="time" value={quiet.start} onChange={event => setQuiet({...quiet,start:event.target.value})}/></label>
        <label>Bis<input type="time" value={quiet.end} onChange={event => setQuiet({...quiet,end:event.target.value})}/></label>
      </div>
      <p className="hint">Mit Ruhezeiten funktioniert die Zustellung nur bei geöffneter App. {quiet.start === quiet.end && 'Gleiche Zeiten schalten alle 24 Stunden stumm.'}</p>
    </>}
    <button className="primary" disabled={busy || frozen || quiet.enabled && (!quiet.start || !quiet.end)} onClick={() => void run('save')}>Ruhezeiten speichern</button>
    {message && <p role="status">{message}</p>}
  </div>
}
