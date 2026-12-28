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
document.head.append(fonts)

const root = ReactDOM.createRoot(document.getElementById('root')!)
void window.api?.fs.releaseWorkspace?.()

async function enter(entry: WorkspaceEntry, incoming?: HomeWorkspaceImport) {
  saveWorkspaceEntry(window.localStorage, entry)
  selectWorkspaceScope(entry)
  try {
    const { prepareWorkspaceSession, WorkspaceSession } = await import('./app/WorkspaceSession')
    const recovered = await prepareWorkspaceSession(entry, incoming)
    saveWorkspaceEntry(window.localStorage, { ...entry, pendingImport: undefined })
    root.render(<React.StrictMode><WorkspaceSession entry={entry} recovered={recovered} /></React.StrictMode>)
  } catch (error) {
    root.render(<main className="nx-workspace-home-failed" role="alert">
      <h1>Workspace konnte nicht geöffnet werden</h1>
      <p>{error instanceof Error ? error.message : 'Beim Öffnen ist ein Fehler aufgetreten.'}</p>
      <button type="button" onClick={() => window.location.reload()}>Zur Workspace-Auswahl</button>
    </main>)
    throw error
  }
}

root.render(<React.StrictMode><WorkspaceHome onEnter={enter} /></React.StrictMode>)
