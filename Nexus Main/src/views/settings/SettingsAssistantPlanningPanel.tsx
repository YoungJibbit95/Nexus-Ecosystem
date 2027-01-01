import { useContext, useId, useRef, useState } from 'react'
import { useCloudControl } from '@nexus/core/cloud/cloudControl'
import { WorkspaceSessionContext } from '../../app/WorkspaceSessionContext'
import { getWorkspaceScope } from '../../app/workspaceScope'
import { Copy, FileUp, ListFilter } from 'lucide-react'
import { assistantDraftInstructions, ASSISTANT_DRAFT_MAX_BYTES, parseAssistantDraft, type AssistantDraft } from '@nexus/core/assistant-planning/draft'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { assistantContextChoices, serializeAssistantContext, type AssistantContext } from '../../app/assistantContext'
import { commitAssistantPlan, previewAssistantPlan } from '../../app/assistantPlan'
import { captureWorkspaceBackup } from '../../app/workspaceRestore'
import { useWorkspaces } from '../../store/workspaceStore'
import './assistantPlanning.css'

const labels = {
  notes: 'Notizen', tasks: 'Aufgaben', reminders: 'Erinnerungen', events: 'Kalendertermine',
  blocks: 'Arbeitsblöcke', canvases: 'Canvas-Boards',
} as const
const sections = Object.keys(labels) as (keyof typeof labels)[]
const recurrence = { daily: 'täglich', weekly: 'wöchentlich', monthly: 'monatlich' } as const
type Preview = Awaited<ReturnType<typeof previewAssistantPlan>>

