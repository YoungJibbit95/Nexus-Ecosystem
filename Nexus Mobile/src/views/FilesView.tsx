import { previewLine } from './notes/noteLibrary'
import { displayTitle } from '../lib/displayTitle'
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownUp, ArrowLeft, ArrowUpRight, BellPlus, Check, ChevronDown, Clock3, Download, FilePlus2,
  FileUp, Folder, FolderInput, FolderPlus, Grid2X2, Layers, List, ListPlus, Pencil, Pin, PinOff, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { shallow } from 'zustand/shallow'
import { openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { workspace } from '../app/mobileWorkspace'
import { openProductTarget } from '../app/useProductNavigation'
import { useActiveViewCommandScope, isViewCommandScopeActive } from '../app/ViewCommandScope'
import { MobileSheet, MobileViewHeader } from '../components/mobile/MobileViewContract'
import { useApp } from '../store/appStore'
import { useCanvas } from '../store/canvasStore'
import { useWorkspaces, type Workspace } from '../store/workspaceStore'
import { MobileContextUsage, MobileTaskContext, openMobileContext } from './product/MobileContext'
import { NavigationNotice, type Navigate } from './product/MobileProductParts'
import { downloadCodeArchiveFile } from './codeArchive'
import { openTaskEditor } from './tasks/taskNavigation'
import { CollectionEditor, CollectionMembers, FileCard, FileSymbol, FolderEditor, FolderSelect, LocationRow, TypeBar } from './files/MobileFilesUiParts'
import { ExchangeSheet } from './files/ExchangeSheet'
import { folderTrail, inCollection, libraryIndex, libraryResults, type LibraryFilter } from './files/libraryModel'
import { TYPE_META, type FileItem, type ItemType, type SmartViewMode, type ViewMode } from './files/mobileFilesTypes'
import './files/mobileFiles.css'

const scopes = {
  all: 'Bibliothek', recent: 'Letzte 7 Tage', pinned: 'Angeheftet', unassigned: 'Ohne Sammlung', workspace: 'Sammlung',
}
const sections = { library: 'Alle', folders: 'Ordner', collections: 'Sammlungen' }
type Section = keyof typeof sections
const sheets = {
  scope: 'Bereich auswählen', filters: 'Filtern und sortieren', new: 'Hinzufügen',
  folder: 'Ordner', item: 'Dateidetails', move: 'Verschieben', assign: 'Sammlungen zuordnen',
  collection: 'Sammlung', members: 'Einträge zuordnen', note: 'Neue Notiz', exchange: 'Austausch',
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
  const [section, setSection] = useState<Section>('library')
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
  const content = useRef<HTMLDivElement>(null)
  const pendingImport = useRef(0)
  const query = useDeferredValue(filter.query)
  const folder = folders.find(item => item.id === filter.folder)
  const editedFolder = folders.find(item => item.id === folderId)
  const editedCollection = workspaces.find(item => item.id === collectionId)
  const scope = filter.scope === 'workspace' && !collection ? 'all' : filter.scope
  const scopeTitle = scope === 'workspace' ? collection!.name : scopes[scope]
  const atFolders = section === 'folders' && filter.folder === undefined
  const atCollections = section === 'collections' && scope !== 'workspace' && scope !== 'unassigned'
  const directory = atFolders || atCollections
  const nested = section !== 'library' && !directory
  const looking = !!filter.query.trim()

  const items = useMemo((): FileItem[] => [
    ...notes.map((n): FileItem => ({ id: n.id, type: 'note', title: displayTitle(n.title), updated: n.updated || n.created,
      preview: previewLine(n), searchText: n.content.slice(0, 250),
      folderId: n.folderId, pinned: n.pinned, tags: n.tags })),
    ...codes.map((c): FileItem => ({ id: c.id, type: 'code', title: displayTitle(c.name), updated: c.updated || c.created,
      preview: c.lang, folderId: c.folderId, pinned: c.pinned })),
    ...tasks.map((task): FileItem => ({ id: task.id, type: 'task', title: displayTitle(task.title), updated: task.updated || task.created,
      scheduled: task.deadline, preview: task.desc?.slice(0, 250), tags: task.tags, folderId: task.folderId,
      status: task.status === 'done' ? 'Erledigt' : task.blocked ? 'Blockiert' : task.status === 'doing' ? 'In Arbeit' : 'Offen' })),
    ...reminders.map((r): FileItem => ({ id: r.id, type: 'reminder', title: displayTitle(r.title), updated: r.datetime,
      scheduled: r.snoozeUntil || r.datetime, preview: r.msg?.slice(0, 250), folderId: r.folderId, status: r.done ? 'Erledigt' : undefined })),
    ...canvases.map((c): FileItem => ({ id: c.id, type: 'canvas', title: displayTitle(c.name), updated: c.updated || c.created,
      preview: c.nodes.length + ' Elemente · ' + c.connections.length + ' Verbindungen' })),
  ], [notes, codes, tasks, reminders, canvases])
  const index = useMemo(() => libraryIndex(items, folders, workspaces), [items, folders, workspaces])
  const { type, order, folder: location } = filter
  const result = useMemo(() => directory ? [] : libraryResults(items, { type, query, scope, order, folder: location },
    workspaces, collection, Date.now(), index), [type, query, scope, order, location, workspaces, collection, items, directory, index])
  const selected = selection && items.find(item => item.id === selection.id && item.type === selection.type)
  const selectedFolder = selected?.folderId && index.folders.get(selected.folderId)
  const selectedGroups = selected && index.membership.get(selected.type + ':' + selected.id)
  const sortedFolders = useMemo(() => [...folders].sort((a, b) => a.name.localeCompare(b.name, 'de')), [folders])
  const needle = query.trim().toLocaleLowerCase()
  const children = scope !== 'all' || type !== 'all' || atCollections ? [] : sortedFolders.filter(child => {
    if (needle) return (!location || child.parentId === location) && location !== null && child.name.toLocaleLowerCase().includes(needle)
    return section === 'folders' && location !== null && child.parentId === (location ?? null)
  })
  const groups = type === 'all' && (atCollections || (section === 'library' && scope === 'all' && needle))
    ? workspaces.filter(ws => ws.name.toLocaleLowerCase().includes(needle)) : []
  const unassigned = atCollections && !needle ? items.filter(item => !index.membership.has(item.type + ':' + item.id)).length : 0
  const showLoose = atFolders && !needle && index.loose > 0
  const total = children.length + groups.length + result.length + Number(showLoose) + Number(!!unassigned)
  const folderEmpty = !items.some(item => item.folderId === folderId) && !folders.some(item => item.parentId === folderId)
  const trail = useMemo(() => folderTrail(folders, location), [folders, location])
  function close() { pendingImport.current++; setSheet(null) }
  const update = (patch: Partial<LibraryFilter>) => setFilter(previous => ({ ...previous, ...patch }))
  function reset() { setSection('library'); setFilter(initial); setError('') }
  function switchSection(next: Section) {
    setSection(next)
    setFilter({ ...initial, order })
    setError('')
    close()
  }
  function browse(id?: string | null) {
    setSection('folders')
    setFilter({ ...initial, order: filter.order, folder: id })
    close()
  }
  function changeScope(next: SmartViewMode, selected?: Workspace) {
    if (!isViewCommandScopeActive(active)) return
    if (selected) setActive(selected.id)
    setSection(next === 'workspace' || next === 'unassigned' ? 'collections' : 'library')
    setFilter({ ...initial, order: filter.order, scope: next })
    close()
  }

  useEffect(() => { if (!active) close() }, [active])
  useEffect(() => draftRegistry.subscribe(() => {
    pendingImport.current++
    setSheet(current => current === 'exchange' ? current : null)
    setSelection(undefined)
    reset()
  }), [])
  useEffect(() => {
    setLimit(pageSize)
    root.current?.scrollTo(0, 0)
    content.current?.scrollTo(0, 0)
  }, [filter, section])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isViewCommandScopeActive(active) || event.defaultPrevented || event.isComposing || sheet) return
      const key = event.key.toLowerCase()
      if (event.ctrlKey || event.metaKey) {
        if (key === 'f') { event.preventDefault(); search.current?.focus(); search.current?.select() }
        return
      }
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true]')) return
      if (/^[1-6]$/.test(key)) {
        if (directory) setSection('library')
        update({ type: itemTypes[Number(key) - 2] || 'all' })
      }
      else if (key === 'g') setLayout(previous => previous === 'list' ? 'grid' : 'list')
      else if (key === 'r') changeScope('recent')
      else if (key === 'u') changeScope('unassigned')
      else if (key === 'w') changeScope(collection ? 'workspace' : 'all')
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, collection, sheet, directory, order])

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
  function assign(ws: Workspace, item: FileItem, include: boolean) {
    if (!unique(item)) return
    const matches = useWorkspaces.getState().workspaces.filter(current => current.id === ws.id)
    if (matches.length !== 1 || matches[0] !== ws) {
      close()
      setError('Die Sammlung ist nicht mehr eindeutig verfügbar.')
      return
    }
    if (include) addItemToWorkspace(ws.id, item.type, item.id)
    else removeItemFromWorkspace(ws.id, item.type, item.id)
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
    const request = ++pendingImport.current
    try {
      const content = await file.text()
      if (request !== pendingImport.current || generation !== draftRegistry.getGeneration() || !root.current?.getClientRects().length) return
      createNote(file.name.replace(/\.(md|markdown|txt)$/i, '') || 'Import', content)
    } catch {
      if (request !== pendingImport.current) return
      close()
      setError('Die Textdatei konnte nicht gelesen werden.')
    }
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

  function editFolder(id?: string) { setFolderId(id); setSheet('folder') }
  function editCollection(id?: string) { setCollectionId(id); setSheet('collection') }
  const heading = directory ? sections[section] : location === null ? 'Ohne Ordner' : folder?.name || scopeTitle
  const filterActive = type !== 'all' || order !== 'updated'
  return <div ref={root} className="nf-library nx-mobile-files-screen nx-mobile-view-screen">
    <div className="nf-browser">
      <MobileViewHeader title="Dateien" subtitle={workspace.name} right={<>
        <button aria-label="Workspace austauschen" onClick={() => setSheet('exchange')}><ArrowDownUp size={19} /></button>
        <button className="nf-add" aria-label="Hinzufügen" onClick={() => setSheet('new')}><Plus size={23} /></button>
      </>} />
      <input type="file" ref={input} hidden accept=".txt,.md,.markdown,text/plain,text/markdown" onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void importText(file)
      }} />
      <div className="nf-controls">
        <label className="nf-search"><Search size={18} />
          <input ref={search} aria-label="Dateien durchsuchen" type="search" enterKeyHint="search"
            placeholder={directory ? 'Suchen' : 'Name oder Tag'} value={filter.query}
            onChange={event => update({ query: event.target.value })}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} />
        </label>
        {directory ? atFolders
          ? <button aria-label="Neuer Ordner" onClick={() => editFolder()}><FolderPlus size={20} /></button>
          : <button aria-label="Neue Sammlung" onClick={() => editCollection()}><Layers size={20} /></button>
          : <button aria-label="Filtern und sortieren" aria-pressed={filterActive} onClick={() => setSheet('filters')}>
            <SlidersHorizontal size={19} />
          </button>}
      </div>
      <div role="group" aria-label="Dateibereiche" className="nf-sections">
        {(Object.keys(sections) as Section[]).map(id => <button key={id} aria-pressed={id === section}
          onClick={() => switchSection(id)}>{sections[id]}</button>)}
      </div>
      {!directory && !looking && (section === 'library' || type !== 'all' || !!result.length) &&
        <TypeBar value={filter.type} onChange={type => update({ type })} />}
    </div>

    <div ref={content} className="nf-content">
      <div className="nf-heading">
        {nested && <button aria-label="Eine Ebene zurück" onClick={() => section === 'folders' ? browse(folder?.parentId || undefined) : switchSection('collections')}>
          <ArrowLeft size={19} />
        </button>}
        <button className="nf-scope" aria-label={'Bereich auswählen, ' + heading} onClick={() => setSheet('scope')}>
          <span>{heading}</span><ChevronDown size={16} />
        </button>
        <small aria-live="polite">· {total}<span className="nf-sr">{total === 1 ? ' Eintrag' : ' Einträge'}</span></small>
        {section === 'library' && <>
          <button aria-label="Angeheftet" aria-pressed={scope === 'pinned'} onClick={() => update({ scope: scope === 'pinned' ? 'all' : 'pinned' })}>
            <Pin size={18} />
          </button>
          <button aria-label="Letzte 7 Tage" aria-pressed={scope === 'recent'} onClick={() => update({ scope: scope === 'recent' ? 'all' : 'recent' })}>
            <Clock3 size={19} /><span className="nn-latest">Zuletzt</span>
          </button>
        </>}
        {folder && <button aria-label={'Ordner bearbeiten: ' + folder.name} onClick={() => editFolder(folder.id)}><Pencil size={17} /></button>}
        {scope === 'workspace' && collection && <button aria-label={'Sammlung bearbeiten: ' + collection.name}
          onClick={() => editCollection(collection.id)}><Pencil size={17} /></button>}
        <button aria-label={layout === 'list' ? 'Rasteransicht' : 'Listenansicht'} onClick={() => setLayout(layout === 'list' ? 'grid' : 'list')}>
          {layout === 'list' ? <Grid2X2 size={18} /> : <List size={19} />}
        </button>
      </div>
      {looking && type !== 'all' && <button className="nf-accent nf-pill" onClick={() => update({ type: 'all' })}>
        {TYPE_META[type].label}<X size={15} />
      </button>}
      <NavigationNotice message={error} />
      {(children.length > 0 || groups.length > 0 || showLoose || !!unassigned) && <ul className="nf-items nf-folders" data-layout={layout}>
        {children.map(child => <LocationRow key={'folder-' + child.id} name={child.name} count={index.contents.get(child.id) || 0}
          onOpen={() => browse(child.id)} onEdit={() => editFolder(child.id)} />)}
        {showLoose && <LocationRow name="Ohne Ordner" count={index.loose} onOpen={() => browse(null)} />}
        {groups.map(ws => <LocationRow key={'ws-' + ws.id} name={ws.name} count={index.counts.get(ws.id) || 0}
          collection={ws} onOpen={() => changeScope('workspace', ws)} onEdit={() => editCollection(ws.id)} />)}
        {!!unassigned && <LocationRow name="Ohne Sammlung" count={unassigned} onOpen={() => changeScope('unassigned')} />}
      </ul>}
      <ul className="nf-items nx-mobile-files-items" data-layout={layout} aria-busy={query !== filter.query}>
        {result.slice(0, limit).map((item, i) => <FileCard key={item.type + '-' + item.id + '-' + i} item={item} grid={layout === 'grid'}
          location={(item.folderId && index.folders.get(item.folderId)?.name) || index.membership.get(item.type + ':' + item.id)?.[0].name}
          onOpen={() => open(item)} onMenu={() => { if (unique(item)) { setSelection(item); setSheet('item') } }} />)}
      </ul>
      {!total && <div className="nf-empty">
        {looking ? <Search size={30} /> : scope === 'pinned' ? <Pin size={30} /> : <Folder size={32} />}
        <strong>{looking || type !== 'all' ? 'Keine passenden Einträge' : scope === 'pinned' ? 'Noch nichts angeheftet' : 'Hier ist es noch leer'}</strong>
        {!looking && scope === 'pinned' && <p>Hefte Notizen oder Code über das Menü am Eintrag an.</p>}
        {looking ? <button onClick={() => { update({ query: '' }); search.current?.focus() }}>Suche löschen</button>
          : type !== 'all' ? <button onClick={() => update({ type: 'all' })}>Alle Typen anzeigen</button>
          : atFolders ? <button onClick={() => editFolder()}>Ordner erstellen</button>
          : atCollections ? <button onClick={() => editCollection()}>Sammlung erstellen</button>
          : scope === 'workspace' && items.length ? <button onClick={() => setSheet('members')}>Einträge zuordnen</button>
          : section === 'library' && scope !== 'all' ? <button onClick={reset}>Alle Dateien anzeigen</button>
          : <button onClick={() => setSheet('new')}>Hinzufügen</button>}
      </div>}
      {limit < result.length && <button className="nf-more" onClick={() => setLimit(limit + pageSize)}>Weitere anzeigen ({result.length - limit})</button>}
    </div>

    {sheet === 'exchange' && <ExchangeSheet onClose={close} onApplied={reset} />}
    <MobileSheet key={sheet || 'closed'} open={!!sheet && sheet !== 'exchange'} title={sheet ? sheets[sheet] : ''} onClose={close}
      footer={sheet === 'members' && <button className="nf-accent nf-done" onClick={close}>Fertig</button>}>
      <div className="nf-sheet">
        {sheet === 'scope' && <>
          {(['all', 'recent', 'pinned', 'unassigned'] as const).map(value => <button key={value}
            aria-pressed={!directory && scope === value && filter.folder === undefined} onClick={() => changeScope(value)}>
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
              <span>{ws.icon}</span>{ws.name}<small>{index.counts.get(ws.id) || 0}</small>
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
          {scope === 'workspace' && !!items.length && <button onClick={() => setSheet('members')}>
            <ListPlus size={18} />Einträge zuordnen
          </button>}
          <button onClick={() => { setNewTitle(''); setSheet('note') }}><FilePlus2 size={18} />Neue Notiz</button>
          {section === 'library' && setView && <>
            <button onClick={() => {
              if (!isViewCommandScopeActive(active)) return
              close()
              openTaskEditor(setView)
            }}><ListPlus size={18} />Neue Aufgabe</button>
            <button onClick={() => {
              if (!isViewCommandScopeActive(active)) return
              close()
              openApplicationCapture('mobile', 'reminder', setView)
            }}><BellPlus size={18} />Neue Erinnerung</button>
          </>}
          <button onClick={() => editFolder()}><FolderPlus size={18} />Neuer Ordner</button>
          <button onClick={() => editCollection()}><Layers size={18} />Neue Sammlung</button>
          <button onClick={() => input.current?.click()}><FileUp size={18} />Markdown oder Text importieren</button>
        </>}
        {sheet === 'note' && <form onSubmit={event => { event.preventDefault(); createNote(newTitle) }}>
          <label>Notiztitel<input data-initial-focus value={newTitle} required onChange={event => setNewTitle(event.target.value)} /></label>
          <button className="nf-accent" disabled={!newTitle.trim()}>Erstellen und öffnen</button>
        </form>}
        {sheet === 'members' && collection && <CollectionMembers collection={collection} items={items} membership={index.membership}
          onToggle={(item, include) => assign(collection, item, include)} />}
        {sheet === 'folder' && <FolderEditor folders={sortedFolders} current={editedFolder} parent={filter.folder} empty={folderEmpty}
          onSave={(name, parentId) => {
            if (!isViewCommandScopeActive(active)) return
            if (editedFolder) useApp.getState().updateFolder(editedFolder.id, { name, parentId })
            else useApp.getState().addFolder(name, parentId)
            browse(parentId || undefined)
          }} onDelete={() => {
            if (!editedFolder || !folderEmpty || !isViewCommandScopeActive(active)) return
            useApp.getState().delFolder(editedFolder.id)
            if (editedFolder.id === location) browse(editedFolder.parentId || undefined)
            else close()
          }} />}
        {sheet === 'collection' && <CollectionEditor current={editedCollection} onClose={() => switchSection('collections')} />}
        {sheet === 'item' && selected && <>
          <div className="nf-details">
            <FileSymbol item={selected} />
            <div>
              <strong>{selected.title}</strong>
              <p>{[TYPE_META[selected.type].label, selected.status,
                Number.isFinite(Date.parse(selected.updated)) ? new Date(selected.updated).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : ''
              ].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
          {selected.preview && <p className="nf-preview">{selected.preview}</p>}
          {(selectedFolder || !!selectedGroups?.length || !!selected.tags?.length) && <div className="nf-tags">
            {selectedFolder && <button onClick={() => browse(selectedFolder.id)}><Folder size={16} />{selectedFolder.name}</button>}
            {selectedGroups?.map(ws => <button key={ws.id} onClick={() => changeScope('workspace', ws)}>{ws.icon} {ws.name}</button>)}
            {selected.tags?.map((tag, i) => <button key={i} onClick={() => {
              setSection('library')
              setFilter({ ...initial, query: tag })
              close()
            }}>#{tag}</button>)}
          </div>}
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
          {!workspaces.length && <button onClick={() => editCollection()}><Plus size={18} />Neue Sammlung</button>}
          {workspaces.map(ws => <label className="nf-choice" key={ws.id}>
            <input type="checkbox" checked={inCollection(ws, selected)} onChange={event => assign(ws, selected, event.target.checked)} />
            {ws.icon} {ws.name}
          </label>)}
          <button className="nf-accent" onClick={close}>Fertig</button>
        </>}
      </div>
    </MobileSheet>
  </div>
}
