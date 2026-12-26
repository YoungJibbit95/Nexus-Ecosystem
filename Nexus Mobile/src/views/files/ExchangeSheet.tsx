import React, { useEffect, useRef, useState } from 'react'
import { Download, History, Share2, Upload } from 'lucide-react'
import type { HandoffSelection, SnapshotSection } from '@nexus/core/workspace/runtimeHandoff'
import { applyWorkspaceHandoff, captureMobileExchange, restoreMobileCheckpoint } from '../../app/workspaceHandoff'
import { MobileSheet } from '../../components/mobile/MobileViewContract'
import { useWorkspaceHandoff } from '../../store/workspaceHandoffStore'
import { downloadCodeArchiveFile } from '../codeArchive'
import { sections, snapshotInfo } from './libraryModel'
import { parseRuntimeSnapshot, type WorkspaceRuntimeSnapshot } from './mobileFilesTypes'

type ImportPreview = { snapshot: WorkspaceRuntimeSnapshot; name: string; meta: ReturnType<typeof snapshotInfo> }
const keys = Object.keys(sections) as SnapshotSection[]
const defaults: HandoffSelection = {
  notes: true, codes: true, tasks: true, reminders: true, canvases: true, workspaces: true, planning: true,
}

export function ExchangeSheet({ onClose, onApplied }: { onClose: () => void; onApplied: () => void }) {
  const { checkpoint, lastAction, lastActionAt, lastSourceApp, recordAction, confidence } = useWorkspaceHandoff()
  const [pending, setPending] = useState<ImportPreview>()
  const [selection, setSelection] = useState(defaults)
  const [confirm, setConfirm] = useState<'restore' | 'replace' | 'merge'>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.parentElement?.scrollTo(0, 0) }, [pending, confirm, message])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try { await action() }
    catch (error) {
      setMessage(error instanceof DOMException && error.name === 'AbortError' ? 'Teilen abgebrochen.' :
        'Aktion fehlgeschlagen. ' + (error instanceof Error ? error.message : String(error)))
    } finally { setBusy(false) }
  }
  async function read(file: File) {
    const snapshot = parseRuntimeSnapshot(await file.text())
    if (!snapshot) { setMessage('Ungültige Sicherung. Bitte eine Nexus-Datei im Format runtime.json auswählen.'); return }
    setSelection({ ...defaults, planning: snapshot.version === 2 })
    setPending({ snapshot, name: file.name, meta: snapshotInfo(snapshot) })
  }
  async function send(share: boolean) {
    const snapshot = await captureMobileExchange()
    const content = JSON.stringify(snapshot, null, 2)
    const file = new File([content], 'runtime.json', { type: 'application/json' })
    let status: string
    if (share && navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ title: 'Nexus Workspace', files: [file] })
      status = 'runtime.json geteilt.'
    } else {
      downloadCodeArchiveFile('runtime.json', content, 'application/json')
      status = share ? 'Dateifreigabe nicht verfügbar. Download angefordert.' : 'Download von runtime.json angefordert.'
    }
    setMessage(status)
    recordAction(status, snapshotInfo(snapshot))
  }
  async function apply() {
    if (!confirm) return
    let status: string
    if (confirm === 'restore') {
      await restoreMobileCheckpoint()
      status = 'Sicherungspunkt wiederhergestellt.'
      recordAction(status, { sourceApp: 'Lokale Sicherung', snapshotAgeMinutes: 0, riskLevel: 'low' })
    } else {
      if (!pending) return
      await applyWorkspaceHandoff(pending.snapshot, confirm, selection)
      status = confirm === 'merge' ? 'Auswahl zusammengeführt.' : 'Workspace ersetzt.'
      if (pending.snapshot.version === 1) status += ' Bisherige Planung beibehalten.'
      recordAction(status, pending.meta)
    }
    setConfirm(undefined)
    setPending(undefined)
    setMessage(status)
    onApplied()
  }
  const planning = pending?.snapshot.version === 2 && pending.snapshot.state.planning
  const canMerge = keys.some(key => selection[key]) || (planning && selection.planning)
  return <MobileSheet open onClose={() => { if (!busy) onClose() }}
    title={confirm ? 'Übernahme bestätigen' : pending ? 'Import prüfen' : 'Workspace austauschen'}>
    <div className="nf-sheet" ref={body}>
      {(message || busy) && <p role="status">{busy ? 'Bitte warten …' : message}</p>}
      <fieldset disabled={busy}>
        {confirm ? <>
          <p>{confirm === 'restore' ? 'Der Sicherungspunkt ersetzt den jetzigen Stand. Spätere Änderungen gehen verloren. Exportiere sie bei Bedarf zuerst.'
            : confirm === 'replace' ? 'Alle lokalen Bereiche werden ersetzt, unabhängig von der Auswahl. Der jetzige Stand wird zum letzten Sicherungspunkt.'
            : 'Gleiche IDs werden in den ausgewählten Bereichen durch die importierten Einträge ersetzt. Der jetzige Stand wird zum letzten Sicherungspunkt.'}</p>
          {confirm === 'merge' && <p>{[...keys.filter(key => selection[key]).map(key => sections[key]), ...(selection.planning ? ['Planung'] : [])].join(' · ')}</p>}
          <button className={confirm === 'merge' ? 'nf-accent' : 'nf-danger'} onClick={() => void run(apply)}>
            {confirm === 'restore' ? 'Sicherungspunkt wiederherstellen' : confirm === 'merge' ? 'Auswahl übernehmen' : 'Gesamten Workspace ersetzen'}
          </button>
          <button onClick={() => setConfirm(undefined)}>Abbrechen</button>
        </> : pending ? <>
          <strong>{pending.name}</strong>
          <p>{pending.snapshot.app} · {new Date(pending.snapshot.exportedAt).toLocaleString('de-DE')}</p>
          {pending.meta.riskLevel !== 'low' && <p role="alert">{pending.meta.riskLevel === 'high'
            ? 'Alte oder leere Sicherung. Prüfe den Inhalt vor dem Ersetzen.' : 'Die Sicherung ist älter als ein Tag.'}</p>}
          {keys.map(key => <label key={key} className="nf-choice">
            <input type="checkbox" checked={selection[key]} onChange={event => setSelection({ ...selection, [key]: event.target.checked })} />
            {sections[key]}<strong>{pending.meta.counts[key]}</strong>
          </label>)}
          {planning ? <>
            <label className="nf-choice"><input type="checkbox" checked={!!selection.planning}
              onChange={event => setSelection({ ...selection, planning: event.target.checked })} />
              Planung · {planning.events.length} Termine · {planning.blocks.length} Arbeitsblöcke
            </label>
            <p>Bei gleicher ID hat die importierte Planung Vorrang. Die Verfügbarkeit wird übernommen.</p>
          </> : <p>Diese ältere Datei enthält keine Planung. Termine und Arbeitsblöcke bleiben erhalten. Fehlende Aufgaben lassen sich später neu verknüpfen.</p>}
          <button className="nf-accent" disabled={!canMerge} onClick={() => setConfirm('merge')}>Auswahl zusammenführen</button>
          <button className="nf-danger" onClick={() => setConfirm('replace')}>Alles ersetzen</button>
          <button onClick={() => setPending(undefined)}>Abbrechen</button>
        </> : <>
          <p>Übertrage Notizen, Aufgaben, Kalender und weitere Inhalte als runtime.json zwischen Nexus Main und Mobile.</p>
          <input ref={input} hidden type="file" accept=".json,application/json" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void run(() => read(file))
          }} />
          <button onClick={() => input.current?.click()}><Upload size={19} />runtime.json importieren</button>
          <button onClick={() => void run(() => send(false))}><Download size={19} />runtime.json exportieren</button>
          <button onClick={() => void run(() => send(true))}><Share2 size={19} />runtime.json teilen</button>
          <h3>Sicherungspunkt</h3>
          <p>{checkpoint ? new Date(checkpoint.savedAt).toLocaleString('de-DE') : 'Beim nächsten Import wird der vorherige Stand gesichert.'}</p>
          <button disabled={!checkpoint} onClick={() => setConfirm('restore')}><History size={19} />Letzten Stand wiederherstellen</button>
          {lastAction && <p>{lastAction} {lastActionAt && new Date(lastActionAt).toLocaleString('de-DE')} · {lastSourceApp} · {{
            fresh: 'aktuell', recent: 'kürzlich', stale: 'älter',
          }[confidence]}</p>}
        </>}
      </fieldset>
    </div>
  </MobileSheet>
}
