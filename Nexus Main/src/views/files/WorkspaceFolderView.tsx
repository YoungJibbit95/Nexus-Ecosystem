import { useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, File, Folder, FolderOutput, Plus, RefreshCw, Save, X } from 'lucide-react';
import { draftRegistry } from '@nexus/core/storage/draftRegistry';
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation';
import { useApp } from '../../store/appStore';
import { useCanvas } from '../../store/canvasStore';
import { exportProjectFiles } from '../../app/projectFiles';
import { WorkspaceSessionContext } from '../../app/WorkspaceSessionContext';
import { joinFsPath, workspaceFileRevision } from '../../lib/workspaceFsRuntime';

type FilesApi = NonNullable<Window['api']>['fs'];
type Entry = NonNullable<Awaited<ReturnType<FilesApi['readDir']>>['entries']>[number];
type Editor = { path: string; text: string; saved: string; revision: string };
const normalized = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '');
const filename = (value: string) => normalized(value).split('/').pop() || value;
const textFiles = /\.(?:txt|md|nxtask|nxreminder|nxcanvas|nxevent|nxblock|markdown|json|jsonc|csv|ts|tsx|js|jsx|mjs|cjs|css|scss|html|xml|yml|yaml|toml|ini|py|rb|rs|go|java|cpp|c|h|sql|sh|ps1|log)$/i;
const sizes = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const names = new Intl.Collator('de', { numeric: true });
const sizeLabel = (size: number) => size < 1024 ? `${size} B` : `${sizes.format(size / 1024)} KB`;
const pageSize = 100;

