import { PersistenceNotice } from '@nexus/core/storage/PersistenceNotice'
import { WorkspaceMutationGuard } from '@nexus/core/storage/WorkspaceMutationGuard'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { recoverWorkspaceRestore } from './app/workspaceRestore'
import './index.css'

// A parser-blocking font stylesheet delays the whole renderer on a cold network.
const fonts = document.createElement('link')
fonts.rel = 'stylesheet'
fonts.href = 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Fira+Code:wght@400;500;700&family=Inter:wght@400;500;700&family=JetBrains+Mono:wght@400;500;700&family=Manrope:wght@400;600;700&family=Outfit:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Poppins:wght@400;600;700&family=Sora:wght@400;600;700&family=Space+Grotesk:wght@400;500;700&display=swap'
document.head.append(fonts)

const root = ReactDOM.createRoot(document.getElementById('root')!)
// A large or recovering workspace may outlive the Electron empty-renderer check.
root.render(<main role="status" style={{ padding: 32, color: '#d7e6ff' }}>Workspace wird geladen …</main>)
recoverWorkspaceRestore().then(recovered => root.render(
  <React.StrictMode>
    {recovered && <div role="status">Eine unterbrochene Wiederherstellung wurde auf den vorherigen Stand zurückgesetzt.</div>}
    <App />
    <WorkspaceMutationGuard />
    <PersistenceNotice />
  </React.StrictMode>,
)).catch(error => root.render(
  <main role="alert" style={{ padding: 32 }}>
    <h1>Workspace-Wiederherstellung benötigt Aufmerksamkeit</h1>
    <p>{error instanceof Error ? error.message : String(error)}</p>
    <p>Die gespeicherten Daten und der Wiederherstellungspunkt wurden beibehalten.</p>
    <button onClick={() => window.location.reload()}>Erneut versuchen</button>
  </main>,
))
