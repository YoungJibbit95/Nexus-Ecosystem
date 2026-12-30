import React, { useDeferredValue, useMemo, useState } from 'react'
import { Check, CheckCircle2, ChevronRight, Ellipsis, Folder, Pin, Search, Trash2 } from 'lucide-react'
import { resourceTime } from '../../components/mobile/resourceTime'
import { isViewCommandScopeActive, useActiveViewCommandScope } from '../../app/ViewCommandScope'
import type { Folder as LibraryFolder } from '../../store/appStore'
import { useWorkspaces, type Workspace } from '../../store/workspaceStore'
import { canMoveFolder, folderTrail, libraryResults } from './libraryModel'
import { MOBILE_FILE_WORKSPACE_COLORS, MOBILE_FILE_WORKSPACE_ICONS, TYPE_META, type FileItem } from './mobileFilesTypes'

const dayFormat = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' })
const timeFormat = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })
const dateFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })
const itemTypes = ['note', 'task', 'reminder', 'canvas', 'code'] as const
const tint = (color: string) => ({ '--nf-tint': color } as React.CSSProperties)

export function TypeBar({ value, onChange }: { value: FileItem['type'] | 'all'; onChange: (value: FileItem['type'] | 'all') => void }) {
  return <div className="nf-types" role="group" aria-label="Nach Typ filtern">
    {itemTypes.map(type => {
      const { icon: Icon, title, color } = TYPE_META[type]
      return <button key={type} aria-label={title} aria-pressed={type === value} style={tint(color)}
        onClick={() => onChange(value === type ? 'all' : type)}>
        <span><Icon size={21} /></span>{type === 'reminder' ? 'Erinnern' : title}
      </button>
    })}
  </div>
}

export function FileSymbol({ item }: { item: FileItem }) {
  const { icon, color } = TYPE_META[item.type]
  const Icon = (item.type === 'task' || item.type === 'reminder') && item.status === 'Erledigt' ? CheckCircle2 : icon
  return <span className="nf-symbol" data-type={item.type} style={tint(color)} aria-hidden="true">
    <Icon size={20} />{item.pinned && <Pin size={14} />}
  </span>
}

function stamp(timestamp: string) {
  const date = new Date(timestamp), now = new Date()
  if (!Number.isFinite(date.getTime())) return ''
  if (date.toDateString() === now.toDateString()) return timeFormat.format(date)
  if (date.getFullYear() !== now.getFullYear()) return dateFormat.format(date)
  return dayFormat.format(date)
}

export function FileCard({ item, location, onOpen, onMenu, grid }: {
  item: FileItem; location?: string; onOpen: () => void; onMenu: () => void; grid: boolean
}) {
  const { label } = TYPE_META[item.type]
  const date = stamp(item.updated)
  const scheduled = item.status === 'Erledigt' ? '' : resourceTime(item.scheduled)
  const detail = scheduled || item.status || location || (item.type === 'code' || item.type === 'canvas' ? item.preview : '') || date
  return <li className="nf-entry nx-mobile-file-list-row">
    <button className="nf-main" onClick={onOpen}>
      <FileSymbol item={item} />
      <div className="nx-mobile-file-list-copy">
        <div>{item.title}</div>
        {grid && item.preview && <p>{item.preview}</p>}
        <small>{item.pinned && <span className="nf-sr">Angeheftet · </span>}
          {[label, grid ? item.status : detail].filter(Boolean).join(' · ')}</small>
      </div>
      {!grid && date && detail !== date && !scheduled && <time className="nf-sr" dateTime={item.updated}>Aktualisiert {date}</time>}
    </button>
    <button aria-label={'Aktionen für ' + item.title} onClick={onMenu}><Ellipsis size={19} /></button>
  </li>
}

export function LocationRow({ name, count, collection, onOpen, onEdit }: {
  name: string; count: number; collection?: Workspace; onOpen: () => void; onEdit?: () => void
}) {
  const color = collection?.color && /^#[0-9a-f]{6}$/i.test(collection.color) ? collection.color : '#488df6'
  return <li className="nf-entry">
    <button className="nf-main" onClick={onOpen}>
      <span className={collection ? 'nf-stack' : 'nf-folder'} style={tint(color)} aria-hidden="true">
        {collection ? <span>{collection.icon}</span> : <Folder size={36} strokeWidth={1.4} />}
      </span>
      <div className="nx-mobile-file-list-copy">
        <div>{name}</div>
        <small>{count === 1 ? '1 Eintrag' : count + ' Einträge'}</small>
      </div>
      <ChevronRight className="nf-chevron" size={17} />
    </button>
    {onEdit && <button aria-label={(collection ? 'Sammlung' : 'Ordner') + ' bearbeiten: ' + name} onClick={onEdit}><Ellipsis size={19} /></button>}
  </li>
}

