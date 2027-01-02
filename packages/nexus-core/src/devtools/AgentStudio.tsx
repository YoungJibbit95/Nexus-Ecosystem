import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { persistenceRegistry } from '../storage/browserPersistence'
import { workspaceOperation } from '../storage/workspaceOperation'
import type { StudioHostProps } from './AgentStudioHost'
import { AgentVisual } from './AgentVisual'
import { parseVisual, type VisualSpec } from './visualSpec'
import { readProject, projectVisuals, parseStudioFile, visualFileName, type StudioArea } from './studioProject'

type Kind = VisualSpec['kind']
const designs = [
  { id: 'chart', label: 'Status', empty: 'Lege zuerst eine Aufgabe an.', path: 'M4 20V9M12 20V4M20 20v-6' },
  { id: 'graph', label: 'Netz', empty: 'Lege eine Notiz, Aufgabe oder Erinnerung an.', path: 'M5 9V4h5v5ZM15 20v-5h5v5ZM10 7h8v8M4 15h5v5H4ZM7 9v6' },
  { id: 'timeline', label: 'Fristen', empty: 'Keine offenen Fristen oder Erinnerungen verfügbar.', path: 'M3 5h4v4H3ZM3 15h4v4H3ZM11 7h10M11 17h7M5 9v6' },
  { id: 'prototype', label: 'Prototyp', empty: 'Vorschau nicht verfügbar.', path: 'M7 3h10v18H7ZM11 17h2M7 7h10' },
] as const
const icons = {
  refresh: 'M20 12a8 8 0 1 1-3-6l3 3m0-6v6h-6',
  folder: 'M3 5h7l3 3h8v11H3Z',
  edit: 'M4 16 17 3l4 4L8 20H4ZM14 6l4 4',
  spark: 'M10 4l2.4 6.6L19 13l-6.6 2.4L10 22l-2.4-6.6L1 13l6.6-2.4ZM19 2v6m-3-3h6',
  save: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
}

function Icon({ path }: { path: string }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
    strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
}

type Snapshot = { areas: Set<StudioArea>; data: ReturnType<typeof readProject> }
const areas: StudioArea[] = ['code','tasks','reminders','notes']

