import React, { useRef, useState } from 'react'
import { ArrowUpFromLine, ArrowDownToLine, Check, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { CANVAS_MAGIC_HUB_TEMPLATES, type CanvasMagicTemplatePayload } from '@nexus/core/canvas/magicHubTemplates'
import { useCanvas, type Canvas, type CanvasNode, type ProjectStatus } from '../../../store/canvasStore'
import { parseCanvasImportPayload } from '../../../../../Nexus Main/src/views/canvas/canvasExport'
import { MAX_BOARD_BYTES, readBoard } from '../boardTransfer'
import { exportCanvasFile } from '../mobileCanvasActions'
import { STATUS_LABELS } from '../boardModel'
import { getWidgetPreset } from '../mobileCanvasConfig'
import type { ChangeCanvas } from './CanvasInspector'

export function BoardImport({ confirm }: { confirm: (board: Canvas) => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<ReturnType<typeof readBoard>>()
  const [error, report] = useState('')

  async function load(file?: File) {
    if (!file) return
    report('')
    if (!/\.json$/i.test(file.name)) return report('Wähle eine Canvas-JSON-Datei.')
    if (file.size > MAX_BOARD_BYTES) return report('Die Datei darf maximal 10 MB groß sein.')
    setBusy(true)
    try { setPreview(readBoard(await file.text(), parseCanvasImportPayload)) }
    catch (e) { report(e instanceof Error ? e.message : 'Die Datei konnte nicht gelesen werden.') }
    finally { setBusy(false) }
  }
  if (preview) {
    const { board, warnings } = preview
    return <>
      <strong>{board.name}</strong>
      <p>{board.nodes.length} Karten · {board.connections.length} Verbindungen</p>
      <small>Es entsteht eine neue Kopie. Verweise auf Notizen, Aufgaben und andere Quellen benötigen passende Einträge in diesem Workspace.</small>
      {warnings.length > 0 && <small role="status">{warnings.length} Hinweise · {warnings.slice(0, 3).join(' ')}</small>}
      <button className="cb-primary" onClick={() => confirm(board)}>Als neues Canvas importieren</button>
      <button onClick={() => setPreview(undefined)}>Abbrechen</button>
    </>
  }
  return <>
    <input ref={picker} type="file" accept=".json,application/json" hidden aria-label="Canvas-Datei auswählen"
      onChange={event => { void load(event.target.files?.[0]); event.target.value = '' }} />
    <button disabled={busy} onClick={() => picker.current?.click()}><ArrowUpFromLine size={17} />{busy ? 'Wird geprüft…' : 'Canvas-JSON importieren'}</button>
    {error && <p role="alert">{error}</p>}
  </>
}

export function Boards({ board, create, select, change, importBoard }: {
  board: Canvas; importBoard: (board: Canvas) => void; create: () => void; select: (id: string) => void; change: ChangeCanvas
}) {
  const boards = useCanvas(s => s.canvases)
  const [pending, setPending] = useState<Canvas>()
  const [error, setError] = useState('')
  const download = async (format: 'json' | 'md') => {
    try { setError(''); await exportCanvasFile(board, useCanvas.getState().viewport, format) }
    catch (e) { if ((e as Error).name !== 'AbortError') setError('Der Export ist fehlgeschlagen.') }
  }
  if (pending) return <>
    <strong>„{pending.name}“ mit {pending.nodes.length} Karten endgültig löschen?</strong>
    <p>Diese Aktion lässt sich nicht rückgängig machen.</p>
    <div className="cb-grid">
      <button onClick={() => setPending(undefined)}>Abbrechen</button>
      <button className="cb-danger" onClick={() => { useCanvas.getState().deleteCanvas(pending.id); setPending(undefined) }}>Löschen</button>
    </div>
  </>
  return <>
    <label>Aktuelles Canvas<input value={board.name} maxLength={180} onChange={e => change(s => s.renameCanvas(board.id, e.target.value), 'rename')} /></label>
    <div className="cb-grid">
      <button onClick={() => download('json')}><ArrowDownToLine size={17} />JSON</button>
      <button onClick={() => download('md')}><ArrowDownToLine size={17} />Markdown</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <BoardImport confirm={importBoard} />
    <button className="cb-primary" onClick={create}><Plus size={18} />Neues Canvas</button>
    {boards.map(b => <div key={b.id} className="cb-row">
      <button className="cb-fill" aria-current={board.id === b.id} onClick={() => select(b.id)}>
        <span className="cb-copy">{b.name || 'Ohne Titel'}<small>{b.nodes.length} Karten · {b.connections.length} Verbindungen</small></span>
        {b.id === board.id ? <Check size={18} /> : <ChevronRight size={18} />}
      </button>
      <button aria-label={`Canvas ${b.name} löschen`} onClick={() => setPending(b)}><Trash2 size={17} /></button>
    </div>)}
  </>
}

export function Templates({ submit }: { submit: (payload?: CanvasMagicTemplatePayload) => void }) {
  const [form, set] = useState<CanvasMagicTemplatePayload>({ template: 'mindmap', title: '', includeNotes: true, includeTasks: true, aiDepth: 'balanced' })
  const preset = CANVAS_MAGIC_HUB_TEMPLATES[form.template]
  return <>
    <label>Vorlage<select value={form.template} onChange={e => set({ ...form, template: e.target.value as typeof form.template })}>
      {Object.entries(CANVAS_MAGIC_HUB_TEMPLATES).map(([id, option]) => <option key={id} value={id}>{option.label}</option>)}
    </select></label>
    <small>{preset.summary}</small>
    <label>Titel<input placeholder={preset.label} value={form.title} maxLength={200} onChange={e => set({ ...form, title: e.target.value })} /></label>
    {form.template === 'ai-project' && <>
      <label>Projektbeschreibung<textarea rows={4} value={form.aiPrompt || ''} onChange={e => set({ ...form, aiPrompt: e.target.value })} /></label>
      <label>Umfang<select value={form.aiDepth} onChange={e => set({ ...form, aiDepth: e.target.value as typeof form.aiDepth })}>
        <option value="light">Kompakt</option><option value="balanced">Ausgewogen</option><option value="deep">Ausführlich</option>
      </select></label>
    </>}
    <label className="cb-row"><input type="checkbox" checked={form.includeNotes} onChange={e => set({ ...form, includeNotes: e.target.checked })} />Notizen einbeziehen</label>
    <label className="cb-row"><input type="checkbox" checked={form.includeTasks} onChange={e => set({ ...form, includeTasks: e.target.checked })} />Aufgaben einbeziehen</label>
    <button className="cb-primary" onClick={() => submit({ ...form, title: form.title.trim() || preset.label })}>Vorlage einfügen</button>
    <button onClick={() => submit()}>Beispielprojekt mit sieben Karten einfügen</button>
  </>
}

export function Navigator({ nodes, focus, change, trail, clear }: {
  nodes: CanvasNode[]; focus: (id: string) => void; change: ChangeCanvas; trail: string[]; clear: () => void
}) {
  const [query, search] = useState('')
  const [filter, setFilter] = useState('')
  const [order, sort] = useState('type')
  const [picked, pick] = useState<string[]>([])
  const [max, limit] = useState(60)
  const q = query.trim().toLocaleLowerCase()
  const matches = nodes.filter(n => (!filter || (n.pm?.status || 'idea') === filter) &&
    (!q || [n.title, n.content, n.type, getWidgetPreset(n.type).label, n.pm?.owner, n.pm?.priority, n.pm?.status, ...n.pm?.tags || [], ...n.items?.map(i => i.text) || []]
      .some(value => value?.toLocaleLowerCase().includes(q))))
  const ids = new Map(trail.map((id, i) => [id, i]))
  const ordered = order === 'recent' ? matches.filter(n => ids.has(n.id)).sort((a, b) => ids.get(b.id)! - ids.get(a.id)!) :
    order === 'due' ? matches.filter(n => !!n.pm?.dueDate).sort((a, b) => a.pm!.dueDate!.localeCompare(b.pm!.dueDate!)) :
      matches.sort((a, b) => getWidgetPreset(a.type).label.localeCompare(getWidgetPreset(b.type).label))
  return <>
    <input type="search" aria-label="Karten durchsuchen" value={query} onChange={e => search(e.target.value)} placeholder="Titel, Inhalt, Person oder Tag" />
    <div className="cb-grid">
      <select aria-label="Sortierung" value={order} onChange={e => sort(e.target.value)}>
        <option value="type">Kartentyp</option><option value="due">Termine</option><option value="recent">Verlauf</option>
      </select>
      <select aria-label="Status filtern" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">Alle Status</option>
        {Object.entries(STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    {order === 'recent' && !!trail.length && <button onClick={clear}>Verlauf leeren</button>}
    {picked.length > 0 && <div className="cb-row">
      <select aria-label="Status der Auswahl ändern" value="" onChange={e => {
        const status = e.target.value as ProjectStatus
        if (!status) return
        change(s => nodes.filter(n => picked.includes(n.id)).forEach(n => s.updateNode(n.id, { pm: { ...n.pm, status } })))
        pick([])
      }}>
        <option value="">{picked.length} ändern…</option>
        {Object.entries(STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <button onClick={() => pick([])}>Aufheben</button>
    </div>}
    {!ordered.length && <small>Keine passenden Karten.</small>}
    {ordered.slice(0, max).map(n => {
      const { icon: Icon, label } = getWidgetPreset(n.type)
      return <div key={n.id} className="cb-row">
        <label className="cb-box"><input type="checkbox" aria-label={`${n.title} auswählen`} checked={picked.includes(n.id)}
          onChange={e => pick(e.target.checked ? [...picked, n.id] : picked.filter(id => id !== n.id))} /></label>
        <button className="cb-fill" onClick={() => focus(n.id)}><Icon size={18} color={n.color} /><span className="cb-copy">{n.title || 'Ohne Titel'}
          <small>{label} · {STATUS_LABELS[n.pm?.status || 'idea']} {n.pm?.dueDate?.slice(0, 10)}</small>
        </span><ChevronRight size={17} /></button>
      </div>
    })}
    {ordered.length > max && <button onClick={() => limit(max + 60)}>Weitere Karten laden</button>}
  </>
}
