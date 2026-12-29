import React from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'

const root = ReactDOM.createRoot(document.getElementById('root')!)
async function launch() {
  const [{ startInbox }, { PersistenceNotice }, { WorkspaceMutationGuard }, { MobileAccountProvider }, { recoverWorkspaceHandoff }, { default: App }] = await Promise.all([
    import('./lib/appleInbox'),
    import('@nexus/core/storage/PersistenceNotice'),
    import('@nexus/core/storage/WorkspaceMutationGuard'),
    import('./app/mobileAccount'),
    import('./app/workspaceHandoff'),
    import('./App'),
  ])
  const recovered = await recoverWorkspaceHandoff()
  root.render(
    <React.StrictMode>
      {recovered && <div role="status">Eine unterbrochene Übernahme wurde auf den vorherigen Stand zurückgesetzt.</div>}
      <MobileAccountProvider><App /></MobileAccountProvider>
      <WorkspaceMutationGuard />
      <PersistenceNotice />
    </React.StrictMode>
  )
  if (import.meta.env.MODE !== 'cloud-beta') void startInbox()
}

async function start() {
  if (import.meta.env.MODE !== 'cloud-beta') return launch()
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  if (!Capacitor.isNativePlatform()) throw new Error('Das native Cloud-Betaprofil fehlt.')
  const native = registerPlugin<import('@nexus/core/cloud/betaAccount').BetaCloud>('NexusCloud')
  const { startCloudBeta } = await import('@nexus/core/cloud/CloudBeta')
  const { bindBetaScope } = await import('@nexus/core/cloud/betaScope')
  const { App: lifecycle } = await import('@capacitor/app')
  await lifecycle.addListener('appStateChange', ({ isActive }) => {
    if (isActive) window.dispatchEvent(new Event('nexus-cloud-sync'))
  })
  startCloudBeta(native, 'mobile', async scope => {
    bindBetaScope(scope)
    await launch()
    const { betaRuntime } = await import('@nexus/core/cloud/betaRuntime')
    const { useApp } = await import('./store/appStore')
    const { useCanvas: canvas } = await import('./store/canvasStore')
    const { useWorkspaces: collections } = await import('./store/workspaceStore')
    const { planningStore } = await import('./store/planningStore')
    const { mobileReminderController: reminders } = await import('./lib/mobileReminderService')
    return betaRuntime(scope.id, useApp, planningStore, { canvas, collections, reminders })
  })
}

start().catch(error => root.render(
  <main role="alert" style={{ padding: 24 }}>
    <h1>Workspace-Wiederherstellung benötigt Aufmerksamkeit</h1>
    <p>{error instanceof Error ? error.message : String(error)}</p>
    <p>Die gespeicherten Daten und der Wiederherstellungspunkt wurden beibehalten.</p>
    <button onClick={() => window.location.reload()}>Erneut versuchen</button>
  </main>,
))