export function WorkspaceFolderView({ root, active }: { root: string; active: boolean }) {
  const session = useContext(WorkspaceSessionContext);
  const [segments, setSegments] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim().toLocaleLowerCase('de'));
  const [limit, setLimit] = useState(pageSize);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<Entry>();
  const [editor, setEditor] = useState<Editor>();
  const [creation, setCreation] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [exportMessage, setExportMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [refresh, refreshList] = useState(0);
  const saving = useRef<Promise<void> | null>(null);
  const directory = segments.length ? joinFsPath(root, ...segments) : root;
  const fs = window.api?.fs;

  useEffect(() => {
    if (!active || !fs) return;
    let cancelled = false;
    setBusy('Ordner wird geladen …');
    setEntries([]);
    setLimit(pageSize);
    async function readPages(fs: FilesApi) {
      const all = new Map<string, Entry>();
      const runtime = session?.runtimeFile && normalized(session.runtimeFile).toLowerCase();
      let result = await fs.readDir(directory, false);
      while (!cancelled) {
        if (!result.ok || !result.entries) throw new Error(result.error || 'Der Ordner konnte nicht gelesen werden.');
        for (const entry of result.entries) {
          const path = normalized(entry.path);
          if (path.toLowerCase() !== runtime && filename(path) !== '.nexus-index.json' && !filename(path).startsWith('.nexus-write-')) all.set(path, entry);
        }
        if (result.nextOffset === undefined) break;
        result = await fs.readDir(directory, false, result.nextOffset);
      }
      if (!cancelled) setEntries(Array.from(all.values()).sort((left, right) =>
        Number(right.isDirectory) - Number(left.isDirectory) || names.compare(filename(left.path), filename(right.path))));
    }
    readPages(fs).catch(error => { if (!cancelled) setError(error.message); })
      .finally(() => { if (!cancelled) setBusy(''); });
    return () => { cancelled = true; };
  }, [active, directory, fs, refresh, session?.runtimeFile]);

  async function saveEditor() {
    if (saving.current) return saving.current;
    if (!editor || editor.text === editor.saved || !fs) return;
    const { path, text, revision } = editor;
    const operation = (async () => {
      const result = await fs.writeWorkspaceFile(path, text, revision);
      if (!result.ok || !result.revision) throw new Error(result.error || 'Die Datei konnte nicht gespeichert werden.');
      setEditor(current => current?.path === path ? { ...current, saved: text, revision: result.revision! } : current);
      setEntries(current => current.map(item => item.path === path ? { ...item, size: new TextEncoder().encode(text).length, mtimeMs: Date.now() } : item));
    })();
    saving.current = operation;
    try { await operation; }
    finally { if (saving.current === operation) saving.current = null; }
  }
  useEffect(() => session?.beforeLeave(saveEditor), [editor, session, fs]);

  async function perform(message: string, operation: () => Promise<void>) {
    if (busy) return;
    setBusy(message);
    setError('');
    try { await operation(); }
    catch (error) { setError(error instanceof Error ? error.message : 'Die Aktion ist fehlgeschlagen.'); }
    finally { setBusy(''); }
  }

  async function openFile(entry: Entry, reload = false) {
    if (!fs) return;
    await perform('Datei wird geladen …', async () => {
      if (reload && editor?.saved !== editor?.text && !window.confirm('Ungespeicherte Eingaben verwerfen und die Datei erneut laden?')) return;
      if (!reload) await saveEditor();
      setSelected(entry);
      setEditor(undefined);
      if (!textFiles.test(filename(entry.path))) return;
      const result = await fs.read(entry.path);
      if (!result.ok || typeof result.data !== 'string') throw new Error(result.error || 'Die Datei konnte nicht gelesen werden.');
      if (result.data.includes('\0')) throw new Error('Diese Datei enthält keine bearbeitbaren Textdaten.');
      setEditor({ path: entry.path, text: result.data, saved: result.data, revision: result.revision || await workspaceFileRevision(result.data) });
    });
  }

  const changeDirectory = (next: string[]) => perform('Ordner wird geöffnet …', async () => {
    await saveEditor();
    setEditor(undefined);
    setSelected(undefined);
    setQuery('');
    setSegments(next);
  });

  async function createFile() {
    if (!fs || creation === null) return;
    const name = creation.trim();
    await perform('Datei wird erstellt …', async () => {
      if (!name || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) || name.startsWith('.nexus-write-') || name.toLowerCase() === '.nexus-index.json') {
        throw new Error('Gib einen gültigen Dateinamen ohne Ordnerpfad ein.');
      }
      await saveEditor();
      const path = joinFsPath(directory, name);
      if (session?.runtimeFile && normalized(path).toLowerCase() === normalized(session.runtimeFile).toLowerCase()) {
        throw new Error('Diese Datei ist für den Workspace reserviert.');
      }
      const result = await fs.writeWorkspaceFile(path, '', null);
      if (!result.ok || !result.revision) throw new Error(result.error || 'Die Datei konnte nicht erstellt werden.');
      setCreation(null);
      setSelected({ path, isDirectory: false, size: 0, mtimeMs: Date.now() });
      setEditor(textFiles.test(name) ? { path, text: '', saved: '', revision: result.revision } : undefined);
      refreshList(value => value + 1);
    });
  }

  function exportFiles() {
    if (!fs || workspaceOperation.isActive()) return;
    setExportMessage('');
    void perform('Projektdateien werden exportiert …', () => workspaceOperation.run(async () => {
      draftRegistry.flush();
      const { notes, codes, tasks, reminders, folders } = useApp.getState();
      const { canvases } = useCanvas.getState();
      const result = await exportProjectFiles(root, { notes, codes, tasks, reminders, folders, canvases }, fs.writeWorkspaceFile);
      setExportMessage(`${result.count} Dateien als Kopie in ${result.directory} gespeichert.`);
      refreshList(value => value + 1);
    }, 'Projektdateien werden exportiert …'));
  }

  const visible = useMemo(() => search
    ? entries.filter(entry => filename(entry.path).toLocaleLowerCase('de').includes(search))
    : entries, [entries, search]);
  const dirty = Boolean(editor && editor.text !== editor.saved);
  return <section className="nx-files-folder" aria-label="Workspace-Ordner" hidden={!active}>
    <div className="nx-files-v7-toolbar">
      <nav className="nx-files-v7-path" aria-label="Ordnerpfad">
        <button type="button" title={root} onClick={() => void changeDirectory([])} disabled={Boolean(busy)}><Folder size={16} /> Workspace-Ordner</button>
        {segments.map((segment, index) => <span key={index}><ChevronRight size={14} />
          <button type="button" title={segment} disabled={Boolean(busy)} aria-current={index === segments.length - 1 ? 'location' : undefined}
            onClick={() => void changeDirectory(segments.slice(0, index + 1))}>{segment}</button>
        </span>)}
      </nav>
      <button type="button" className="nx-files-v7-button" onClick={() => { setError(''); refreshList(value => value + 1); }} disabled={Boolean(busy)} title="Ordner aktualisieren"><RefreshCw size={16} /> Aktualisieren</button>
      <button type="button" className="nx-files-v7-button" onClick={() => setCreation('notiz.md')} disabled={Boolean(busy)}><Plus size={16} /> Neue Datei</button>
    </div>
    {creation !== null && <form className="nx-files-v7-new" onSubmit={event => { event.preventDefault(); void createFile(); }}>
      <label htmlFor="nx-files-new-name">Dateiname</label>
      <input id="nx-files-new-name" value={creation} onChange={event => setCreation(event.target.value)} autoFocus required maxLength={150} />
      <button type="submit" className="nx-files-v7-button" disabled={Boolean(busy)}>Erstellen</button>
      <button type="button" className="nx-files-v7-button" onClick={() => setCreation(null)} aria-label="Dateierstellung abbrechen"><X size={16} /></button>
    </form>}
    <div className="nx-files-v7-toolbar">
      <label className="nx-files-v7-search"><input type="search" aria-label="Ordner durchsuchen" placeholder="In diesem Ordner suchen" value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} /></label>
      {busy && <span role="status">{busy}</span>}
      {!segments.length && <button className="nx-files-v7-button" type="button" disabled={Boolean(busy)}
        title="Erstellt eine neue Kopie in Nexus Exports. Bestehende Dateien bleiben erhalten." onClick={exportFiles}>
        <FolderOutput size={16} /> Projektdateien exportieren
      </button>}
    </div>
    {!busy && exportMessage && <p role="status">{exportMessage}</p>}
    {error && <p className="nx-files-v7-error" role="alert">{error}</p>}
    <div className="nx-files-v7-content" data-details={Boolean(selected)}>
      <div className="nx-files-v7-scroll">
        <ul className="nx-files-v7-list">
          {visible.slice(0, limit).map(entry => <li key={entry.path}>
            <button type="button" className="nx-files-v7-row" aria-pressed={selected?.path === entry.path} disabled={Boolean(busy)}
              onClick={() => entry.isDirectory ? void changeDirectory([...segments, filename(entry.path)]) : void openFile(entry)}>
              {entry.isDirectory ? <Folder size={18} /> : <File size={18} />}
              <span>{filename(entry.path)}</span><small>{entry.isDirectory ? 'Ordner' : sizeLabel(entry.size)}</small>
            </button>
          </li>)}
        </ul>
        {limit < visible.length && <button type="button" className="nx-files-v7-button nx-files-v7-more"
          onClick={() => setLimit(count => count + pageSize)}>Weitere anzeigen ({visible.length - limit})</button>}
        {!visible.length && !busy && <p className="nx-files-v7-empty">{query ? 'Keine passenden Dateien in diesem Ordner.' : 'Dieser Ordner ist leer.'}</p>}
      </div>
      {selected && <aside className="nx-files-v7-details" aria-label="Dateidetails">
        <div className="nx-files-v7-detail-heading"><h3>{filename(selected.path)}</h3><button type="button" className="nx-files-v7-button" aria-label="Dateidetails schließen"
          onClick={() => void perform('Datei wird gespeichert …', async () => { await saveEditor(); setSelected(undefined); setEditor(undefined); })}><X size={16} /></button></div>
        {editor ? <>
          <textarea aria-label={'Inhalt von ' + filename(editor.path)} spellCheck={false} value={editor.text} readOnly={Boolean(busy)}
            onChange={event => setEditor({ ...editor, text: event.target.value })}
            onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void perform('Datei wird gespeichert …', saveEditor); } }} />
          <div className="nx-files-v7-detail-actions">
            <button type="button" className="nx-files-v7-button" disabled={!dirty || Boolean(busy)} onClick={() => void perform('Datei wird gespeichert …', saveEditor)}><Save size={16} /> Speichern</button>
            <button type="button" className="nx-files-v7-button" disabled={Boolean(busy)} onClick={() => void openFile(selected, true)}>Neu laden</button>
          </div>
          {dirty && <small role="status">Ungespeicherte Änderungen</small>}
        </> : <p>{sizeLabel(selected.size)}</p>}
      </aside>}
    </div>
  </section>;
}
