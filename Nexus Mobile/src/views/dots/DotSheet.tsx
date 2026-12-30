import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, ChevronLeft, Copy, Eye, Layers, Mail, Pencil, Share2, X } from 'lucide-react'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { applicationCommands } from '../../app/applicationCommands'
import { useApp } from '../../store/appStore'
import { usePlanning } from '../../store/planningStore'
import { useCanvas } from '../../store/canvasStore'
import { MobileSheet } from '../../components/mobile/MobileViewContract'
import type { View } from '../../components/Sidebar'
import { openMobileContext } from '../product/MobileContext'
import { TaskEditor } from '../tasks/TaskEditor'
import '../planning/planner.css'
import { DotAddress, readDotAddress } from './DotAddress'
import { dotMailDraft, dotRequest, planRequest, dotUrl, offerRequest, webTools, type DotSource } from './dotHandoff'

const PlanImport = React.lazy(() => import('../plans/PlanImport').then(module => ({ default: module.PlanImport })))

type Props = { authorize: (view: View) => Promise<boolean>; available: View[]; view: View; navigate: (id: View) => void; close: () => void }
const names = { tasks: 'Aufgabe', reminders: 'Erinnerung', notes: 'Notiz', calendar: 'Termin', canvas: 'Canvas' }
type Kind = keyof typeof names
const choices = Object.keys(names) as Kind[]
const instructions = [
  ['Planen', 'Schlage eine realistische Reihenfolge mit Zeitfenstern vor. Zeige mögliche Konflikte und frage vor Änderungen nach.'],
  ['Zusammenfassen', 'Fasse die wichtigsten Punkte zusammen und nenne offene Fragen.'],
  ['Schritte', 'Erstelle eine kurze Liste konkreter nächster Schritte. Nenne fehlende Informationen.'],
]
const stamp = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
const when = (value?: string) => !value || !Number.isFinite(Date.parse(value)) ? undefined :
  value.length === 10 ? value.split('-').reverse().join('.') : stamp.format(new Date(value))

