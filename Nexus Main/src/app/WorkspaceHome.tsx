import { openMainCloud } from './cloudProfile'
import './connectionEntry.css'
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Cloud, Folder, FolderOpen, HardDrive, Laptop, Layers3,
  LayoutGrid, Maximize2, Minus, Plus, Search, Smartphone, X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { directoryWorkspaceName, findWorkspaceDirectory, localWorkspace, readWorkspaceCatalog, type WorkspaceEntry } from './workspaceCatalog'
import { createHomeWorkspace, readHomeWorkspace, type HomeWorkspaceImport } from './workspaceHomeFiles'
import './workspaceHome.css'
import { AgentButton, useAgent } from './useAgent'

const formatOpened = (value: string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' }).format(date)
}

function readCatalog() {
  try { return { entries: readWorkspaceCatalog(window.localStorage), failure: '' } }
  catch { return { entries: [], failure: 'Die Workspace-Liste konnte nicht gelesen werden.' } }
}

export function WorkspaceHome({ onEnter }: {
  onEnter: (entry: WorkspaceEntry, incoming?: HomeWorkspaceImport) => Promise<void>
}) {
  const [catalog] = useState(readCatalog)
  const [error, setError] = useState(catalog.failure)
  const [busy, setBusy] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [directory, setDirectory] = useState<string>()
  const [filter, setFilter] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const inFlight = useRef(false)
  const fs = window.api?.fs
  const controls = window.api?.window
  const cloudButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    try {
      if (openMainCloud && window.sessionStorage.getItem('nx-pick-cloud')) cloudButton.current?.click()
    } catch { /* The local workspace picker remains available without storage. */ }
  }, [])

  async function perform(message: string, operation: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(message)
    setError('')
    try { await operation() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Der Workspace konnte nicht geöffnet werden.') }
    finally { inFlight.current = false; setBusy('') }
  }

  async function pickDirectory(suggestedPath?: string) {
    if (!fs) return null
    const result = await fs.pickDirectory(suggestedPath)
    if (result.canceled) return null
    if (!result.ok || !result.path) throw new Error(result.error || 'Der Ordner konnte nicht ausgewählt werden.')
    return result.path
  }

  async function enter(entry: WorkspaceEntry, incoming?: HomeWorkspaceImport, byAgent = false) {
    if (!byAgent) await window.api?.agent?.stop()
    if (entry.directory) {
      const access = await fs?.activateWorkspace(entry.directory)
      if (!access?.ok) throw new Error(access?.error || 'Workspace-Ordner konnte nicht freigegeben werden.')
    }
    setBusy('Workspace wird geladen …')
    await onEnter({ ...entry, disk: incoming?.disk ?? entry.disk, openedAt: new Date().toISOString() }, incoming)
  }

  const openFolder = (suggested?: WorkspaceEntry) => perform('Ordnerauswahl wird geöffnet …', async () => {
    const selected = await pickDirectory(suggested?.directory)
    if (!selected || !fs) return
    const existing = findWorkspaceDirectory(catalog.entries, selected)
    if (existing?.disk && !existing.pendingImport) {
      await enter(existing)
      return
    }
    setBusy('Workspace-Dateien werden gelesen …')
    const incoming = await readHomeWorkspace(selected, fs)
    await enter(existing ?? {
      id: crypto.randomUUID(), name: directoryWorkspaceName(selected),
      directory: selected, openedAt: '', pendingImport: true,
    }, incoming)
  })

  const create = () => perform('Workspace wird erstellt …', async () => {
    const cleanName = name.trim()
    if (!cleanName) throw new Error('Gib dem Workspace einen Namen.')
    if (directory && findWorkspaceDirectory(catalog.entries, directory)) {
      throw new Error('Der Ordner gehört bereits zu einem Workspace. Wähle einen anderen Ordner.')
    }
    const incoming = directory && fs ? await createHomeWorkspace(directory, cleanName, fs) : undefined
    await enter({ id: crypto.randomUUID(), name: cleanName, directory, openedAt: '', pendingImport: Boolean(incoming),
      documentFiles: Boolean(directory && fs?.organizeDocuments) }, incoming)
  })

  const agent = useAgent(true, async ({ action, name, directory }) => {
    if (action === 'status') return { screen: 'home' }
    if (!fs || !directory || !['create', 'open'].includes(action)) throw Error('Öffne zuerst einen Workspace.')
    if (inFlight.current) throw Error('Workspace-Auswahl ist beschäftigt.')
    inFlight.current = true
    setBusy(action === 'create' ? 'Workspace wird erstellt …' : 'Workspace-Dateien werden geprüft …')
    try {
      const existing = findWorkspaceDirectory(catalog.entries, directory)
      if (existing && action === 'create') throw Error('Workspace bereits im Katalog vorhanden.')
      const incoming = action === 'create' ? await createHomeWorkspace(directory, name, fs)
        : existing?.disk && !existing.pendingImport ? undefined : await readHomeWorkspace(directory, fs)
      if (incoming && incoming.kind !== 'runtime') throw Error('Workspace konnte nicht gelesen werden.')
      const entry = existing ?? { id: crypto.randomUUID(), name, directory, openedAt: '', pendingImport: true, documentFiles: action === 'create' }
      if (existing?.disk && !incoming) {
        const latest = await readHomeWorkspace(directory, fs)
        if (latest.kind !== 'runtime' || latest.disk.revision !== existing.disk.revision) throw Error('Workspace extern geändert. Bitte in Nexus prüfen.')
      }
      await enter(entry, incoming, true)
      return { workspace: entry.id, name: entry.name, screen: 'workspace' }
    } finally { inFlight.current = false; setBusy('') }
  })

  const needle = filter.trim().toLocaleLowerCase('de-DE')
  const visible = (entry: WorkspaceEntry) => !needle ||
    [entry.name, entry.directory].some(value => value?.toLocaleLowerCase('de-DE').includes(needle))
  const entries = catalog.entries.filter(visible)
  const showLocal = visible(localWorkspace)
  const count = entries.length + Number(showLocal)

  return <div className="nx-workspace-home">
    <header className="nx-workspace-home-chrome">
      <span className="nx-workspace-home-brand"><Layers3 size={17} aria-hidden="true" /> Nexus</span>
      {controls && <div className="nx-workspace-home-window">
        <button type="button" aria-label="Fenster minimieren" onClick={() => controls.minimize()}><Minus size={16} /></button>
        <button type="button" aria-label="Fenster maximieren oder wiederherstellen" onClick={() => controls.maximize()}><Maximize2 size={15} /></button>
        <button type="button" aria-label="Fenster schließen" onClick={() => controls.close()}><X size={17} /></button>
      </div>}
    </header>

    <main className="nx-workspace-home-main" aria-labelledby="nx-workspace-home-title">
      <div className="nx-workspace-home-hero">
        <span className="nx-workspace-home-icon"><Layers3 size={25} aria-hidden="true" /></span>
        <div>
          <h1 id="nx-workspace-home-title">Workspaces</h1>
          <p>{catalog.entries.length ? 'Wähle einen Workspace oder starte ein neues Projekt.' :
            'Ein Workspace bündelt deine Notizen, Aufgaben und Termine.'}</p>
        </div>
        {!creating && <div className="nx-workspace-home-actions">
          <button type="button" className="nx-workspace-home-primary" disabled={Boolean(busy)} onClick={() => setCreating(true)}>
            <Plus size={18} /> Neuer Workspace
          </button>
          {fs && <button type="button" disabled={Boolean(busy)} onClick={() => openFolder()}>
            <FolderOpen size={18} /> Workspace-Ordner öffnen
          </button>}
        </div>}
      </div>
      {creating && <form className="nx-workspace-home-create" onSubmit={event => { event.preventDefault(); void create() }}>
        <h2>Neuer Workspace</h2>
        <p>{directory ? 'Nexus legt die Workspace-Dateien im gewählten Ordner ab.' :
          'Dein Workspace wird auf diesem Gerät gespeichert.'}</p>
        <label htmlFor="nx-new-workspace-name">Name</label>
        <input id="nx-new-workspace-name" autoFocus placeholder="z. B. Projektplanung" required maxLength={80}
          value={name} onChange={event => setName(event.target.value)} disabled={Boolean(busy)} />
        {fs && <>
          <button type="button" disabled={Boolean(busy)} onClick={() => void perform('Ordnerauswahl wird geöffnet …', async () => {
            const selected = await pickDirectory()
            if (selected) setDirectory(selected)
          })}><Folder size={17} /> {directory ? 'Ordner ändern' : 'Ordner wählen (optional)'}</button>
          {directory && <div className="nx-workspace-home-directory">
            <span title={directory}>{directory}</span>
            <button type="button" aria-label="Ordner aus der Auswahl entfernen" disabled={Boolean(busy)} onClick={() => setDirectory(undefined)}><X size={14} /></button>
          </div>}
        </>}
        <div className="nx-workspace-home-form-actions">
          <button type="button" disabled={Boolean(busy)} onClick={() => { setCreating(false); setError(catalog.failure) }}>Abbrechen</button>
          <button type="submit" className="nx-workspace-home-primary" disabled={Boolean(busy) || !name.trim()}>Erstellen</button>
        </div>
      </form>}
      {busy && <div className="nx-workspace-home-status" role="status">{busy}<span aria-hidden="true" /></div>}
      {error && <p className="nx-workspace-home-error" role="alert">{error}</p>}

      <div className="nx-workspace-home-grid" aria-busy={Boolean(busy)}>
        <section className="nx-workspace-home-library" aria-labelledby="nx-workspace-home-library-title">
          <div className="nx-workspace-library-header">
            <h2 id="nx-workspace-home-library-title"><LayoutGrid size={18} aria-hidden="true" />Deine Workspaces
              <span aria-live="polite">{count}</span>
            </h2>
            {catalog.entries.length > 2 && <label className="nx-workspace-search">
              <Search size={16} aria-hidden="true" />
              <input ref={search} type="search" aria-label="Workspaces nach Name oder Pfad durchsuchen"
                placeholder="Name oder Pfad" value={filter} onChange={event => setFilter(event.target.value)} />
            </label>}
          </div>
          {!fs && <p>Ordner lassen sich in der Desktop-App öffnen.</p>}
          {count > 0 ? <ul>
            {showLocal && <li>
              <button type="button" disabled={Boolean(busy)} onClick={() => void perform('Workspace wird geladen …', () => enter(localWorkspace))}>
                <span className="nx-workspace-home-icon nx-local-icon"><HardDrive size={19} /></span>
                <span className="nx-workspace-home-row-text"><strong>{localWorkspace.name}</strong><small>{catalog.entries.length ? 'Auf diesem Gerät' : 'Direkt starten, ohne Anmeldung'}</small></span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            </li>}
            {entries.map(entry => <li key={entry.id} data-import={entry.pendingImport || undefined}>
              <button type="button" disabled={Boolean(busy) || Boolean(entry.directory && !fs)}
                onClick={() => entry.directory ? openFolder(entry) : void perform('Workspace wird geladen …', () => enter(entry))}>
                <span className="nx-workspace-home-icon">{entry.directory ? <Folder size={19} /> : <Layers3 size={19} />}</span>
                <span className="nx-workspace-home-row-text"><strong dir="auto">{entry.name}</strong><small title={entry.directory}>
                  {entry.pendingImport ? 'Import fortsetzen' : entry.directory || 'Auf diesem Gerät'}
                </small></span>
                <time dateTime={entry.openedAt}>{formatOpened(entry.openedAt)}</time>
                {entry.pendingImport ? <ArrowDownRight size={17} aria-hidden="true" /> : <ArrowUpRight size={17} aria-hidden="true" />}
              </button>
            </li>)}
          </ul> : <div className="nx-workspace-empty">
            <Search size={22} aria-hidden="true" />
            <strong>Kein Workspace gefunden</strong>
            <button type="button" onClick={() => { setFilter(''); search.current?.focus() }}>Alle anzeigen</button>
          </div>}
        </section>

        {!creating && openMainCloud && <section className="nx-workspace-cloud" aria-labelledby="nx-workspace-cloud-title">
          <div className="nx-workspace-route" aria-hidden="true">
            <Laptop size={24} /><span /><Cloud size={30} /><span /><Smartphone size={22} />
          </div>
          <div className="nx-workspace-cloud-copy">
            <h2 id="nx-workspace-cloud-title">Nexus Cloud &amp; ChatGPT</h2>
            <p>Öffne ein Cloud-Projekt auf diesem Gerät. Was ChatGPT sehen und ändern darf, legst du im Projekt fest.</p>
          </div>
          <button className="nx-link-entry" type="button" disabled={Boolean(busy)}
            ref={cloudButton} onClick={() => void perform('Cloud-Workspace wird geöffnet …', async () => {
              const opened = await openMainCloud?.(id => {
                const target = [localWorkspace, ...catalog.entries].find(entry => entry.id === id)
                if (!target) { setError('Öffne das verknüpfte Projekt über seinen ursprünglichen Ordner.'); return }
                if (target.directory) void openFolder(target)
                else void perform('Workspace wird geladen …', () => enter(target))
              })
              if (!opened) throw new Error('Die Cloud-Auswahl wird bereits geöffnet.')
            })}>
            Cloud-Workspace öffnen <ArrowRight size={17} aria-hidden="true" />
          </button>
        </section>}
        {!creating && <AgentButton agent={agent} />}
      </div>
    </main>
  </div>
}
