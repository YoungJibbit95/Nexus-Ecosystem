import { memo, useCallback, useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, Check, Cloud, CloudOff, HardDrive, ChevronDown, FileText, FolderOpen, Layers3, PlugZap, Search, X } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { requestEntityNavigation } from '@nexus/core/planning/entityNavigation';
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation';
import { WorkspaceSessionContext } from '../app/WorkspaceSessionContext';
import { canHandleViewKeyboardEvent, isEditableShortcutTarget, useActiveViewCommandScope } from '../app/ViewCommandScope';
import { openProductTarget } from '../app/useProductNavigation';
import { useApp } from '../store/appStore';
import { useCloudControl } from '@nexus/core/cloud/cloudControl';
import { cloudWorkspace } from '../app/cloudProfile';
import { getWorkspaceScope } from '../app/workspaceScope';
import { usePlanning } from '../store/planningStore';
import { planningSummary } from './files/planningSummary';
import { useCanvas } from '../store/canvasStore';
import { ContextNavigationNotice, ContextUsagePanel, TaskContextSummary } from './context/ContextRelations';
import { TYPE_META, type FileItem, type ItemType } from './files/filesTypes';
import { WorkspaceFolderView } from './files/WorkspaceFolderView';
import { ProjectTree } from './files/ProjectTree';
import { FileContentPreview } from './files/FileContentPreview';
import { AgentButton } from '../app/useAgent';
import './files/WorkspaceFiles.css';
import './files/FileLibraryLayout.css';

const dateFormatter = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });
const date = (timestamp: number) => Number.isFinite(timestamp) ? dateFormatter.format(timestamp) : '—';
function indexFile(item: FileItem) {
  return { ...item, key: JSON.stringify([item.type, item.id]), timestamp: Date.parse(item.updated) };
}
const pageSize = 100;

const FileRow = memo(function FileRow({ item, collection, selected, select, open }: {
  item: ReturnType<typeof indexFile>;
  collection?: string;
  selected: boolean;
  select: (key: string) => void;
  open: (item: FileItem) => void;
}) {
  const Icon = TYPE_META[item.type].icon;
  return <li data-type={item.type}><button type="button" className="nx-files-v7-row nx-files-card" aria-pressed={selected}
    onClick={() => select(item.key)} onDoubleClick={() => open(item)}>
    <Icon size={18} /><span><strong title={item.title}>{item.title}</strong>{collection && <small>{collection}</small>}</span>
    <small>{TYPE_META[item.type].label}</small><time>{date(item.timestamp)}</time>
  </button></li>;
});