function SourcePicker({ available, view, chosen, update }: Pick<Props, 'available' | 'view'> & {
  chosen: DotSource[]; update: (items: DotSource[]) => void
}) {
  const sources = choices.filter(kind => available.includes(kind))
  const [kind, pick] = useState<Kind>(sources.find(id => id === view) || sources[0])
  const [query, search] = useState('')
  const [limit, more] = useState(12)
  const tasks = useApp(s => s.tasks)
  const reminders = useApp(s => s.reminders)
  const notes = useApp(s => s.notes)
  const active = useApp(s => s.activeNoteId)
  const canvases = useCanvas(s => s.canvases)
  const { events } = usePlanning()
  const items = useMemo(() => {
    if (!sources.includes(kind)) return []
    const make = (id: string, title: string, date?: string, text?: string): DotSource => ({
      key: JSON.stringify([kind, id]), label: names[kind], title: title || 'Ohne Titel', when: date, text,
    })
    switch (kind) {
      case 'tasks': return tasks.map(t => make(t.id, t.title, [t.status === 'done' ? 'Erledigt' : t.status === 'doing' ? 'Aktiv' : 'Offen', when(t.deadline)].filter(Boolean).join(' · '),
        [t.desc, t.notes, ...(t.subtasks || []).map(sub => (sub.done ? '[x] ' : '[ ] ') + sub.title)].filter(Boolean).join('\n')))
      case 'notes': return notes.map(n => make(n.id, n.title, undefined, n.content)).sort((a,b) => Number(b.key === JSON.stringify(['notes', active])) - Number(a.key === JSON.stringify(['notes', active])))
      case 'reminders': return reminders.map(r => make(r.id, r.title, when(r.snoozeUntil || r.datetime), [r.msg, r.notes].filter(Boolean).join('\n')))
      case 'calendar': return events.map(e => make(e.id, e.title, [when(e.start), when(e.end)].join(' – ')))
      case 'canvas': return canvases.map(c => make(c.id, c.name, undefined, c.nodes.map(n => n.title).filter(Boolean).join('\n')))
    }
  }, [tasks, reminders, notes, active, canvases, events, kind, available])
  const results = items.filter(item => item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  if (!sources.length) return null
  return <details className="nn-choices">
    <summary><strong>Inhalte · {chosen.length} von 8</strong><span><Pencil size={15}/>{chosen.length ? 'Ändern' : 'Auswählen'}</span></summary>
    <div className="nd-filter">
      <select aria-label="Quelle" value={kind} onChange={event => { pick(event.target.value as Kind); search(''); more(12) }}>
        {sources.map(id => <option key={id} value={id}>{names[id]}</option>)}
      </select>
      <input type="search" aria-label="Titel suchen" placeholder="Titel suchen" value={query} onChange={e => { search(e.target.value); more(12) }}/>
    </div>
    {!results.length && <p>Keine passenden Einträge</p>}
    {results.slice(0, limit).map(item => {
      const picked = chosen.some(entry => entry.key === item.key)
      return <button key={item.key} aria-pressed={picked} className="nd-item" disabled={!picked && chosen.length >= 8}
        onClick={() => update(picked ? chosen.filter(entry => entry.key !== item.key) : [...chosen, item])}>
        <span>{item.title}{item.when && <small>{item.when}</small>}</span>{picked && <Check size={18}/>}
      </button>
    })}
    {results.length > limit && <button onClick={() => more(limit + 12)}>Weitere anzeigen</button>}
  </details>
}

function BrowserOffer({ text }: { text: string }) {
  const [state, set] = useState<'idle' | 'active' | 'failed'>('idle')
  const stop = useRef<() => void>(undefined)
  useEffect(() => {
    set('idle')
    return () => { stop.current?.() }
  }, [text])
  const tools = webTools()
  if (!tools) return null
  return <details><summary>Browser-Assistenten · WebMCP</summary>
    <p>Bei Freigabe können kompatible Assistenten in diesem Tab die Vorschau drei Minuten lang lesen. Beim Bearbeiten oder Schließen endet der Zugriff. Der Browser bestätigt keine Dot-Identität.</p>
    {state === 'active' ? <button onClick={() => { stop.current?.(); set('idle') }}>Freigabe beenden</button> :
      <button disabled={!text.trim()} onClick={() => {
        set('active')
        stop.current = offerRequest(tools, text, failed => set(failed ? 'failed' : 'idle'))
      }}>Vorschau kurz freigeben</button>}
    {state === 'failed' && <p role="alert">WebMCP ist hier nicht verfügbar. Kopiere den Auftrag.</p>}
  </details>
}

export function DotSheet({ authorize, view, available, close, navigate }: Props) {
  const sheet = useRef<HTMLDivElement>(null)
  const [planText, setPlanText] = useState('')
  const [page, change] = useState<'draft' | 'preview' | 'reply' | 'plan'>('draft')
  const [asPlan, requestPlan] = useState(false)
  const [instruction, edit] = useState('')
  const [chosen, select] = useState<DotSource[]>([])
  const [include, details] = useState(false)
  const [preview, write] = useState('')
  const [revised, revise] = useState(false)
  const [address, setAddress] = useState(readDotAddress)
  const [notice, notify] = useState('')
  const [reply, setReply] = useState('')
  const [title, setTitle] = useState('')
  const [task, setTask] = useState(false)
  const [busy, setBusy] = useState(false)
  const key = useRef('')
  const textBox = useRef<HTMLTextAreaElement>(null)
  const mailto = dotMailDraft(address, preview)
  useLayoutEffect(() => {
    sheet.current?.parentElement?.scrollTo(0, 0)
  }, [page, task])
  const go = (next: typeof page) => { notify(''); change(next) }
  const exit = () => {
    if (busy) return
    if ((planText.trim() || reply.trim() || instruction.trim() || preview.trim()) && !window.confirm('Ungespeicherte Eingaben verwerfen?')) return
    close()
  }
  async function copy() {
    try { await navigator.clipboard.writeText(preview); notify('Kopiert. Füge den Auftrag im Chat mit deinem Dot ein.') }
    catch { textBox.current?.focus(); textBox.current?.select(); notify('Text markiert. Bitte über das Systemmenü kopieren.') }
  }
  async function saveNote() {
    if (busy || workspaceOperation.isActive()) return
    setBusy(true)
    try {
      key.current ||= crypto.randomUUID()
      const result = await applicationCommands.execute({ kind: 'capture-note', expected: applicationCommands.expected(),
        key: 'dot-reply:' + key.current, fields: { title: title.trim(), content: reply, tags: ['dots'] } })
      if (result.ok === false) { notify(result.message); return }
      close()
      openMobileContext({ kind: 'note', id: result.id }, navigate)
    } catch { notify('Speichern fehlgeschlagen. Die Antwort bleibt hier geöffnet.') }
    finally { setBusy(false) }
  }
  if (task) return <TaskEditor prefill={{ title: title.trim(), desc: reply }} onClose={() => setTask(false)}
    onSaved={() => { close(); navigate('tasks') }} frozen={workspaceOperation.isActive()}/>
  return <MobileSheet open onClose={exit} title="ChatGPT Dots" maxHeight="94dvh">
    <div ref={sheet} className="nx-dots nd-sheet">
      <div className="nx-dots-tabs">
        <button aria-pressed={page === 'draft' || page === 'preview'} disabled={busy} onClick={() => { if (page === 'reply' || page === 'plan') go(preview ? 'preview' : 'draft') }}>Auftrag</button>
        <button aria-pressed={page === 'reply'} disabled={busy} onClick={() => go('reply')}>Antwort</button>
        <button aria-pressed={page === 'plan'} disabled={busy} onClick={() => go('plan')}>Plan</button>
      </div>
      {page === 'plan' ? <React.Suspense fallback={<p role="status">Planimport wird geladen …</p>}><PlanImport authorize={authorize} available={available} initialText={planText} onTextChange={setPlanText} onBusy={setBusy}/></React.Suspense> : page === 'draft' ? <>
        <label>Was soll dein Dot tun?
          <textarea rows={3} value={instruction} placeholder="Schlage einen Plan für morgen vor …" onChange={e => edit(e.target.value)}/>
        </label>
        <div className="nd-actions nn-instructions">{instructions.map(([label, prompt]) => <button key={label} onClick={() => edit(instruction ? instruction + '\n' + prompt : prompt)}>{label}</button>)}</div>
        <SourcePicker available={available} view={view} chosen={chosen} update={select}/>
        {chosen.map(item => <button key={item.key} className="nd-item nn-selected" aria-label={item.title + ' entfernen'}
          onClick={() => select(chosen.filter(entry => entry !== item))}><Layers size={18}/><span>{item.title}<small>{item.label}</small></span><X size={18}/></button>)}
        {chosen.length > 0 && <label className="nd-check"><input type="checkbox" checked={include} onChange={e => details(e.target.checked)}/>Auch Texte, Unteraufgaben und Kartentitel einfügen</label>}
        <label className="nd-check"><input type="checkbox" checked={asPlan} onChange={event => requestPlan(event.target.checked)}/>Nexus-Plan anfordern</label>
        {asPlan && <p>Die Vorschau enthält eine JSON-Vorlage mit deiner Zeitzone. Füge die Antwort unter „Plan“ ein und prüfe sie vor dem Import.</p>}
        <p className="nn-guidance"><Eye size={18}/>Prüfe zuerst die Vorschau. Erst danach entscheidest du über die Übergabe an ChatGPT.</p>
        <button className="nd-main" disabled={!instruction.trim()} onClick={() => { if (revised && !window.confirm('Bearbeitete Vorschau durch die neue Auswahl ersetzen?')) return
          const prompt = asPlan ? instruction.trim() + '\n\n' + planRequest(available, crypto.randomUUID(),
            Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') : instruction
          write(dotRequest(prompt, chosen, include))
          revise(false)
          go('preview') }}><ArrowRight size={18}/>Vorschau prüfen</button>
      </> : page === 'preview' ? <>
        <button onClick={() => go('draft')}><ChevronLeft size={17}/> Auswahl ändern</button>
        <label>Dein Auftrag<textarea ref={textBox} rows={7} value={preview} onChange={event => { write(event.target.value); revise(true); notify('') }}/></label>
        <div className="nd-actions">
          <button disabled={!preview.trim()} className="nd-main" onClick={copy}><Copy size={17}/>Kopieren</button>
          {typeof navigator.share === 'function' && <button disabled={!preview.trim()} onClick={async () => {
            try { await navigator.share({ text: preview }) }
            catch (err) { if ((err as Error)?.name !== 'AbortError') notify('Teilen nicht möglich. Kopiere den Text.') }
          }}><Share2 size={17}/>Teilen</button>}
          <a target="_blank" rel="noopener noreferrer" href={dotUrl}>Dots öffnen <ArrowUpRight size={17}/></a>
        </div>
        {address && <p>Empfänger für den Mailentwurf <strong>{address}</strong></p>}
        {mailto ? <a href={mailto}><Mail size={18}/>Mailentwurf öffnen</a> :
          address && preview.trim() ? <p>Der Auftrag ist zu lang für einen Mail-Link. Kürze oder kopiere ihn.</p> : null}
        <details><summary>{address ? 'Adresse ändern' : 'Dot-Adresse für Mail einrichten'}</summary><DotAddress changed={setAddress}/></details>
        <BrowserOffer text={preview}/>
      </> : <>
        <p>Füge die Antwort deines Dots ein. Du kannst sie bearbeiten und als Notiz speichern oder in den Aufgabeneditor übernehmen.</p>
        <label>Titel<input value={title} disabled={busy} onChange={e => setTitle(e.target.value)}/></label>
        <label>Antwort einfügen<textarea rows={6} disabled={busy} value={reply} onChange={e => setReply(e.target.value)}/></label>
        {available.includes('notes') && <button className="nd-main" disabled={busy || !title.trim() || !reply.trim()} onClick={saveNote}>Als Notiz speichern</button>}
        {available.includes('tasks') && <button disabled={busy || !title.trim() || !reply.trim()} onClick={() => {
          if (workspaceOperation.isActive()) return
          setTask(true)
        }}>Als Aufgabe vorbereiten</button>}
      </>}
      {notice && <p role="status">{notice}</p>}
    </div>
  </MobileSheet>
}