export default function AgentStudio({ spec, start, name, authorize, getState }: StudioHostProps & { spec?: VisualSpec; start?: 'project' }) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [model] = useState(() => parseVisual(spec))
  const [source, setSource] = useState<Kind>(start === 'project' ? model?.kind ?? 'graph' : 'chart')
  const [custom, setCustom] = useState(start === 'project' ? null : model)
  const [draft, setDraft] = useState(model)
  const initialized = useRef(false)
  const [panel, setPanel] = useState<'library' | 'edit'>()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const lock = useRef(false)
  const live = useRef(false)
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])

  useEffect(() => {
    let stale = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let permitted: Set<StudioArea> | undefined
    let observed: WeakSet<object> | undefined
    function read(force = false) {
      if (stale || !permitted || workspaceOperation.isActive()) return
      const current = getState()
      // Both clients use immutable collection updates and the shared persistence registry.
      // Ignore unrelated writes without retaining note bodies or reading unapproved areas.
      const inputs = [...permitted].map(area => current[area === 'code' ? 'codes' : area])
      if (!force && observed && inputs.every(items => observed?.has(items))) return
      const data = readProject(current, permitted)
      observed = new WeakSet<object>(inputs)
      if (!initialized.current && !model && !data.tasks.length) {
        setSource(data.reminders.length || data.notes.length ? 'graph' : 'prototype')
      }
      initialized.current = true
      setSnapshot({data, areas: permitted})
      setLoading(false)
    }
    const schedule = () => {
      if (timer !== undefined || stale) return
      timer = setTimeout(() => {
        timer = undefined
        read()
      }, 100)
    }
    const unsubscribe = persistenceRegistry.subscribe(schedule)
    const stop = workspaceOperation.subscribe(schedule)
    window.addEventListener('focus', schedule)
    document.addEventListener('visibilitychange', schedule)
    setLoading(true)
    void Promise.all(areas.map(area => authorize(area).catch(() => false))).then(access => {
      if (stale) return
      permitted = new Set(areas.filter((_, i) => access[i]))
      read(true)
    }).catch(() => {
      if (stale) return
      setSnapshot(undefined)
      setMessage('Projekt nicht verfügbar. Bitte aktualisieren.')
      setLoading(false)
    })
    return () => {
      stale = true
      clearTimeout(timer)
      unsubscribe()
      stop()
      window.removeEventListener('focus', schedule)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [authorize, getState, refresh, model])

  const views = useMemo(() => snapshot && projectVisuals(snapshot.data, name, model), [snapshot, name, model])
  const active = custom || views?.[source]
  const files = snapshot?.data.codes ?? []
  const canSave = snapshot?.areas.has('code')
  const editing = panel === 'edit'
  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = 0 }, [panel, source, custom])

  function show(next: VisualSpec | null) {
    setPanel(undefined)
    setMessage('')
    if (next && next !== model) setDraft(next)
    setCustom(next)
  }

  function updateProject() {
    if (custom?.kind === 'graph') {
      setSource('graph')
      show(null)
    }
    setMessage('')
    setRefresh(n => n + 1)
  }

  async function save(visual: VisualSpec) {
    if (lock.current || !canSave || workspaceOperation.isActive()) return
    lock.current = true
    setSaving(true)
    setMessage('')
    try {
      if (!await persistenceRegistry.flush() || !live.current || workspaceOperation.isActive() ||
          !await authorize('code') || !live.current || workspaceOperation.isActive()) {
        setMessage('Speichern gerade nicht möglich. Prüfe den Zugriff auf Code und den Speicher.')
        return
      }
      if (!custom && snapshot) {
        const current = projectVisuals(readProject(getState(), snapshot.areas), name, model)[source]
        if (JSON.stringify(current) !== JSON.stringify(visual)) {
          setMessage('Das Projekt hat sich geändert. Prüfe die aktualisierte Vorschau vor dem Speichern.')
          setRefresh(n => n + 1)
          return
        }
      }
      const filename = visualFileName(visual, crypto.randomUUID())
      getState().addCode(filename, 'json', {content: JSON.stringify(visual, null, 2), background: true})
      if (await persistenceRegistry.flush()) {
        if (!live.current) return
        window.dispatchEvent(new Event('nexus-cloud-sync'))
        setMessage('Neue Version in Code gespeichert.')
      } else {
        setMessage('In Code angelegt. Lokale Speicherung noch nicht bestätigt.')
      }
      if (live.current) setRefresh(n => n + 1)
    } catch { setMessage('Speicherung nicht bestätigt. Bitte zuerst in Code nachsehen.') }
    finally { lock.current = false; setSaving(false) }
  }

  async function copyPrompt(kind: Kind) {
    const goals = {
      chart: 'den aktuellen Fortschritt als Balkendiagramm',
      graph: 'die wichtigsten Zusammenhänge als Netz mit beschrifteten Verbindungen',
      timeline: 'einen Zeitplan mit offenen Fristen und Meilensteinen',
      prototype: 'einen klickbaren UI-Prototyp mit Übersicht und Detailansicht',
    }
    const prompt = 'Erstelle für das Agentenstudio ' + goals[kind] +
      '. Nutze nur freigegebene Projektdaten. Frage bei fehlenden Angaben nach und ändere keine Einträge.'
    try {
      await navigator.clipboard.writeText(prompt)
      setMessage('Nur der Auftrag wurde kopiert. Für freigegebene Daten in ChatGPT „Nexus Main“ wählen und den Workspace prüfen.')
    } catch { setMessage('Kein Zugriff auf die Zwischenablage.') }
  }

  return <>
    <div className="ns-strip" role="group" aria-label="Ansicht aus dem Projekt">
      {designs.map(d => <button key={d.id} type="button" aria-pressed={!custom && source === d.id}
        disabled={editing || saving} onClick={() => { setSource(d.id); show(null) }}>
        <Icon path={d.path}/>{d.label}
      </button>)}
      <button type="button" aria-label="Projekt aktualisieren" title="Projekt aktualisieren" disabled={loading || editing || saving}
        onClick={updateProject}><Icon path={icons.refresh}/></button>
    </div>
    <div ref={scroll} className="ns-scroll">
      {!panel && (custom || model || draft || source === 'graph') && <div className="ns-origin" data-local={!custom}>
        <span>{custom ? (custom === model ? 'Modell-Momentaufnahme' : 'Entwurf · Momentaufnahme')
          : loading ? 'Projekt wird gelesen …' : source === 'graph' ? 'Aktuelle lokale Projektkarte' : 'Aktuelle lokale Ansicht'}</span>
        {custom?.kind === 'graph'
          ? <button type="button" disabled={saving || loading} onClick={updateProject}>Zur Projektkarte</button>
          : !custom && draft && <button type="button" disabled={saving} onClick={() => show(draft)}>
            {draft === model ? 'Zum Agentenentwurf' : 'Zum Entwurf'}
          </button>}
      </div>}
      {editing ? <Editor initial={active ?? null} apply={show} cancel={() => setPanel(undefined)} />
        : panel === 'library' ? <section className="ns-library" aria-label="Gespeicherte Entwürfe">
          {model && model !== draft && model !== custom && <button type="button" onClick={() => show(model)}>
            <Icon path={icons.spark}/><span>Modell-Momentaufnahme · {model.title}</span>
          </button>}
          {draft && draft !== custom && <button type="button" onClick={() => show(draft)}>
            <Icon path={icons.edit}/><span>Zum Entwurf zurück · {draft.title}</span>
          </button>}
          <h3>In diesem Workspace</h3>
          {!canSave ? <p>Für die Ablage ist Zugriff auf Code erforderlich.</p>
            : !files.length ? <p>Speichere eine Ansicht in Code, um sie später hier wieder zu öffnen.</p>
            : files.map(file => <button type="button" key={file.id} onClick={() => {
              const parsed = parseStudioFile(file.content)
              if (parsed) show(parsed)
              else setMessage('Die Datei ist beschädigt oder hat ein unbekanntes Format.')
            }}>
              <Icon path={icons.folder}/><span>{file.name.replace(/\.nexus-visual\.json$/, '')}</span>
              <time>{new Date(file.updated).toLocaleDateString('de-DE')}</time>
            </button>)}
        </section> : active ? <AgentVisual spec={active} local={!custom} />
          : <p className="ns-wait">{loading ? 'Projekt wird gelesen …' : designs.find(d => d.id === source)?.empty}</p>}
    </div>
    {!editing && <footer className="ns-controls">
      <p role="status">{message || (panel ? 'Gespeicherte Versionen öffnen sich als eigene Vorschau.'
        : custom ? (custom.kind === 'graph' ? 'Fester Stand · Die Projektkarte wird lokal aktualisiert.' : 'Entwurf · Speichern legt eine neue Datei an.')
        : source === 'graph' ? 'Lokale Projektkarte · Automatisch aktualisiert, ohne ChatGPT-Plugins.'
        : 'Lokale Vorschau · Ohne ChatGPT-Plugins oder Änderungen am Projekt.')}</p>
      <div>
        <button type="button" aria-pressed={!!panel} disabled={saving} onClick={() => {
          setPanel(panel ? undefined : 'library')
          setMessage('')
        }}><Icon path={icons.folder}/>{panel ? 'Zurück' : 'Ablage'}</button>
        {!panel && <>
          <button type="button" disabled={saving} onClick={() => { setPanel('edit'); setMessage('') }}>
            <Icon path={icons.edit}/>{active ? 'Bearbeiten' : 'Import'}</button>
          <button type="button" onClick={() => void copyPrompt(active?.kind ?? source)}>
            <Icon path={icons.spark}/>Auftrag kopieren</button>
          {canSave && active && <button type="button" className="ns-primary" disabled={loading || saving} onClick={() => void save(active)}>
            <Icon path={icons.save}/>{saving ? 'Speichert …' : 'In Code speichern'}</button>}
        </>}
      </div>
    </footer>}
  </>
}

