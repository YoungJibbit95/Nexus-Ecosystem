import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownUp, ArrowLeft, ArrowUpRight, Check, ChevronDown, Download, Ellipsis, FilePlus2,
  FileUp, Folder, FolderInput, FolderPlus, Grid2X2, Layers, List, Pencil, Pin, PinOff, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { shallow } from 'zustand/shallow'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { openProductTarget } from '../app/useProductNavigation'
import { useActiveViewCommandScope, isViewCommandScopeActive } from '../app/ViewCommandScope'
import { MobileSheet, MobileViewHeader } from '../components/mobile/MobileViewContract'
import { useApp } from '../store/appStore'
import { useCanvas } from '../store/canvasStore'
import { useWorkspaces, type Workspace } from '../store/workspaceStore'
import { MobileContextUsage, MobileTaskContext, openMobileContext } from './product/MobileContext'
import { NavigationNotice, type Navigate } from './product/MobileProductParts'
import { downloadCodeArchiveFile } from './codeArchive'
import { CollectionEditor, FileCard, FolderEditor, FolderSelect } from './files/MobileFilesUiParts'
import { ExchangeSheet } from './files/ExchangeSheet'
import { folderTrail, inCollection, libraryResults, type LibraryFilter } from './files/libraryModel'
import { TYPE_META, type FileItem, type ItemType, type SmartViewMode, type ViewMode } from './files/mobileFilesTypes'
import './files/mobileFiles.css'

const scopes = {
  all: 'Bibliothek', recent: 'Letzte 7 Tage', pinned: 'Angeheftet', unassigned: 'Ohne Sammlung', workspace: 'Sammlung',
}
const sheets = {
  scope: 'Bereich auswählen', filters: 'Filtern und sortieren', new: 'Hinzufügen',
  folder: 'Ordner', item: 'Dateidetails', move: 'Verschieben', assign: 'Sammlungen zuordnen',
  collection: 'Sammlung', note: 'Neue Notiz', exchange: 'Austausch',
}
const initial: LibraryFilter = { scope: 'all', order: 'updated', type: 'all', folder: undefined, query: '' }
const itemTypes = Object.keys(TYPE_META) as ItemType[]
const pageSize = 60