export function FilesView({ setView }: { setView?: (view: string) => void } = {}) {
  const session = useContext(WorkspaceSessionContext);
  const cloud = useCloudControl();
  const workspaceName = session?.name || cloud?.name || getWorkspaceScope().name;
  const isCloud = !!(cloudWorkspace || cloud?.connected || cloud?.linkedProject);
  const ProjectIcon = cloud?.connected ? Cloud : isCloud ? CloudOff : HardDrive;
  const projectLabel = cloud?.connected
    ? 'Cloud-Projekt · verbunden' + (cloud.name !== workspaceName ? ' mit ' + cloud.name : '')
    : isCloud ? 'Cloud-Projekt · nicht verbunden' : 'Lokales Projekt';
  const planning = usePlanning();
  const calendarEntries = planningSummary(planning.events.length, planning.blocks.length);
  const libraryTab = useRef<HTMLButtonElement>(null);
  const treeTab = useRef<HTMLButtonElement>(null);
  const commandScope = useActiveViewCommandScope();
  const { notes, codes, tasks, reminders, folders } = useApp(state => ({
    notes: state.notes, codes: state.codes, tasks: state.tasks, reminders: state.reminders, folders: state.folders,
  }), shallow);
  const canvases = useCanvas(state => state.canvases);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<ItemType | 'all'>('all');
  const [folder, setFolder] = useState('all');
  const [limit, setLimit] = useState(pageSize);
  const [selection, setSelection] = useState<string | null>(null);
  const [tab, setTab] = useState<'library' | 'tree' | 'disk'>('library');
  const diskTab = tab === 'disk';
  const [visitedDisk, setVisitedDisk] = useState(false);
  const [error, setError] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const agentMenu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (agentMenu.current?.open && !agentMenu.current.contains(event.target as Node)) agentMenu.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  const deferredQuery = useDeferredValue(query);

  const items = useMemo(() => [
    ...notes.map((item): FileItem => ({ id: item.id, title: item.title || 'Unbenannte Notiz', type: 'note', updated: item.updated || item.created, preview: item.content, folderId: item.folderId })),
    ...codes.map((item): FileItem => ({ id: item.id, title: item.name, type: 'code', updated: item.updated || item.created, preview: item.lang, folderId: item.folderId })),
    ...tasks.map((item): FileItem => ({ id: item.id, title: item.title, type: 'task', updated: item.updated || item.created, preview: item.desc, folderId: item.folderId })),
    ...reminders.map((item): FileItem => ({ id: item.id, title: item.title, type: 'reminder', updated: item.datetime, preview: item.msg, folderId: item.folderId })),
    ...canvases.map((item): FileItem => ({ id: item.id, title: item.name || 'Unbenannter Canvas', type: 'canvas', updated: item.updated || item.created, preview: `${item.nodes.length} Elemente` })),
  ].map(indexFile).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)), [notes, codes, tasks, reminders, canvases]);
  const searchIndex = useMemo(() => {
    const cache = new WeakMap<FileItem, string>();
    return (item: FileItem) => {
      let text = cache.get(item);
      if (text === undefined) {
        text = `${item.title} ${item.preview ?? ''}`.toLocaleLowerCase('de');
        cache.set(item, text);
      }
      return text;
    };
  }, []);
  const foldersById = useMemo(() => new Map(folders.map(item => [item.id, item.name])), [folders]);
  const visible = useMemo(() => {
    const searchText = deferredQuery.trim().toLocaleLowerCase('de');
    if (!searchText && type === 'all' && folder === 'all') return items;
    return items.filter(item => (type === 'all' || type === item.type) && (folder === 'all' || item.folderId === folder)
      && (!searchText || searchIndex(item).includes(searchText)));
  }, [items, type, folder, deferredQuery, searchIndex]);
  const selected = selection === null ? visible[0] : selection ? visible.find(item => item.key === selection) : undefined;
  const SelectedIcon = selected && TYPE_META[selected.type].icon;

  useEffect(() => {
    if (!commandScope || tab !== 'library') return;
    function shortcut(event: KeyboardEvent) {
      if (!canHandleViewKeyboardEvent(event, commandScope) || isEditableShortcutTarget(event.target)) return;
      if (event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f')) {
        event.preventDefault(); search.current?.focus();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [commandScope, tab]);

  const open = useCallback((item: FileItem) => {
    if (!setView || !commandScope || workspaceOperation.isActive()) return;
    const state = useApp.getState();
    const sources = item.type === 'canvas' ? useCanvas.getState().canvases : item.type === 'note' ? state.notes
      : item.type === 'code' ? state.codes : item.type === 'task' ? state.tasks : state.reminders;
    if (sources.filter(source => source.id === item.id).length !== 1) {
      setError('Dieser Inhalt ist im geöffneten Workspace nicht mehr eindeutig verfügbar.');
      return;
    }
    setError('');
    if (item.type === 'code') { state.openCode(item.id); state.setCode(item.id); setView('code'); return; }
    if (item.type === 'task' || item.type === 'reminder') { openProductTarget({ kind: item.type, id: item.id }, setView); return; }
    requestEntityNavigation('main', { kind: item.type, id: item.id });
    setView(item.type === 'note' ? 'notes' : 'canvas');
  }, [setView, commandScope]);

  const diskStatus = session?.diskStatus;
  const statusLabel = !session?.directory ? 'Auf diesem Gerät'
    : diskStatus?.kind === 'saved' ? 'Im Projektordner gespeichert'
    : diskStatus?.kind === 'pending' ? 'Speichern im Projektordner …'
    : diskStatus?.kind === 'error' ? 'Speichern im Projektordner fehlgeschlagen' : 'Projektordner verbunden';

  return <section className="nx-files-v7 nx-release-view" aria-label="Dateien im Workspace">

    {diskStatus?.kind === 'error' && <div role="alert" className="nx-files-v7-error">
      <span>{diskStatus.message} Die lokale Kopie bleibt erhalten.</span>
      <button type="button" className="nx-files-v7-button" onClick={() => void session?.saveDisk().catch(() => undefined)}>Erneut speichern</button>
    </div>}
    <div className="fl-tools">
    <nav className="nx-files-v7-areas" aria-label="Inhaltsbereich">
      <button ref={libraryTab} type="button" aria-pressed={tab === 'library'} onClick={() => setTab('library')}><FileText size={17} /> Nexus-Inhalte</button>
      <button ref={treeTab} type="button" aria-pressed={tab === 'tree'} onClick={() => setTab('tree')}><Layers3 size={17} /> Projektbaum</button>
      {session?.directory && <button type="button" aria-pressed={diskTab} onClick={() => { setVisitedDisk(true); setTab('disk'); }}><FolderOpen size={17} /> Ordnerdateien</button>}
    </nav>
      {tab === 'library' && <>
        <label className="nx-files-v7-select"><select aria-label="Inhaltstyp" value={type} onChange={event => { setType(event.target.value as ItemType | 'all'); setLimit(pageSize); }}>
          <option value="all">Alle Typen</option>{Object.entries(TYPE_META).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
        </select><ChevronDown size={15} aria-hidden="true" /></label>
        {folders.length > 0 && <label className="nx-files-v7-select"><select aria-label="Nexus-Ordner" value={folder} onChange={event => { setFolder(event.target.value); setLimit(pageSize); }}>
          <option value="all">Alle Nexus-Ordner</option>{folders.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select><ChevronDown size={15} aria-hidden="true" /></label>}
        <label className="nx-files-v7-search"><Search size={16} /><input type="search" ref={search} aria-label="Dateien durchsuchen"
          placeholder="Workspace durchsuchen" value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} /></label>
      </>}
      {session?.agent?.available && <details ref={agentMenu} className="fl-agent"
        onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.stopPropagation();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }}>
        <summary>
          <PlugZap size={16} aria-hidden="true" /> Lokaler Agent
          <span data-connected={session.agent.connected}>{session.agent.connected ? 'Verbunden' : 'Getrennt'}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </summary>
        <div className="fl-permission">
          <strong>Ordner und Canvas planen</strong>
          <p>{session.agent.connected
            ? <>Der lokale Agent hat Zugriff auf „{workspaceName}“. Beim Trennen bleiben deine Cloud-Freigaben erhalten.</>
            : <>Verbinde den Agenten für „{workspaceName}“ separat von ChatGPT in der Cloud.</>}</p>
          <AgentButton agent={session.agent} />
        </div>
      </details>}
    </div>
    {tab === 'tree' && <ProjectTree open={open} calendar={() => setView?.('calendar')} />}
    {tab === 'library' && <section className="nx-files-v7-library" aria-label="Nexus-Inhalte im Workspace">
      <div className="nx-files-v7-content" data-details={Boolean(selected)}>
        <div className="nx-files-v7-scroll">
          {visible.length ? <>
            <div className="nx-files-v7-columns" aria-hidden="true"><span>Name</span><span>Typ</span><span>Datum</span></div>
            <ul className="nx-files-v7-list">
              {visible.slice(0, limit).map(item => (
                <FileRow key={item.key} item={item} collection={item.folderId ? foldersById.get(item.folderId) : undefined}
                  selected={item.key === selected?.key} select={setSelection} open={open} />
              ))}
            </ul>
            {visible.length > limit && <button type="button" className="nx-files-v7-button nx-files-v7-more" onClick={() => setLimit(limit + pageSize)}>Weitere Inhalte</button>}
          </> : <div className="nx-files-v7-empty"><FileText size={26} /><h3>{items.length ? 'Keine passenden Inhalte' : calendarEntries ? 'Keine Einträge in der Bibliothek' : 'Dieser Workspace ist leer'}</h3>
            {items.length ? <button type="button" className="nx-files-v7-button" onClick={() => { setQuery(''); setType('all'); setFolder('all'); }}>Filter zurücksetzen</button>
              : setView && <button type="button" className="nx-files-v7-button" onClick={() => setView('notes')}>Zu Notizen</button>}
          </div>}
        </div>
        {selected && SelectedIcon && <aside id="nx-files-detail-pane" className="nx-files-v7-details" aria-label="Inhaltsdetails">
          <div className="nx-files-v7-detail-heading"><SelectedIcon size={19} /><h3>Vorschau</h3>
            <button type="button" className="nx-files-v7-button" aria-label="Details schließen" onClick={() => setSelection('')}><X size={16} /></button></div>
          <div className="fl-detail-body" key={selected.key} tabIndex={0} role="region" aria-label={selected.title}>
            <h2>{selected.title}</h2>
            <dl><dt>Typ</dt><dd>{TYPE_META[selected.type].label}</dd><dt>{selected.type === 'reminder' ? 'Erinnerungszeit' : 'Datum'}</dt><dd>{date(selected.timestamp)}</dd></dl>
            {selected.preview && (selected.type === 'note' || selected.type === 'task' || selected.type === 'reminder'
              ? <FileContentPreview content={selected.preview} />
              : <p className="nx-files-v7-preview">{selected.preview}</p>)}
            {selected.type === 'note' || selected.type === 'canvas'
              ? <ContextUsagePanel key={selected.key} target={{ kind: selected.type, id: selected.id }} navigate={setView} />
              : selected.type === 'task' && <TaskContextSummary taskId={selected.id} navigate={setView} />}
          </div>
          <div className="nx-files-v7-detail-actions nx-files-detail-actions"><button type="button" className="nx-files-v7-button" disabled={!setView}
            aria-label={`${TYPE_META[selected.type].destination}: ${selected.title}`} onClick={() => open(selected)}>{TYPE_META[selected.type].destination} <ArrowUpRight size={16} /></button></div>
        </aside>}
      </div>
    </section>}
    {visitedDisk && session?.directory && <WorkspaceFolderView key={session.directory} root={session.directory} active={diskTab} />}
    <header className="nx-files-v7-header">
      <div className="nx-files-v7-heading">
        <h2 title={workspaceName}>{workspaceName}</h2>
        <p title={projectLabel}><ProjectIcon size={14} aria-hidden="true" /><span>{projectLabel}</span></p>
      </div>
      <div className="fl-storage">
        <span className="nx-files-v7-status" role="status" data-error={diskStatus?.kind === 'error'}>
          {diskStatus?.kind === 'saved' && session?.directory && <Check size={15} aria-hidden="true" />}{statusLabel}
        </span>
        {session?.directory && <small title={session.directory}>{session.directory}</small>}
      </div>
      {tab === 'library' && <div className="nx-files-v7-count">
        <span role="status">{visible.length === items.length
          ? `${visible.length} ${visible.length === 1 ? 'Eintrag' : 'Einträge'} in der Bibliothek`
          : `${visible.length} von ${items.length} ${items.length === 1 ? 'Eintrag' : 'Einträgen'}`}</span>
        {calendarEntries && <button type="button" onClick={() => { setTab('tree'); treeTab.current?.focus(); }}>
          <CalendarDays size={14} aria-hidden="true" />Zusätzlich im Projektbaum · {calendarEntries}
        </button>}
      </div>}
      {tab === 'tree' && codes.length > 0 && <div className="nx-files-v7-count">
        <button type="button" onClick={() => { setTab('library'); libraryTab.current?.focus(); }}>
          <FileText size={14} aria-hidden="true" />{codes.length} {codes.length === 1 ? 'Code-Datei' : 'Code-Dateien'} unter „Nexus-Inhalte“
        </button>
      </div>}
      {session && <button className="nx-files-v7-button" type="button" onClick={session.returnHome}><Layers3 size={16} /> Workspace wechseln</button>}
    </header>
    <ContextNavigationNotice message={error} />
  </section>;
}