function Editor({initial, apply, cancel}: { initial: VisualSpec | null; apply: (next: VisualSpec) => void; cancel: () => void }) {
  const [text, setText] = useState(() => initial ? JSON.stringify(initial, null, 2) : '')
  const [advanced, setAdvanced] = useState(!initial)
  const [draft, setDraft] = useState(initial)
  const [index, setIndex] = useState(0)
  const [blockIndex, setBlockIndex] = useState(0)
  const [error, setError] = useState(false)
  const rows = draft?.kind === 'graph' ? draft.nodes : draft?.kind === 'prototype' ? draft.screens : draft?.items
  const row = rows?.[index]
  const screen = draft?.kind === 'prototype' ? draft.screens[index] : undefined
  const block = screen?.blocks[blockIndex]
  function patchBlock(key: 'label' | 'detail' | 'target', value: string) {
    if (draft?.kind !== 'prototype') return
    const copy = structuredClone(draft)
    const field = copy.screens[index].blocks[blockIndex]
    if (key !== 'label' && !value) delete field[key]
    else field[key] = value
    setDraft(copy)
  }
  function patch(changes: {label?:string; title?:string; value?:number; date?:string}) {
    if (!draft || !rows) return
    const copy = structuredClone(draft)
    const field = copy.kind === 'graph' ? copy.nodes : copy.kind === 'prototype' ? copy.screens : copy.items
    Object.assign(field[index], changes)
    setDraft(copy)
  }

  return <form className="ns-editor" onSubmit={e => {
    e.preventDefault()
    const parsed = advanced ? parseStudioFile(text) : parseVisual(draft)
    if (parsed) apply(parsed)
    else setError(true)
  }}>
    <h3>Entwurf bearbeiten</h3>
    {advanced ? <label>Visualisierung als JSON
      <textarea maxLength={64000} value={text} onChange={e => setText(e.currentTarget.value)}
        spellCheck={false} autoCorrect="off" autoCapitalize="none" placeholder="JSON des Agentenstudios einfügen" />
    </label> : draft && <div>
      <label>Titel<input maxLength={100} required value={draft.title} onChange={e => setDraft({...draft,title:e.currentTarget.value})}/></label>
      {row && <>
        <label>{draft.kind === 'prototype' ? 'Bildschirm' : 'Eintrag'}
          <select value={index} onChange={e => { setIndex(Number(e.currentTarget.value)); setBlockIndex(0) }}>
            {rows.map((r,i) => <option key={i} value={i}>{i+1} · {'label' in r ? r.label : r.title}</option>)}
          </select>
        </label>
        <label>Beschriftung<input maxLength={100} required value={'label' in row ? row.label : row.title}
          onChange={e => patch('label' in row ? {label:e.currentTarget.value} : {title:e.currentTarget.value})}/></label>
        {block && screen && draft.kind === 'prototype' && <>
          <label>Baustein<select value={blockIndex} onChange={e => setBlockIndex(Number(e.currentTarget.value))}>
            {screen.blocks.map((b,i) => <option key={i} value={i}>{i+1} · {b.label}</option>)}
          </select></label>
          <label>Text<input maxLength={100} required value={block.label} onChange={e => patchBlock('label', e.currentTarget.value)}/></label>
          <label>Detail<input maxLength={280} value={block.detail ?? ''} onChange={e => patchBlock('detail', e.currentTarget.value)}/></label>
          {(block.kind === 'button' || block.kind === 'card') && <label>Bei Auswahl öffnen
            <select value={block.target ?? ''} onChange={e => patchBlock('target', e.currentTarget.value)}>
              <option value="">Kein Wechsel</option>
              {draft.screens.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>}
        </>}
        {'value' in row && <label>Wert<input type="number" step="any" required value={Number.isFinite(row.value) ? row.value : ''}
          onChange={e => patch({value:e.currentTarget.valueAsNumber})}/></label>}
        {'date' in row && <label>Zeitpunkt<input maxLength={100} required value={row.date} onChange={e => patch({date:e.currentTarget.value})}/></label>}
      </>}
    </div>}
    {error && <p role="alert">Entwurf ungültig. Prüfe Texte, Werte, Verbindungen und das JSON-Format.</p>}
    <div className="ns-editor-buttons">
      <button type="button" onClick={cancel}>Abbrechen</button>
      {!advanced && <button type="button" onClick={() => {
        setText(JSON.stringify(draft, null, 2))
        setAdvanced(true)
        setError(false)
      }}>JSON bearbeiten</button>}
      <button className="ns-primary" type="submit">Vorschau übernehmen</button>
    </div>
  </form>
}
