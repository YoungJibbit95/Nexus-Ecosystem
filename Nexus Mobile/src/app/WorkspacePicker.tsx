import React, { useState } from 'react'
import { betaScope } from '@nexus/core/cloud/betaScope'
import { MobileCloudEntry } from '../components/mobile/MobileCloudEntry'
import { mobileProjectMode, useCloudControl } from '@nexus/core/cloud/cloudControl'
import { Check, Cloud, Folder, Plus } from 'lucide-react'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { persistenceRegistry } from '@nexus/core/storage/browserPersistence'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { hydrateMobileSources } from './workspaceHandoff'
import { activateWorkspace, readWorkspaces, workspace } from './mobileWorkspace'

export function WorkspacePicker() {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const control = useCloudControl()
  if (import.meta.env.MODE === 'cloud-beta' && betaScope()) return <MobileCloudEntry name={workspace.name}/>
  let catalog
  try { catalog = readWorkspaces() } catch {
    return <p role="alert">Workspace-Liste nicht verfügbar. Die Daten bleiben gespeichert.</p>
  }
  const change = async (id: string | null, remote=false) => {
    if (busy || workspaceOperation.isActive()) return
    if (!window.confirm('Workspace wechseln und Nexus neu laden? Noch nicht bestätigte Formulare werden geschlossen.')) return
    setBusy(true)
    setMessage('Änderungen werden gesichert …')
    try {
      await workspaceOperation.run(async () => {
        await hydrateMobileSources()
        draftRegistry.flush()
        if (!await persistenceRegistry.flush()) throw new Error('Speichern fehlgeschlagen. Der aktuelle Workspace bleibt geöffnet.')
        if (remote) localStorage.removeItem(mobileProjectMode)
        else activateWorkspace(id, name)
        window.location.reload()
      }, 'Workspace wird gewechselt …')
    } catch (error) {
      setBusy(false)
      setMessage(error instanceof Error ? error.message : 'Wechsel fehlgeschlagen.')
    }
  }
  return <section className="nx-workspaces nx-mc-local">
    {import.meta.env.MODE==='cloud-beta' && (control?.connected ? <MobileCloudEntry/> : <button className="nx-result" disabled={busy} onClick={()=>void change(null,true)}>
      <Cloud size={19}/><span>Cloud-Workspaces öffnen</span>
    </button>)}
    {[...catalog.items].sort((a,b) => Number(b.id === workspace.id) - Number(a.id === workspace.id)).map(item => <button disabled={busy || item.id === workspace.id} key={item.id} className="nx-result"
      aria-current={item.id === workspace.id} onClick={() => void change(item.id)}>
      <Folder size={19}/><span>{item.name}{item.id === workspace.id && <small>Aktiver Workspace</small>}</span>{item.id === workspace.id && <Check size={18}/>}
    </button>)}
    <h3>Workspace anlegen</h3>
    <form className="nx-new-canvas" onSubmit={event => { event.preventDefault(); void change(null) }}>
      <input maxLength={72} required aria-label="Neuer Workspace" value={name} onChange={event => setName(event.target.value)} placeholder="Name des Workspace"/>
      <button className="nx-touch-icon" aria-label="Workspace erstellen" disabled={!name.trim() || busy}><Plus/></button>
    </form>
    {message && <div className="nx-mc-busy" role="status">{busy && <progress aria-label="Speichern"/>}{message}</div>}
  </section>
}
