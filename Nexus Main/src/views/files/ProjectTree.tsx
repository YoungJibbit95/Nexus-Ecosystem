import { useContext, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronRight, Folder, FolderOpen, FolderPlus, RefreshCw } from 'lucide-react'
import { folderPaths, formats, sections, titleFor, type Item, type Section } from '@nexus/core/workspace/documents'
import { WorkspaceSessionContext } from '../../app/WorkspaceSessionContext'
import { editWorkspace, itemRevision, workspaceRecords } from '../../app/workspaceEdits'
import { usePlanning } from '../../store/planningStore'
import { TYPE_META, type FileItem } from './filesTypes'
import { planningSummary } from './planningSummary'
import './ProjectTree.css'

const kinds = { notes: 'note', tasks: 'task', reminders: 'reminder', canvases: 'canvas', events: null, blocks: null } as const

export function ProjectTree({ open, calendar }: { open: (item: FileItem) => void; calendar: () => void }) {
  const session = useContext(WorkspaceSessionContext)
  usePlanning()
  const records = workspaceRecords()
  const [selected, select] = useState('')
  const [folded, fold] = useState(new Set<string>())
  const [name, rename] = useState('')
  const [message, report] = useState('')
  const [busy, setBusy] = useState(false)
  const [limit, setLimit] = useState(100)
  const [filter, search] = useState('')
  const dragging = useRef<{ item: Item; section: Section } | null>(null)
  let paths: Map<string, string>
  try { paths = folderPaths(records.folders) }
  catch { return <p role="alert">Die Ordner sind unvollständig oder enthalten einen Zyklus. Bitte die Zuordnung prüfen.</p> }
  const options = [...paths].sort((a, b) => a[1].localeCompare(b[1], 'de', { numeric: true }))
  const current = paths.get(selected) || ''
  const children = new Set(records.folders.map(f => f.parentId))
  const query = filter.trim().toLocaleLowerCase('de')
  const counts = new Map<string, number>()
  const visible = sections.flatMap(section => records[section].filter(item => {
    const path = paths.get(item.folderId || '') || ''
    counts.set(path, (counts.get(path) || 0) + 1)
    if (!query) return path === current
    return (!current || path === current || path.startsWith(current + '/')) &&
      [titleFor(item), path, formats[section].label, formats[section].suffix].some(value => value.toLocaleLowerCase('de').includes(query))
  })
    .map(item => ({ section, item }))).sort((a, b) => titleFor(a.item).localeCompare(titleFor(b.item), 'de'))
  const calendarEntries = planningSummary(
    visible.filter(row => row.section === 'events').length,
    visible.filter(row => row.section === 'blocks').length,
  )
  function choose(id: string) { select(id); setLimit(100); report(''); search('') }
  async function run(action: () => Promise<string>) {
    if (busy) return
    setBusy(true)
    report('')
    try { report(await action()) }
    catch (error) { report(error instanceof Error ? error.message : 'Änderung fehlgeschlagen.') }
    finally { setBusy(false) }
  }
  async function create() {
    const path = [current, name.trim()].filter(Boolean).join('/')
    const { folderId } = await editWorkspace([], path)
    fold(new Set())
    choose(folderId || '')
    rename('')
    await session?.saveDisk()
    return 'Ordner geöffnet.'
  }
  async function move(section: Section, item: Item, folderId: string) {
    await editWorkspace([{ section, id: item.id, revision: await itemRevision(item), folderId: folderId || null }])
    await session?.saveDisk()
    return titleFor(item) + ' verschoben nach ' + (paths.get(folderId) || 'Projektwurzel')
  }
  function folderTarget(id: string) {
    return {
      onDragOver(event: React.DragEvent) {
        if (dragging.current && !busy) { event.preventDefault(); event.dataTransfer.dropEffect = 'move' }
      },
      onDrop(event: React.DragEvent) {
        event.preventDefault()
        const drag = dragging.current
        dragging.current = null
        if (drag && (drag.item.folderId || '') !== id) void run(() => move(drag.section, drag.item, id))
      },
    }
  }
  return <section className="nx-project" aria-label="Projektbaum">
    <aside aria-label="Projektordner">
      <button type="button" {...folderTarget('')} aria-current={!current} onClick={() => choose('')}><FolderOpen size={16}/> Projektwurzel<small>{counts.get('') || 0}</small></button>
      {options.map(([id, path]) => {
        if ([...folded].some(prefix => path.startsWith(prefix + '/'))) return null
        const hasChildren = children.has(id)
        const closed = folded.has(path)
        const Arrow = closed ? ChevronRight : ChevronDown
        return <div key={id} style={{ paddingLeft: (path.split('/').length - 1) * 18 + (hasChildren ? 0 : 37) }}>
          {hasChildren && <button type="button" aria-label={path + (closed ? ' ausklappen' : ' einklappen')} aria-expanded={!closed}
            onClick={() => { const next = new Set(folded); if (closed) next.delete(path); else next.add(path); fold(next) }}><Arrow size={14}/></button>}
          <button type="button" title={path} {...folderTarget(id)} aria-current={current === path} onClick={() => choose(id)}>
            <Folder size={15}/><span>{path.split('/').pop()}</span><small>{counts.get(path) || 0}</small>
          </button>
        </div>
      })}
    </aside>
    <div className="nx-project-content">
      <header><strong>{current || 'Projektwurzel'}</strong><small role="status">{visible.length} {visible.length === 1 ? 'Dokument' : 'Dokumente'}
        {query ? ' inkl. Unterordner' : ' in diesem Ordner'}{calendarEntries && ' · davon ' + calendarEntries}</small>
        <input type="search" aria-label="Dokumente in Unterordnern suchen" placeholder="Hier und darunter suchen" value={filter}
          onChange={event => { search(event.target.value); setLimit(100) }} />
      </header>
      <form onSubmit={event => { event.preventDefault(); if (name.trim()) void run(create) }}>
        <input aria-label="Neuer Unterordner" placeholder="z. B. Entwicklung/Backend" value={name} onChange={event => rename(event.target.value)} />
        <button type="submit" disabled={!name.trim() || busy}><FolderPlus size={16}/> Ordner anlegen</button>
        {session?.directory && window.api?.fs.organizeDocuments && <button type="button" data-sync-documents disabled={busy}
          onClick={() => void run(async () => 'Abgleich abgeschlossen · ' + (await session.syncDocuments()).imported + ' Änderungen eingelesen')}>
          <RefreshCw size={15}/> {session.documentsEnabled ? 'Dateien abgleichen' : 'Nexus Files aktivieren'}</button>}
      </form>
      {session?.directory && <p>„Nexus Files“ speichert Notizen und Planungsdateien im Workspace-Ordner. Externe Änderungen mit „Dateien abgleichen“ einlesen.</p>}
      <p role="status">{message}</p>
      {!visible.length && <p>{query ? 'Keine passenden Dokumente.' : 'Hier liegen noch keine Dokumente. Ziehe einen Eintrag in den Ordner oder nutze die Ordnerauswahl neben dem Titel.'}</p>}
      {visible.slice(0, limit).map(({ section, item }) => {
        const type = kinds[section]
        const Icon = type ? TYPE_META[type].icon : CalendarDays
        const title = titleFor(item)
        return <div className="nx-project-row" key={section + item.id} draggable={!busy}
          onDragStart={event => { dragging.current = { section, item }; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('application/x-nexus-item', item.id) }}
          onDragEnd={() => { dragging.current = null }}>
          <button type="button" title={title} onClick={() => type ? open({ type, id: item.id, title, updated: item.updated }) : calendar()}>
            <Icon size={16}/><span>{title}</span><small>{formats[section].suffix}</small>
          </button>
          <select aria-label={title + ' verschieben'} value={paths.has(item.folderId || '') ? item.folderId : ''} disabled={busy}
            onChange={event => { const value = event.target.value; void run(() => move(section, item, value)) }}>
            <option value="">Projektwurzel</option>
            {options.map(([id, path]) => <option value={id} key={id}>{path}</option>)}
          </select>
        </div>
      })}
      {visible.length > limit && <button type="button" onClick={() => setLimit(limit + 100)}>Mehr anzeigen</button>}
    </div>
  </section>
}