export function CollectionMembers({ collection, items, membership, onToggle }: {
  collection: Workspace; items: FileItem[]; membership: Map<string, Workspace[]>
  onToggle: (item: FileItem, include: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(40)
  const needle = useDeferredValue(query)
  const matches = useMemo(() => libraryResults(items, {
    scope: 'all', order: 'title', type: 'all', query: needle, folder: undefined,
  }, []), [items, needle])
  return <>
    <strong>{collection.icon} {collection.name}</strong>
    <label className="nf-member-search"><Search size={18} />
      <input type="search" aria-label="Einträge suchen" placeholder="Einträge suchen" value={query}
        onChange={event => { setQuery(event.target.value); setLimit(40) }} />
    </label>
    {!matches.length && <p>Keine passenden Einträge</p>}
    {matches.slice(0, limit).map((item, i) => <label className="nf-choice" key={item.type + '-' + item.id + '-' + i}>
      <input type="checkbox" checked={!!membership.get(item.type + ':' + item.id)?.includes(collection)}
        onChange={event => onToggle(item, event.target.checked)} />
      <FileSymbol item={item} />
      <span>{item.title}<small>{TYPE_META[item.type].label}</small></span>
    </label>)}
    {matches.length > limit && <button onClick={() => setLimit(limit + 40)}>Weitere anzeigen ({matches.length - limit})</button>}
  </>
}

export function FolderSelect({ folders, value, onChange, exclude }: {
  folders: LibraryFolder[]; value?: string | null; onChange: (id: string | null) => void; exclude?: string
}) {
  return <select value={value || ''} onChange={event => onChange(event.target.value || null)}>
    <option value="">Hauptebene</option>
    {folders.filter(folder => !exclude || canMoveFolder(folders, exclude, folder.id)).map(folder =>
      <option key={folder.id} value={folder.id}>{folderTrail(folders, folder.id).map(item => item.name).join(' / ')}</option>)}
  </select>
}

export function FolderEditor({ folders, current, parent, empty, onSave, onDelete }: {
  folders: LibraryFolder[]; current?: LibraryFolder; parent?: string | null; empty: boolean
  onSave: (name: string, parent: string | null) => void; onDelete: () => void
}) {
  const [name, setName] = useState(current?.name || '')
  const [destination, setDestination] = useState(current ? current.parentId : parent || null)
  const [confirm, setConfirm] = useState(false)
  const duplicate = folders.some(folder => folder.id !== current?.id && folder.parentId === destination
    && folder.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase())
  const valid = !!name.trim() && !duplicate && canMoveFolder(folders, current?.id || '', destination)
  return <form onSubmit={event => { event.preventDefault(); if (valid) onSave(name.trim(), destination) }}>
    <label>Ordnername<input value={name} data-initial-focus required onChange={event => setName(event.target.value)} /></label>
    <label>Übergeordneter Ordner<FolderSelect value={destination} folders={folders} onChange={setDestination} exclude={current?.id} /></label>
    {duplicate && <p role="alert">Dieser Ordnername ist hier bereits vergeben.</p>}
    <button className="nf-accent" disabled={!valid}><Folder size={18} />{current ? 'Änderungen speichern' : 'Ordner erstellen'}</button>
    {current && (empty ? <button className="nf-danger" type="button" onClick={() => confirm ? onDelete() : setConfirm(true)}>
      <Trash2 size={17} />{confirm ? 'Löschen bestätigen' : 'Leeren Ordner löschen'}
    </button> : <p>Nur leere Ordner lassen sich löschen. Verschiebe zuerst die enthaltenen Einträge.</p>)}
  </form>
}

export function CollectionEditor({ current, onClose }: { current?: Workspace; onClose: () => void }) {
  const active = useActiveViewCommandScope()
  const [name, setName] = useState(current?.name || '')
  const [description, setDescription] = useState(current?.description || '')
  const [icon, setIcon] = useState(current?.icon || MOBILE_FILE_WORKSPACE_ICONS[0])
  const [color, setColor] = useState(current?.color || MOBILE_FILE_WORKSPACE_COLORS[0])
  const [confirm, setConfirm] = useState(false)
  const { updateWorkspace, addWorkspace, delWorkspace } = useWorkspaces.getState()
  return <form onSubmit={event => {
    event.preventDefault()
    if (!name.trim() || !isViewCommandScopeActive(active)) return
    if (current) updateWorkspace(current.id, { name: name.trim(), description, icon, color })
    else addWorkspace(name.trim(), icon, color, description)
    onClose()
  }}>
    <label>Name<input value={name} data-initial-focus required onChange={event => setName(event.target.value)} /></label>
    <label>Beschreibung<textarea value={description} rows={2} onChange={event => setDescription(event.target.value)} /></label>
    <details>
      <summary>Symbol und Farbe · {icon}</summary>
      <div className="nf-swatches">
        {MOBILE_FILE_WORKSPACE_ICONS.map(value => <button key={value} type="button" onClick={() => setIcon(value)}
          aria-pressed={value === icon}>{value}</button>)}
      </div>
      <div className="nf-swatches">
        {MOBILE_FILE_WORKSPACE_COLORS.map(value => <button key={value} type="button" onClick={() => setColor(value)}
          aria-label={'Farbe ' + value} aria-pressed={value === color}><span style={{ backgroundColor: value }}>{value === color && <Check size={18} />}</span></button>)}
      </div>
    </details>
    <button className="nf-accent" disabled={!name.trim()}>{current ? 'Änderungen speichern' : 'Sammlung erstellen'}</button>
    {current && current.id !== 'default' && <>
      {confirm && <p>Die Inhalte bleiben in der Bibliothek erhalten. Nur die Sammlung wird gelöscht.</p>}
      <button type="button" className="nf-danger" onClick={() => {
        if (!isViewCommandScopeActive(active)) return
        if (!confirm) return setConfirm(true)
        delWorkspace(current.id)
        onClose()
      }}><Trash2 size={17} />{confirm ? 'Löschen bestätigen' : 'Sammlung löschen'}</button>
    </>}
  </form>
}
