import { cloudWorkspace, integratedCloud, nativeCloud, registerCloud, selectRemoteWorkspace, type OpenLocal } from './app/cloudProfile'
import { installProject, observeNativeAccount } from '@nexus/core/cloud/cloudControl'
import { ProjectLinks } from '@nexus/core/cloud/projectLinks'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { WorkspaceHome } from './app/WorkspaceHome'
import { saveWorkspaceEntry, type WorkspaceEntry } from './app/workspaceCatalog'
import { selectWorkspaceScope } from './app/workspaceScope'
import type { HomeWorkspaceImport } from './app/workspaceHomeFiles'
import './index.css'

// A parser-blocking font stylesheet delays the whole renderer on a cold network.
const fonts = document.createElement('link')
fonts.rel = 'stylesheet'
fonts.href = 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Fira+Code:wght@400;500;700&family=Inter:wght@400;500;700&family=JetBrains+Mono:wght@400;500;700&family=Manrope:wght@400;600;700&family=Outfit:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Poppins:wght@400;600;700&family=Sora:wght@400;600;700&family=Space+Grotesk:wght@400;500;700&display=swap'
if (!cloudWorkspace) document.head.append(fonts)

// Keep render exceptions in Home or the current project from unmounting
// the entire window after Electron's one-time startup check has completed.
class WorkspaceBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <main className="nx-workspace-home-failed" role="alert">
      <h1>Die Ansicht konnte nicht angezeigt werden</h1>
      <p>Ungespeicherte Eingaben können beim Neuladen verloren gehen.</p>
      <button type="button" onClick={() => window.location.reload()}>Zur Workspace-Auswahl</button>
    </main>
  }
}

const root = ReactDOM.createRoot(document.getElementById('root')!)
void window.api?.fs.releaseWorkspace?.()

let current: WorkspaceEntry | undefined
let opening = false
let managing = false

async function enter(entry: WorkspaceEntry, incoming?: HomeWorkspaceImport) {
  if (current || (managing && !cloudWorkspace)) throw Error('Bitte die Cloud-Auswahl zuerst schließen.')
  current = entry
  if (!cloudWorkspace) saveWorkspaceEntry(window.localStorage, entry)
  selectWorkspaceScope(entry)
  try {
    const { prepareWorkspaceSession, WorkspaceSession } = await import('./app/WorkspaceSession')
    const recovered = await prepareWorkspaceSession(entry, incoming)
    if (!cloudWorkspace) saveWorkspaceEntry(window.localStorage, { ...entry, pendingImport: undefined })
    root.render(<React.StrictMode><WorkspaceBoundary><WorkspaceSession entry={entry} recovered={recovered} /></WorkspaceBoundary></React.StrictMode>)
    if (integratedCloud && !cloudWorkspace) {
      const row = new ProjectLinks(window.localStorage).get(entry.id)
      installProject(entry.id,entry.name,!row,agent=>{
        void openCloud(undefined,false,agent).catch(()=>window.alert('Die Cloud-Einrichtung konnte nicht geöffnet werden.'))
      })
      // Only a previously signed-in account can provide an entry hint. No workspace contents are sent.
      if ((!row || row.paused) && nativeCloud) void nativeCloud.current().then(observeNativeAccount).catch(()=>{})
      // A local workspace must remain usable without a network or a cloud login.
      void openCloud(undefined, true).catch(() => {
        window.alert('Cloud pausiert. Dein lokaler Workspace bleibt verfügbar.')
      })
    }
  } catch (error) {
    root.render(<main className="nx-workspace-home-failed" role="alert">
      <h1>Workspace konnte nicht geöffnet werden</h1>
      <p>{error instanceof Error ? error.message : 'Beim Öffnen ist ein Fehler aufgetreten.'}</p>
      <button type="button" onClick={() => window.location.reload()}>Zur Workspace-Auswahl</button>
    </main>)
    throw error
  }
}

async function openCloud(openLocal?: OpenLocal, auto = false, preferAgent = false) {
  if (!nativeCloud || opening) return false
  if (managing) {
    if (!auto) window.dispatchEvent(new Event('nexus-cloud-settings'))
    return true
  }
  const project = current
  const links = new ProjectLinks(window.localStorage)
  if (auto && project) {
    const row = links.get(project.id)
    if (!row || row.paused) return false
  }
  opening = true
  try {
    const { startCloudBeta } = await import('@nexus/core/cloud/CloudBeta')
    const { useTheme } = await import('./store/themeStore')
    if (current !== project) return false
    managing = true
    startCloudBeta(nativeCloud, 'main', async scope => {
      if (!project) {
        await window.api?.agent?.stop()
        selectRemoteWorkspace()
        await enter({ ...scope, openedAt: new Date().toISOString() })
      }
      // Bind the journal to the verified account + remote. The editor,
      // directory grant, drafts and local persistence retain their own ID.
      const { betaRuntime } = await import('@nexus/core/cloud/betaRuntime')
      const { useApp } = await import('./store/appStore')
      const { useCanvas: canvas } = await import('./store/canvasStore')
      const { useWorkspaces: collections } = await import('./store/workspaceStore')
      const { planningStore } = await import('./store/planningStore')
      const { reminderController: reminders } = await import('./lib/reminderService')
      const { applicationCommands } = await import('./app/applicationCommands')
      return betaRuntime(scope.id, useApp, planningStore, { canvas, collections, reminders }, applicationCommands)
    }, integratedCloud ? {
      project, links, auto, openLocal, preferAgent,
      applyTheme(node) {
        const update = () => {
          const theme = useTheme.getState()
          node.style.setProperty('--nxb-surface', theme.bg)
          node.style.setProperty('--nxb-ink', theme.mode === 'light' ? '#18202c' : '#f3f6fc')
          node.style.setProperty('--nxb-accent', theme.accent)
          node.style.setProperty('--nxb-font', theme.globalFont)
          node.style.colorScheme = theme.mode
        }
        update()
        return useTheme.subscribe(update)
      },
      dismiss(message, renew) {
        managing = false
        if (project && !renew) void nativeCloud?.current().then(observeNativeAccount).catch(()=>{})
        if (message) window.alert(message)
        if (renew && project && !message) void openCloud(undefined, true).catch(() => window.alert('Cloud pausiert.'))
      },
    } : undefined)
    return true
  } catch (error) {
    managing = false
    throw error
  } finally { opening = false }
}

if (cloudWorkspace) {
  void openCloud().then(ok => { if (!ok) throw Error('profile') })
    .catch(() => root.render(<main role="alert">Das native Cloud-Betaprofil ist nicht verfügbar.</main>))
} else {
  if (integratedCloud) registerCloud(openCloud)
  root.render(<React.StrictMode><WorkspaceBoundary><WorkspaceHome onEnter={enter} /></WorkspaceBoundary></React.StrictMode>)
}
