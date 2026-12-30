import React, { useId, useState } from 'react'
import { closeApplicationCapture, useApplicationCapture, type CaptureRequest } from '@nexus/core/application/captureNavigation'
import { MobileSheet } from '../components/mobile/MobileViewContract'
import { applicationCommands } from './applicationCommands'
import { openProductTarget } from './useProductNavigation'
import { openMobileContext } from '../views/product/MobileContext'

type Navigate = (id: string) => void
function localTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function MobileCapture({ navigate }: { navigate: Navigate }) {
  const request = useApplicationCapture('mobile')
  return request && <Capture key={request.requestId} request={request} navigate={navigate}/>
}

function Capture({ request, navigate }: { request: CaptureRequest; navigate: Navigate }) {
  const label = useId()
  const statusId = label + '-status'
  const note = request.kind === 'note'
  const [title, setTitle] = useState(request.initialTitle || '')
  const [content, setContent] = useState(note ? request.initialNoteContent || '' : '')
  const [date, setDate] = useState(() => localTime(new Date(request.reminderInstant)))
  const [repeat, setRepeat] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none')
  const [expected, setExpected] = useState(applicationCommands.expected)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const dismiss = () => closeApplicationCapture('mobile', request.requestId)
  const close = () => {
    if (busy) return
    const edited = title !== (request.initialTitle || '') || content !== (request.initialNoteContent || '')
    if (note && !saved && edited && (title.trim() || content.trim())) setConfirmDiscard(true)
    else dismiss()
  }
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy || saved || !title.trim()) return
    const instant = new Date(date)
    if (!note && (!Number.isFinite(instant.getTime()) || date !== localTime(instant))) {
      setError('Bitte eine gültige Ortszeit auswählen.')
      return
    }
    const base = { key: 'application:' + request.requestId, expected }
    setBusy(true)
    setError('')
    try {
      const result = await applicationCommands.execute(note
        ? { ...base, kind: 'capture-note', fields: { title: title.trim(), content } }
        : { ...base, kind: 'capture-reminder', fields: { title: title.trim(), msg: content, datetime: instant.toISOString(), repeat } })
      if (result.ok === true) setSaved(result.id)
      else {
        setError(result.message)
        if (result.code === 'stale') setExpected(applicationCommands.expected())
      }
    } catch { setError('Speichern fehlgeschlagen. Bitte erneut versuchen.') }
    finally { setBusy(false) }
  }

  return <div data-application-capture="mobile">
    <MobileSheet open onClose={close} describedBy={statusId} title={note ? 'Neue Notiz' : 'Neue Erinnerung'}>
      <form className="nx-capture" onSubmit={submit}>
        <label htmlFor={label}>Titel</label>
        <input id={label} data-initial-focus required placeholder={note ? 'Titel der Notiz' : 'Titel der Erinnerung'} value={title} onChange={event => setTitle(event.target.value)} disabled={busy || !!saved}/>
        <label htmlFor={label + '-text'}>{note ? 'Inhalt' : 'Notiz'}</label>
        <textarea id={label + '-text'} rows={note ? 5 : 3} placeholder={note ? 'Notiz schreiben …' : undefined} value={content} onChange={event => setContent(event.target.value)} disabled={busy || !!saved}/>
        {!note && <>
          <label htmlFor={label + '-date'}>Zeitpunkt</label>
          <input type="datetime-local" id={label + '-date'} required disabled={busy || !!saved} value={date} onChange={event => setDate(event.target.value)}/>
          <label htmlFor={label + '-repeat'}>Wiederholung</label>
          <select id={label + '-repeat'} disabled={busy || !!saved} value={repeat} onChange={event => setRepeat(event.target.value as typeof repeat)}>
            <option value="none">Keine</option><option value="daily">Täglich (UTC)</option><option value="weekly">Wöchentlich (UTC)</option><option value="monthly">Monatlich (UTC)</option>
          </select>
        </>}
        <p id={statusId} role="status" aria-live="polite" aria-atomic="true">
          {error || (saved ? 'Gespeichert. ID: ' + saved : busy ? 'Wird gespeichert …' : 'Entwurf · Noch nicht gespeichert')}
        </p>
        <div>
          <button type="button" disabled={busy} onClick={close}>{saved ? 'Schließen' : 'Abbrechen'}</button>
          {saved ? <button type="button" onClick={() => {
            close()
            if (note) openMobileContext({ kind: 'note', id: saved }, navigate)
            else openProductTarget({ kind: 'reminder', id: saved }, navigate)
          }}>Öffnen</button> : <button type="submit" disabled={busy || !title.trim()}>{busy ? 'Speichern …' : 'Speichern'}</button>}
        </div>
      </form>
    </MobileSheet>
    <MobileSheet open={confirmDiscard} onClose={() => setConfirmDiscard(false)} title="Entwurf verwerfen?" describedBy={label + '-discard'}>
      <div className="nx-capture">
        <p id={label + '-discard'}>Die Notiz ist noch nicht gespeichert. Beim Verwerfen geht dein Text verloren.</p>
        <button type="button" onClick={dismiss}>Entwurf verwerfen</button>
        <button type="button" data-initial-focus onClick={() => setConfirmDiscard(false)}>Weiterschreiben</button>
      </div>
    </MobileSheet>
  </div>
}