function download(name: string, value: string, type: string) {
  const url = URL.createObjectURL(new Blob([value], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

function DraftPreview({ preview, draft }: { preview: Extract<Preview, { status: 'ready' }>; draft: AssistantDraft }) {
  const { entries } = preview
  const dateFormatter = new Intl.DateTimeFormat('de-DE', { timeZone: draft.timeZone, dateStyle: 'medium', timeStyle: 'short' })
  const timeLabel = (value: string) => dateFormatter.format(new Date(value))
  const formatRange = ({ start, end }: { start: string; end: string }) =>
    `${timeLabel(start)} – ${timeLabel(end)} · ${draft.timeZone}`
  const rows = {
    notes: entries.notes.map(note => ({ id: note.id, title: note.title, description: note.content })),
    tasks: entries.tasks.map(task => ({
      id: task.id, title: task.title,
      meta: [task.status, task.priority, task.deadline, task.durationMinutes && `${task.durationMinutes} Min.`].filter(Boolean).join(' · '),
      description: [task.desc, ...task.subtasks.map(item => `• ${item.title}`)].filter(Boolean).join('\n'),
    })),
    reminders: entries.reminders.map(reminder => ({
      id: reminder.id, title: reminder.title,
      meta: `${timeLabel(reminder.datetime)} · ${draft.timeZone}${reminder.repeat !== 'none' ? ` · ${recurrence[reminder.repeat]} (UTC)` : ''}`,
      description: reminder.msg,
    })),
    events: entries.events.map(event => ({ id: event.id, title: event.title, meta: `${event.allDay ? 'Ganztägig · ' : ''}${formatRange(event)}` })),
    blocks: entries.blocks.map(block => ({
      id: block.id, title: entries.tasks.find(task => task.id === block.taskId)?.title || 'Arbeitsblock', meta: formatRange(block),
    })),
    canvases: entries.canvases.map(canvas => ({
      id: canvas.id, title: canvas.name, meta: `${canvas.nodes.length} Knoten · ${canvas.connections.length} Verbindungen`,
      description: canvas.nodes.map(node => [`${node.title} (${node.type})`, node.content, ...(node.items ?? []).map(item => `• ${item.text}`)].filter(Boolean).join('\n')).join('\n\n'),
    })),
  }
  return (
    <div className="nx-assistant-preview">
      {sections.filter(kind => rows[kind].length).map(kind => (
        <details key={kind} open={kind === 'events' || kind === 'blocks' || kind === 'reminders'}>
          <summary>{labels[kind]} ({rows[kind].length})</summary>
          <ul>{rows[kind].map(row => (
            <li key={row.id}>
              <strong>{row.title}</strong>
              {'meta' in row && row.meta ? <div>{row.meta}</div> : null}
              {'description' in row && row.description ? <pre>{row.description}</pre> : null}
            </li>
          ))}</ul>
        </details>
      ))}
      <details>
        <summary>Entwurfsdatei mit Verknüpfungen und Feldern</summary>
        <pre tabIndex={0}>{JSON.stringify(draft, null, 2)}</pre>
      </details>
    </div>
  )
}

export function SettingsAssistantPlanningPanel() {
  const session = useContext(WorkspaceSessionContext)
  const cloud = useCloudControl()
  const workspaceName = session?.name || cloud?.name || getWorkspaceScope().name
  const workspaceLabel = useId()
  const workspaces = useWorkspaces(state => state.workspaces)
  const activeWorkspace = useWorkspaces(state => state.activeWorkspaceId)
  const fileInput = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState(activeWorkspace ?? '')
  const [draft, setDraft] = useState<AssistantDraft | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [acceptedNotices, setAcceptedNotices] = useState(false)
  const [context, setContext] = useState<AssistantContext | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const missingTarget = Boolean(target && !workspaces.some(workspace => workspace.id === target))
  const agendaOnly = draft && !draft.notes?.length && !draft.tasks?.length && !draft.reminders?.length && !draft.canvases?.length

  const clearMessage = () => { setMessage(''); setError('') }
  const resetPreview = () => { setPreview(null); setAcceptedNotices(false) }
  const run = async (action: () => void | Promise<void>) => {
    if (busy) return
    clearMessage()
    setBusy(true)
    try { await action() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const review = async (value: AssistantDraft) => setPreview(await previewAssistantPlan(value, target || null))
  const loadDraft = (file: File) => run(async () => {
    setDraft(null)
    resetPreview()
    if (file.size > ASSISTANT_DRAFT_MAX_BYTES) throw new Error('Die Datei darf höchstens 256 KiB groß sein.')
    const value = parseAssistantDraft(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
    setDraft(value)
    await review(value)
  })
  const save = () => run(async () => {
    if (!draft || preview?.status !== 'ready') return
    resetPreview()
    const result = await commitAssistantPlan(draft, target || null, preview.review, acceptedNotices)
    setDraft(null)
    setMessage(result === 'saved' ? `„${draft.title}“ wurde in Nexus gespeichert.` : 'Dieser Entwurf wurde bereits übernommen.')
  })
  const openContext = () => run(async () => {
    const { data } = await captureWorkspaceBackup('Kontext auswählen', 'Nexus-Kontext wird geladen …')
    setContext(assistantContextChoices(data))
    setSelected(new Set())
    setQuery('')
  })

  return (
      <div className="nx-assistant-planning">
        <p>Die Planung per Datei funktioniert ohne Cloud und lokalen Agenten. Teile nur die Inhalte, die ChatGPT oder Codex verwenden darf.</p>
        {session?.agent?.available && <small>
          {session.agent.connected
            ? 'Der lokale Agent für Ordner und Canvas ist verbunden. Unter „Dateien“ → „Lokaler Agent“ kannst du ihn trennen.'
            : 'Für direkten Zugriff auf Ordner und Canvas wähle „Dateien“ → „Lokaler Agent“ → „Agent verbinden“. Das ist unabhängig von deiner ChatGPT-Freigabe in der Cloud.'}
        </small>}
        <h4><span className="nx-safe-step">1</span> Vorlage in den Chat einfügen</h4>
        <div className="nx-assistant-actions">
          <button type="button" disabled={busy} onClick={() => void run(async () => {
            const text = assistantDraftInstructions()
            if (await writeClipboardTextSafely(text)) setMessage('Vorlage kopiert. Füge sie in ChatGPT ein und beschreibe anschließend deinen Plan.')
            else {
              download('nexus-planung-vorlage.txt', text, 'text/plain;charset=utf-8')
              setMessage('Vorlage gespeichert. Hänge sie in ChatGPT an und beschreibe deinen Plan.')
            }
          })}><Copy size={16} /> ChatGPT-Vorlage kopieren</button>
          <button type="button" disabled={busy} onClick={() => context ? setContext(null) : void openContext()}>
            <ListFilter size={16} /> {context ? 'Kontextauswahl schließen' : 'Kontext auswählen'}
          </button>
        </div>
        {context && (
          <div className="nx-assistant-preview">
            <p>Wähle die Einträge, deren Inhalte du als Datei mit ChatGPT oder Codex teilen möchtest.</p>
            <label>Einträge filtern <input value={query} onChange={event => setQuery(event.target.value)} /></label>
            {sections.map(kind => {
              const rows = context[kind].filter(item => item.caption.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
              if (!rows.length) return null
              return (
                <details key={kind}>
                  <summary>{labels[kind]} ({rows.length})</summary>
                  <div className="nx-assistant-context-list">
                    {rows.map(item => {
                      const key = `${kind}:${item.id}`
                      return <label key={key}><input type="checkbox" checked={selected.has(key)} onChange={event => {
                        const next = new Set(selected)
                        if (event.target.checked) next.add(key)
                        else next.delete(key)
                        setSelected(next)
                      }} /> {item.caption}</label>
                    })}
                  </div>
                </details>
              )
            })}
            <button type="button" disabled={busy || !selected.size} onClick={() => void run(() => {
              download('nexus-kontext.json', serializeAssistantContext(context, selected), 'application/json;charset=utf-8')
              setMessage('Die ausgewählten Einträge wurden als Kontextdatei gespeichert.')
            })}>Kontextdatei speichern ({selected.size})</button>
          </div>
        )}
        <h4><span className="nx-safe-step">2</span> Antwort als JSON-Datei prüfen</h4>
        <div className="nx-assistant-target">
          <div id={workspaceLabel}>
            <small>Geöffneter Workspace</small>
            <strong>{workspaceName}</strong>
            {cloud?.connected && cloud.name !== workspaceName && <small>Verbunden mit „{cloud.name}“</small>}
          </div>
          <label>
            <small>Bereich für neue Einträge</small>
            <select aria-describedby={workspaceLabel} value={target} disabled={busy} onChange={event => {
              setTarget(event.target.value)
              resetPreview()
              clearMessage()
            }}>
              <option value="">Bibliothek</option>
              {missingTarget && <option value={target} disabled>Bereich nicht mehr vorhanden</option>}
              {workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
        </div>
        {target && <small>Kalendertermine und Arbeitsblöcke erscheinen in der gemeinsamen Agenda.</small>}
        <div className="nx-safe-actions">
          <button type="button" disabled={busy || missingTarget} onClick={() => fileInput.current?.click()}>
            <FileUp size={16} /> Nexus-Entwurf aus JSON laden
          </button>
          <input ref={fileInput} hidden type="file" accept=".json,application/json" disabled={busy || missingTarget} onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void loadDraft(file)
          }} />
        </div>
        {draft && <div className="nx-assistant-preview">
          <strong>{draft.title}</strong>
          {preview?.status === 'imported' && <p>Dieser Entwurf wurde bereits übernommen.</p>}
          {preview?.status === 'ready' && (
            <>
              <DraftPreview preview={preview} draft={draft} />
              {preview.notices.length > 0 && (
                <div className="nx-assistant-notices">
                  <strong>Planungshinweise</strong>
                  <ul>{preview.notices.map(notice => <li key={notice.id}>{notice.label} — {notice.message}</li>)}</ul>
                  <label><input type="checkbox" checked={acceptedNotices} disabled={busy} onChange={event => setAcceptedNotices(event.target.checked)} /> Hinweise geprüft und trotzdem übernehmen</label>
                </div>
              )}
              <p>Workspace <strong>{workspaceName}</strong></p>
              <button type="button" className="nx-assistant-confirm" aria-describedby={workspaceLabel} disabled={busy || missingTarget || Boolean(preview.notices.length && !acceptedNotices)} onClick={() => void save()}>
                {agendaOnly ? 'In die gemeinsame Agenda übernehmen' : `In ${preview.destination} übernehmen`}
              </button>
            </>
          )}
          {!preview && <button type="button" disabled={busy || missingTarget} onClick={() => void run(() => review(draft))}>Entwurf prüfen</button>}
        </div>}
        {busy && <div role="status">Bitte warten …<progress aria-label="Planung wird bearbeitet" /></div>}
        {message && <div role="status">{message}</div>}
        {error && <div role="alert">{error}</div>}
      </div>
  )
}