export function FilesView({ setView }: { setView?: Navigate } = {}) {
  const active = useActiveViewCommandScope()
  const { notes, codes, tasks, reminders, folders } = useApp(store => ({
    notes: store.notes, codes: store.codes, tasks: store.tasks, reminders: store.reminders, folders: store.folders,
  }), shallow)
  const canvases = useCanvas(store => store.canvases)
  const { workspaces, activeWorkspaceId, setActive, addItemToWorkspace, removeItemFromWorkspace } = useWorkspaces()
  const collection = workspaces.find(item => item.id === activeWorkspaceId)
  const [filter, setFilter] = useState(initial)
  const [layout, setLayout] = useState<ViewMode>('list')
  const [sheet, setSheet] = useState<keyof typeof sheets | null>(null)
  const [folderId, setFolderId] = useState<string>()
  const [collectionId, setCollectionId] = useState<string>()
  const [selection, setSelection] = useState<FileItem>()
  const [destination, setDestination] = useState<string | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const search = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const query = useDeferredValue(filter.query)
  const folder = folders.find(item => item.id === filter.folder)
  const editedFolder = folders.find(item => item.id === folderId)
  const editedCollection = workspaces.find(item => item.id === collectionId)
  const scope = filter.scope === 'workspace' && !collection ? 'all' : filter.scope
  const scopeTitle = scope === 'workspace' ? collection!.name : scopes[scope]

  const items = useMemo((): FileItem[] => [
    ...notes.map((n): FileItem => ({ id: n.id, type: 'note', title: n.title || 'Ohne Titel', updated: n.updated || n.created,
      preview: n.content.slice(0, 250), folderId: n.folderId, pinned: n.pinned, tags: n.tags })),
    ...codes.map((c): FileItem => ({ id: c.id, type: 'code', title: c.name, updated: c.updated || c.created,
      preview: c.lang, folderId: c.folderId, pinned: c.pinned })),
    ...tasks.map((task): FileItem => ({ id: task.id, type: 'task', title: task.title, updated: task.updated || task.created,
      preview: task.desc?.slice(0, 250), tags: task.tags, folderId: task.folderId })),
    ...reminders.map((r): FileItem => ({ id: r.id, type: 'reminder', title: r.title, updated: r.datetime,
      preview: r.msg?.slice(0, 250), folderId: r.folderId })),
    ...canvases.map((c): FileItem => ({ id: c.id, type: 'canvas', title: c.name || 'Ohne Titel', updated: c.updated || c.created,
      preview: c.nodes.length + ' Elemente · ' + c.connections.length + ' Verbindungen' })),
  ], [notes, codes, tasks, reminders, canvases])
  const result = useMemo(() => libraryResults(items, { ...filter, query, scope }, workspaces, collection),
    [filter, query, scope, workspaces, collection, items])
  const selected = selection && items.find(item => item.id === selection.id && item.type === selection.type)
  const sortedFolders = useMemo(() => [...folders].sort((a, b) => a.name.localeCompare(b.name, 'de')), [folders])
  const children = sortedFolders.filter(child => {
    if (scope !== 'all' || filter.type !== 'all') return false
    if (query.trim()) return filter.folder === undefined && child.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
    return filter.folder !== null && child.parentId === (filter.folder ?? null)
  })
  const folderEmpty = !items.some(item => item.folderId === folderId) && !folders.some(item => item.parentId === folderId)
  const trail = folderTrail(folders, filter.folder)
  const close = () => setSheet(null)
  const update = (patch: Partial<LibraryFilter>) => setFilter(previous => ({ ...previous, ...patch }))
  function reset() { setFilter(initial); setError('') }
  function browse(id?: string | null) {
    setFilter({ ...initial, order: filter.order, folder: id })
    close()
  }
  function changeScope(next: SmartViewMode, selected?: Workspace) {
    if (selected) setActive(selected.id)
    setFilter({ ...initial, order: filter.order, scope: next })
    close()
  }

  useEffect(() => { if (!active) close() }, [active])
  useEffect(() => {
    setLimit(pageSize)
    root.current?.scrollTo(0, 0)
  }, [filter])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isViewCommandScopeActive(active) || event.defaultPrevented || event.isComposing || sheet) return
      const key = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (key === 'f') { event.preventDefault(); search.current?.focus(); search.current?.select() }
        return
      }
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true]')) return
      if (/^[1-6]$/.test(key)) update({ type: itemTypes[Number(key) - 2] || 'all' })
      else if (key === 'g') setLayout(previous => previous === 'list' ? 'grid' : 'list')
      else if (key === 'r') update({ scope: 'recent' })
      else if (key === 'u') update({ scope: 'unassigned' })
      else if (key === 'w') update({ scope: collection ? 'workspace' : 'all' })
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, collection, sheet])

  function unique(item: FileItem) {
    if (!isViewCommandScopeActive(active)) return false
    const store = useApp.getState()
    const sources = item.type === 'canvas' ? useCanvas.getState().canvases : item.type === 'note' ? store.notes
      : item.type === 'code' ? store.codes : item.type === 'task' ? store.tasks : store.reminders
    if (sources.filter(source => source.id === item.id).length !== 1) {
      close()
      setError('Dieses Ziel fehlt oder ist nicht eindeutig verfügbar.')
      return false
    }
    setError('')
    return true
  }
  function open(item: FileItem) {
    if (!setView || !unique(item)) return
    close()
    if (item.type === 'task' || item.type === 'reminder') openProductTarget({ kind: item.type, id: item.id }, setView)
    else if (item.type === 'note' || item.type === 'canvas') openMobileContext({ kind: item.type, id: item.id }, setView)
    else { useApp.getState().openCode(item.id); setView('code') }
  }
  function organize(item: FileItem, patch: { pinned?: boolean; folderId?: string | null }) {
    if (!unique(item)) return
    const store = useApp.getState()
    if (item.type === 'note') store.updateNote(item.id, patch)
    if (item.type === 'code') store.updateCode(item.id, { ...patch, dirty: store.codes.find(code => code.id === item.id)?.dirty })
    if (item.type === 'task') store.updateTask(item.id, patch)
    if (item.type === 'reminder') store.updateReminder(item.id, patch)
    close()
  }
  function createNote(title: string, content = '') {
    if (!isViewCommandScopeActive(active) || !title.trim()) return
    const store = useApp.getState()
    draftRegistry.flush()
    store.addNote()
    const id = useApp.getState().activeNoteId
    if (!id) return
    store.updateNote(id, { title: title.trim(), content, folderId: folder?.id || null })
    if (scope === 'workspace' && collection) addItemToWorkspace(collection.id, 'note', id)
    close()
    openMobileContext({ kind: 'note', id }, setView)
  }
  async function importText(file: File) {
    const generation = draftRegistry.getGeneration()
    try {
      const content = await file.text()
      if (generation !== draftRegistry.getGeneration() || !root.current?.getClientRects().length) return
      createNote(file.name.replace(/\.(md|markdown|txt)$/i, '') || 'Import', content)
    } catch { close(); setError('Die Textdatei konnte nicht gelesen werden.') }
  }
  function exportFile(item: FileItem) {
    if (!unique(item)) return
    draftRegistry.flush()
    const store = useApp.getState()
    const text = item.type === 'note' ? store.notes.find(note => note.id === item.id)?.content : store.codes.find(code => code.id === item.id)?.content
    if (text === undefined) return
    downloadCodeArchiveFile(item.title + (item.type === 'note' ? '.md' : ''), text)
    close()
  }

  return <div ref={root} className="nf-library nx-mobile-files-screen nx-mobile-view-screen">
    <MobileViewHeader title="Dateien" right={<>
      <button aria-label="Workspace austauschen" onClick={() => setSheet('exchange')}><ArrowDownUp size={19} /></button>
      <button className="nf-accent" aria-label="Hinzufügen" onClick={() => setSheet('new')}><FolderPlus size={21} /></button>
    </>} />
    <input type="file" ref={input} hidden accept=".txt,.md,.markdown,text/plain,text/markdown" onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void importText(file)
    }} />
    <div className="nf-controls">
      <label className="nf-search"><Search size={18} />
        <input ref={search} aria-label="Dateien durchsuchen" type="search" placeholder="Dateien suchen" value={filter.query}
          onChange={event => update({ query: event.target.value })} />
      </label>
      <button aria-label="Filtern und sortieren" aria-pressed={filter.type !== 'all' || filter.order !== 'updated'} onClick={() => setSheet('filters')}>
        <SlidersHorizontal size={19} />
      </button>
    </div>
    <div className="nf-controls">
      {filter.folder !== undefined && <button aria-label="Eine Ebene zurück" onClick={() => browse(folder?.parentId || undefined)}><ArrowLeft size={19} /></button>}
      <button className="nf-scope" onClick={() => setSheet('scope')}>
        <span>{filter.folder === null ? 'Ohne Ordner' : folder?.name || scopeTitle}</span><ChevronDown size={17} />
      </button>
      <small>{result.length}</small>
      <button aria-label={layout === 'list' ? 'Rasteransicht' : 'Listenansicht'} onClick={() => setLayout(layout === 'list' ? 'grid' : 'list')}>
        {layout === 'list' ? <Grid2X2 size={18} /> : <List size={19} />}
      </button>
    </div>
    {filter.type !== 'all' && <button className="nf-accent nf-pill" onClick={() => update({ type: 'all' })}>
      {TYPE_META[filter.type].label}<X size={15} />
    </button>}
    <NavigationNotice message={error} />
    {children.length > 0 && <ul className="nf-items nf-folders">
      {children.map(child => <li key={child.id} className="nf-entry">
        <button className="nf-main" onClick={() => browse(child.id)}>
          <span className="nf-symbol"><Folder size={20} /></span>
          <div className="nx-mobile-file-list-copy"><div>{child.name}</div></div>
        </button>
        <button aria-label={'Ordner bearbeiten: ' + child.name} onClick={() => { setFolderId(child.id); setSheet('folder') }}><Ellipsis size={19} /></button>
      </li>)}
    </ul>}
    <ul className="nf-items nx-mobile-files-items" data-layout={layout} aria-busy={query !== filter.query}>
      {result.slice(0, limit).map((item, index) => <FileCard key={item.type + '-' + item.id + '-' + index} item={item}
        location={folders.find(folder => folder.id === item.folderId)?.name || workspaces.find(ws => inCollection(ws, item))?.name}
        onOpen={() => open(item)} onMenu={() => { if (unique(item)) { setSelection(item); setSheet('item') } }} />)}
    </ul>
    {!children.length && !result.length && <div className="nf-empty">
      <Folder size={34} /><strong>{query ? 'Keine passenden Einträge' : 'Hier ist es noch leer'}</strong>
      <button onClick={reset}>Alle Dateien anzeigen</button>
    </div>}
    {limit < result.length && <button className="nf-more" onClick={() => setLimit(limit + pageSize)}>Weitere anzeigen ({result.length - limit})</button>}

    {sheet === 'exchange' && <ExchangeSheet onClose={close} onApplied={reset} />}
    <MobileSheet key={sheet || 'closed'} open={!!sheet && sheet !== 'exchange'} title={sheet ? sheets[sheet] : ''} onClose={close}>
      <div className="nf-sheet">
        {sheet === 'scope' && <>
          {(['all', 'recent', 'pinned', 'unassigned'] as const).map(value => <button key={value}
            aria-pressed={scope === value && filter.folder === undefined} onClick={() => changeScope(value)}>
            {scopes[value]}
          </button>)}
          <h3>Ordner</h3>
          {trail.map(ancestor => <button key={ancestor.id} aria-pressed={ancestor.id === folder?.id} onClick={() => browse(ancestor.id)}>
            <Folder size={17} />{ancestor.name}
          </button>)}
          <button aria-pressed={filter.folder === null} onClick={() => browse(null)}>Ohne Ordner</button>
          {folders.length > 0 && <label>Zu Ordner springen
            <select value={folder?.id || ''} onChange={event => browse(event.target.value || undefined)}>
              <option value="">Alle Ordner</option>
              {sortedFolders.map(folder => <option key={folder.id} value={folder.id}>{folderTrail(folders, folder.id).map(item => item.name).join(' / ')}</option>)}
            </select>
          </label>}
          <h3>Sammlungen</h3>
          {workspaces.map(ws => <div key={ws.id} className="nf-pair">
            <button aria-pressed={scope === 'workspace' && activeWorkspaceId === ws.id} onClick={() => changeScope('workspace', ws)}>
              <span>{ws.icon}</span>{ws.name}<small>{items.filter(item => inCollection(ws, item)).length}</small>
            </button>
            <button aria-label={'Sammlung bearbeiten: ' + ws.name} onClick={() => { setCollectionId(ws.id); setSheet('collection') }}>
              <Pencil size={17} />
            </button>
          </div>)}
          <button onClick={() => { setCollectionId(undefined); setSheet('collection') }}><Plus size={18} />Neue Sammlung</button>
        </>}
        {sheet === 'filters' && <>
          <label>Typ<select value={filter.type} onChange={event => update({ type: event.target.value as LibraryFilter['type'] })}>
            <option value="all">Alle Typen</option>
            {itemTypes.map(type => <option key={type} value={type}>{TYPE_META[type].label}</option>)}
          </select></label>
          <label>Sortierung<select value={filter.order} onChange={event => update({ order: event.target.value as LibraryFilter['order'] })}>
            <option value="updated">Datum, neueste zuerst</option>
            <option value="title">Name, A–Z</option>
            <option value="type">Typ</option>
          </select></label>
          <button className="nf-accent" onClick={close}><Check size={18} />Ergebnisse anzeigen ({result.length})</button>
          <button onClick={() => { reset(); close() }}>Alle Filter zurücksetzen</button>
        </>}
        {sheet === 'new' && <>
          <button onClick={() => { setNewTitle(''); setSheet('note') }}><FilePlus2 size={18} />Neue Notiz</button>
          <button onClick={() => input.current?.click()}><FileUp size={18} />Markdown oder Text importieren</button>
          <button onClick={() => { setFolderId(undefined); setSheet('folder') }}><FolderPlus size={18} />Neuer Ordner</button>
          <button onClick={() => { setCollectionId(undefined); setSheet('collection') }}><Layers size={18} />Neue Sammlung</button>
        </>}
        {sheet === 'note' && <form onSubmit={event => { event.preventDefault(); createNote(newTitle) }}>
          <label>Notiztitel<input data-initial-focus value={newTitle} required onChange={event => setNewTitle(event.target.value)} /></label>
          <button className="nf-accent" disabled={!newTitle.trim()}>Erstellen und öffnen</button>
        </form>}
        {sheet === 'folder' && <FolderEditor folders={sortedFolders} current={editedFolder} parent={filter.folder} empty={folderEmpty}
          onSave={(name, parentId) => {
            if (!isViewCommandScopeActive(active)) return
            if (editedFolder) useApp.getState().updateFolder(editedFolder.id, { name, parentId })
            else useApp.getState().addFolder(name, parentId)
            browse(parentId || undefined)
          }} onDelete={() => {
            if (!editedFolder || !folderEmpty || !isViewCommandScopeActive(active)) return
            useApp.getState().delFolder(editedFolder.id)
            close()
          }} />}
        {sheet === 'collection' && <CollectionEditor current={editedCollection} onClose={() => {
          if (scope === 'workspace' && !useWorkspaces.getState().activeWorkspaceId) reset()
          setSheet('scope')
        }} />}
        {sheet === 'item' && selected && <>
          <strong>{selected.title}</strong>
          <p>{[TYPE_META[selected.type].label, selected.preview].filter(Boolean).join(' · ')}</p>
          <button className="nf-accent" onClick={() => open(selected)} disabled={!setView}><ArrowUpRight size={18} />Öffnen</button>
          {['note', 'code'].includes(selected.type) && <>
            <button onClick={() => organize(selected, { pinned: !selected.pinned })}>
              {selected.pinned ? <PinOff size={18} /> : <Pin size={18} />}{selected.pinned ? 'Lösen' : 'Anheften'}
            </button>
            <button onClick={() => exportFile(selected)}><Download size={18} />Datei exportieren</button>
          </>}
          {selected.type !== 'canvas' && <button onClick={() => { setDestination(selected.folderId || null); setSheet('move') }}>
            <FolderInput size={18} />In Ordner verschieben
          </button>}
          <button onClick={() => setSheet('assign')}><Layers size={18} />Sammlungen zuordnen</button>
          {selected.type === 'task' && <MobileTaskContext taskId={selected.id} navigate={setView} />}
          {(selected.type === 'note' || selected.type === 'canvas') && <MobileContextUsage target={{ kind: selected.type, id: selected.id }} navigate={setView} />}
        </>}
        {sheet === 'move' && selected && <>
          <strong>{selected.title}</strong>
          <label>Zielordner<FolderSelect value={destination} folders={sortedFolders} onChange={setDestination} /></label>
          <button className="nf-accent" onClick={() => organize(selected, { folderId: destination })}
            disabled={destination === (selected.folderId || null) || (destination && !folders.some(item => item.id === destination))}>Verschieben</button>
        </>}
        {sheet === 'assign' && selected && <>
          <strong>{selected.title}</strong>
          {workspaces.map(ws => <label className="nf-choice" key={ws.id}>
            <input type="checkbox" checked={inCollection(ws, selected)} onChange={event => {
              if (unique(selected)) (event.target.checked ? addItemToWorkspace : removeItemFromWorkspace)(ws.id, selected.type, selected.id)
            }} />
            {ws.icon} {ws.name}
          </label>)}
          <button className="nf-accent" onClick={close}>Fertig</button>
        </>}
      </div>
    </MobileSheet>
  </div>
}
