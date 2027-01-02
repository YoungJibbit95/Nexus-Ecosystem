import React from 'react'
import ReactDOM from 'react-dom/client'
import { ReminderOwnerBusyError } from '@nexus/core/reminders/reminderOwnerBusy'
import { installPersonalPlan } from './lib/personalPlan'
import './index.css'
import './mobileTodayLayout.css'
import './mobileNavigationLayout.css'
import './mobileToolsLayout.css'
import { choiceKey, installProject, mobileProjectMode, observeNativeAccount } from '@nexus/core/cloud/cloudControl'

// A reload is only safe before startup begins, never during workspace recovery.
document.getElementById('nx-start-retry')?.remove()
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
  installPersonalPlan()
  if (import.meta.env.MODE !== 'cloud-beta') return launch()
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  if (!Capacitor.isNativePlatform()) throw new Error('Das native Cloud-Betaprofil fehlt.')
  const native = registerPlugin<import('@nexus/core/cloud/betaAccount').BetaCloud>('NexusCloud')
  const { bindNativeViews } = await import('./app/nativeViews')
  bindNativeViews(native)
  const { startCloudBeta } = await import('@nexus/core/cloud/CloudBeta')
  const { bindBetaScope } = await import('@nexus/core/cloud/betaScope')
  const { App: lifecycle } = await import('@capacitor/app')
  await lifecycle.addListener('appStateChange', ({ isActive }) => {
    if (isActive) window.dispatchEvent(new Event('nexus-cloud-sync'))
  })
  const { ProjectLinks } = await import('@nexus/core/cloud/projectLinks')
  const links = new ProjectLinks(localStorage)
  const ios = Capacitor.getPlatform()==='ios'
  const local = ios && localStorage.getItem(mobileProjectMode)==='local' && !sessionStorage.getItem('nx-pick-cloud')
  // Do not load stores before the immutable local or remote scope has been chosen.
  const project = local ? (await import('./app/mobileWorkspace')).workspace : undefined
  let active=false
  const onDevice = (id?:string) => {
    // The picker normally consumes its hint after loading the cloud list.
    // A user returning to local work before sign-in must also leave that picker.
    sessionStorage.removeItem('nx-pick-cloud')
    localStorage.setItem(mobileProjectMode,'local')
    void import('./app/mobileWorkspace').then(({activateWorkspace,readWorkspaces,rememberLocalChoice})=>{
      if (id) activateWorkspace(id,'')
      else {
        const { active: localId } = readWorkspaces()
        rememberLocalChoice(localStorage, choiceKey(localId), !!links.get(localId))
      }
      window.location.reload()
    }).catch(()=>window.location.reload())
  }
  function connect(auto:boolean,preferAgent=false) {
    if (active) { window.dispatchEvent(new Event('nexus-cloud-settings')); return }
    active=true
    startCloudBeta(native, 'mobile', async scope => {
    if (!project) {
      bindBetaScope(scope)
      await launch()
    }
    const { betaRuntime } = await import('@nexus/core/cloud/betaRuntime')
    const { useApp } = await import('./store/appStore')
    const { useCanvas: canvas } = await import('./store/canvasStore')
    const { useWorkspaces: collections } = await import('./store/workspaceStore')
    const { planningStore } = await import('./store/planningStore')
    const { mobileReminderController: reminders } = await import('./lib/mobileReminderService')
    const { applicationCommands } = await import('./app/applicationCommands')
    return betaRuntime(scope.id, useApp, planningStore, { canvas, collections, reminders }, applicationCommands)
    },ios ? {
      project, links, auto, mobile:true, preferAgent, openLocal:onDevice,
      openOnDevice:()=>onDevice(),
      dismiss(message,renew) {
        active=false
        if(project && !renew) void native.current().then(observeNativeAccount).catch(()=>{})
        if(message) window.alert(message)
        if(renew && !message) connect(true)
      },
    } : undefined)
  }
  if (project) {
    const row=links.get(project.id)
    installProject(project.id,project.name,!row,agent=>connect(false,agent))
    await launch()
    if(row && !row.paused) connect(true)
    else void native.current().then(observeNativeAccount).catch(()=>{})
  } else {
    if (ios) localStorage.removeItem(mobileProjectMode)
    connect(false)
  }
}

start().catch(error => {
  const busy = error instanceof ReminderOwnerBusyError
  const message = error instanceof Error ? error.message : String(error)
  const invalidJournal = message === 'Recovery journal is invalid; stored data has been retained'
  root.render(
    <main role="alert" style={{
      height: '100%', overflowY: 'auto', background: '#10131d', color: '#e8eefb',
      padding: 'max(24px, env(safe-area-inset-top)) 24px max(24px, env(safe-area-inset-bottom))',
    }}>
      <div style={{ maxWidth: 420, margin: '10vh auto', display: 'grid', gap: 16, lineHeight: 1.5 }}>
        <h1 style={{ fontSize: 24, lineHeight: 1.25, overflowWrap: 'anywhere' }}>
          {busy ? 'Workspace bereits geöffnet' : 'Workspace-Wiederherstellung benötigt Aufmerksamkeit'}
        </h1>
        <p style={{ overflowWrap: 'anywhere' }}>
          {invalidJournal ? 'Der Wiederherstellungspunkt fehlt oder ist ungültig. Deine gespeicherten Daten bleiben erhalten.' : message}
        </p>
        {!busy && <p>Versuche es erneut. Wenn das Problem bleibt, lösche keine App-Daten und wende dich an den Support.</p>}
        <button type="button" onClick={() => window.location.reload()} style={{
          minHeight: 44, padding: '10px 18px', border: 0, borderRadius: 14,
          background: '#91ceff', color: '#10131d', font: 'inherit', fontWeight: 600,
        }}>Erneut versuchen</button>
      </div>
    </main>,
  )
})
