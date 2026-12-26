import React, { useState } from 'react'
import { Check, Ellipsis, Folder, Pin, Trash2 } from 'lucide-react'
import type { Folder as LibraryFolder } from '../../store/appStore'
import { useWorkspaces, type Workspace } from '../../store/workspaceStore'
import { canMoveFolder, folderTrail } from './libraryModel'
import { MOBILE_FILE_WORKSPACE_COLORS, MOBILE_FILE_WORKSPACE_ICONS, TYPE_META, type FileItem } from './mobileFilesTypes'

export function FileCard({ item, location, onOpen, onMenu }: {
  item: FileItem; location?: string; onOpen: () => void; onMenu: () => void
}) {
  const { icon: Icon, label } = TYPE_META[item.type]
  const date = Number.isFinite(Date.parse(item.updated))
    ? new Date(item.updated).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : ''
  return <li className="nf-entry nx-mobile-file-list-row">
    <button className="nf-main" onClick={onOpen} onDoubleClick={onOpen}>
      <span className="nf-symbol" data-type={item.type}><Icon size={20} /></span>
      <div className="nx-mobile-file-list-copy">
        <div>{item.title}</div>
        <small>{item.pinned && <Pin size={12} />}{[label, location, date].filter(Boolean).join(' · ')}</small>
      </div>
    </button>
    <button aria-label={'Aktionen für ' + item.title} onClick={onMenu}><Ellipsis size={20} /></button>
  </li>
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
  const [name, setName] = useState(current?.name || '')
  const [description, setDescription] = useState(current?.description || '')
  const [icon, setIcon] = useState(current?.icon || MOBILE_FILE_WORKSPACE_ICONS[0])
  const [color, setColor] = useState(current?.color || MOBILE_FILE_WORKSPACE_COLORS[0])
  const [confirm, setConfirm] = useState(false)
  const { updateWorkspace, addWorkspace, delWorkspace } = useWorkspaces.getState()
  return <form onSubmit={event => {
    event.preventDefault()
    if (!name.trim()) return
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
        if (!confirm) return setConfirm(true)
        delWorkspace(current.id)
        onClose()
      }}><Trash2 size={17} />{confirm ? 'Löschen bestätigen' : 'Sammlung löschen'}</button>
    </>}
  </form>
}
