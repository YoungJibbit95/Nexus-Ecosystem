import { App as CapacitorApp } from '@capacitor/app'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { scopedKey, workspace } from '../app/mobileWorkspace'
import { mutateMobileWorkspaceSources } from '../app/workspaceHandoff'
import { planningStore } from '../store/planningStore'
import { appleAvailable, appleBridge } from './appleExport'
import { importIncoming, incomingId } from './appleIncoming'

const key = scopedKey('nx-eventkit-inbox-v1')
function readName() {
  if (!appleAvailable) return ''
  try { return localStorage.getItem(key) || '' } catch { return '' }
}
const listeners = new Set<() => void>()
let snapshot = { name: readName(), busy: false, message: '', error: false }
let epoch = 0
let applying = false
function update(values: Partial<typeof snapshot>) {
  snapshot = { ...snapshot, ...values }
  listeners.forEach(fn => fn())
}
export const inboxStatus = () => snapshot
export function subscribeInbox(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export async function connectInbox() {
  if (snapshot.busy || snapshot.name || !appleAvailable) return
  update({ busy: true, message: '', error: false })
  try {
    if (!(await appleBridge.requestAccess({ target: 'reminders' })).granted) {
      throw new Error('Bitte in iOS den vollständigen Zugriff auf Erinnerungen erlauben.')
    }
    const { name } = await appleBridge.createInbox({ scope: workspace.id })
    localStorage.setItem(key, name)
    epoch++
    update({ name })
  } catch (error) {
    update({ error: true, message: error instanceof Error ? error.message : 'Einrichtung fehlgeschlagen.' })
  } finally { update({ busy: false }) }
  if (snapshot.name) void refreshInbox()
}

export function detachInbox() {
  if (applying) return
  epoch++
  update({ name: '', message: '', error: false })
  try { localStorage.removeItem(key) }
  catch { update({ error: true, message: 'Nur für diese Sitzung pausiert. Bitte iOS-Zugriff entziehen.' }) }
}

export async function refreshInbox() {
  if (!appleAvailable || !snapshot.name || snapshot.busy || workspaceOperation.isActive()) return
  const current = epoch
  update({ busy: true, message: '', error: false })
  try {
    await planningStore.commandOwner.ready()
    const { name, items, skipped } = await appleBridge.readInbox({ scope: workspace.id })
    if (epoch !== current) return
    if (workspaceOperation.isActive()) throw new Error('Workspace beschäftigt. Bitte erneut prüfen.')
    const { receipts } = planningStore.getSnapshot()
    const fresh = items.filter(item => !receipts[incomingId(item)])
    let added = 0, omitted = skipped
    if (fresh.length) {
      applying = true
      await mutateMobileWorkspaceSources((state, planning) => {
        if (epoch !== current) throw new Error('Eingang getrennt.')
        const next = importIncoming(state, planning, fresh, new Date().toISOString())
        added = next.added
        omitted += next.skipped
        return { state: next.state, planning: next.planning }
      })
    }
    update({ name, message: added + ' neu übernommen' + (omitted ? ' · ' + omitted + ' übersprungen. Uhrzeiten, Länge und Wiederholungen prüfen.' : '.') })
  } catch (error) {
    if (current === epoch) update({ error: true, message: error instanceof Error ? error.message : 'Eingang konnte nicht gelesen werden.' })
  } finally {
    applying = false
    update({ busy: false })
  }
}

// Installed once after handoff recovery. App activation and manual refresh
// are the only triggers, with no background polling or automatic prompts.
export function startInbox() {
  if (!appleAvailable) return
  const visible = () => { if (!document.hidden && snapshot.name) void refreshInbox() }
  // Capacitor forwards native activation even when WKWebView keeps the
  // document visible. Fall back to the DOM on older shells.
  void CapacitorApp.addListener('appStateChange', state => {
    if (state.isActive && snapshot.name) void refreshInbox()
  }).catch(() => document.addEventListener('visibilitychange', visible))
  visible()
}
