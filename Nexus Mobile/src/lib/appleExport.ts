import { Capacitor, registerPlugin } from '@capacitor/core'
import { planningDayHorizon } from '@nexus/core/planning/planningTime'
import { persistenceRegistry } from '@nexus/core/storage/browserPersistence'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { scopedKey, workspace } from '../app/mobileWorkspace'
import { useApp } from '../store/appStore'
import { planningStore } from '../store/planningStore'
import { fingerprint, projectApple, sendChanges, type AppleItem, type AppleLedger, type AppleTarget } from './appleProjection'

export const appleAvailable = Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('NexusApple')
export const appleBridge = registerPlugin<{
  createInbox(options: { scope: string }): Promise<{ name: string }>
  readInbox(options: { scope: string }): Promise<{ name: string; items: import('./appleIncoming').Incoming[]; skipped: number }>
  requestAccess(options: { target: AppleTarget }): Promise<{ granted: boolean }>
  upsert(item: AppleItem): Promise<void>
}>('NexusApple')

const targets: AppleTarget[] = ['calendar', 'reminders']
const key = (target: AppleTarget) => scopedKey('nx-eventkit-v1-' + target)
const load = (target: AppleTarget): AppleLedger | undefined => {
  if (!appleAvailable) return
  try {
    const data = JSON.parse(localStorage.getItem(key(target)) || 'null')
    if (data?.enabled === true && data.known && typeof data.known === 'object' &&
      !Array.isArray(data.known) && Object.values(data.known).every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash))) {
      return data.known
    }
  } catch { /* Missing or unreadable preferences never enable any export. */ }
}
const ledgers = { calendar: load('calendar'), reminders: load('reminders') }
const persist = (target: AppleTarget, known: AppleLedger) => {
  localStorage.setItem(key(target), JSON.stringify({ enabled: true, known }))
  ledgers[target] = known
}

type Status = { enabled: boolean; busy: boolean; error: string; updated?: number }
const status = (target: AppleTarget): Status => ({ enabled: !!ledgers[target], busy: false, error: '' })
let snapshot = { calendar: status('calendar'), reminders: status('reminders') }
const listeners = new Set<() => void>()
export const getAppleStatus = () => snapshot
export function subscribeApple(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function report(target: AppleTarget, update: Partial<Status>) {
  snapshot = { ...snapshot, [target]: { ...snapshot[target], ...update } }
  listeners.forEach(listener => listener())
}

function items(target: AppleTarget) {
  const { tasks, reminders } = useApp.getState()
  return projectApple(target, {
    workspaceId: workspace.id, tasks, reminders, planning: planningStore.getSnapshot(),
    dayRange: planningDayHorizon, zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  })
}

async function ensureSaved() {
  await planningStore.commandOwner.ready()
  await planningStore.commandOwner.drain()
  if (workspaceOperation.isActive() || planningStore.getError() || !await persistenceRegistry.flush()) {
    throw new Error('Zuerst den Workspace erfolgreich speichern.')
  }
}

const cache = new Map<string, { value: string; hash: string }>()
async function cachedHash(item: AppleItem) {
  const id = item.target + item.key
  const value = JSON.stringify(item)
  const cached = cache.get(id)
  if (cached?.value === value) return cached.hash
  const hash = await fingerprint(item)
  if (cache.size >= 1500) cache.clear()
  cache.set(id, { value, hash })
  return hash
}

let generation = 0
let timer: number | undefined
let running = false
let pending = false
function schedule() {
  generation++
  clearTimeout(timer)
  if (workspaceOperation.isActive() || !targets.some(target => ledgers[target])) return
  timer = window.setTimeout(() => { void flush() }, 350)
}
async function flush() {
  if (running) { pending = true; return }
  if (workspaceOperation.isActive()) return
  running = true
  const batch = generation
  try {
    await ensureSaved()
    for (const target of targets) {
      const known = ledgers[target]
      if (!known || batch !== generation) continue
      report(target, { busy: true })
      const valid = () => known === ledgers[target] && generation === batch && !workspaceOperation.isActive()
      try {
        const result = await sendChanges(items(target), known, valid, item => appleBridge.upsert(item), cachedHash)
        if (!result || !valid()) continue
        if (JSON.stringify(result.confirmed) !== JSON.stringify(known)) persist(target, result.confirmed)
        report(target, { error: result.error, updated: Date.now() })
      } catch {
        if (ledgers[target]) report(target, { error: 'Export fehlgeschlagen. Bitte Zeitangaben und Gerätespeicher prüfen.' })
      } finally { report(target, { busy: false }) }
    }
  } catch {
    for (const target of targets) {
      if (ledgers[target]) report(target, { error: 'Der Workspace konnte vor dem Export nicht gesichert werden.' })
    }
  } finally {
    running = false
    if (pending) { pending = false; schedule() }
  }
}

export function stopAppleExport(target: AppleTarget) {
  ledgers[target] = undefined
  cache.clear()
  schedule()
  try {
    localStorage.removeItem(key(target))
    report(target, { enabled: false, error: '', updated: undefined })
  } catch {
    report(target, { enabled: false, error: 'Nur für diese Sitzung gestoppt. Bitte den iOS-Zugriff entziehen.' })
  }
}

// This is the only permission request. Startup and retries can never prompt.
export async function enableAppleExport(target: AppleTarget, includeExisting: boolean) {
  if (!appleAvailable || snapshot[target].busy || ledgers[target] || workspaceOperation.isActive()) return
  report(target, { busy: true, error: '' })
  try {
    if (!(await appleBridge.requestAccess({ target })).granted) {
      report(target, { error: 'Zugriff fehlt. Bitte Nexus in den iOS-Einstellungen vollständigen Zugriff erlauben.' })
      return
    }
    await ensureSaved()
    const batch = generation
    const known: AppleLedger = {}
    if (!includeExisting) {
      for (const item of items(target)) known[item.key] = await cachedHash(item)
    }
    if (workspaceOperation.isActive() || batch !== generation) throw new Error()
    persist(target, known)
    report(target, { enabled: true })
    schedule()
  } catch {
    report(target, { error: 'Freigabe konnte nicht gespeichert werden. Bitte erneut versuchen.' })
  } finally { report(target, { busy: false }) }
}

export const retryAppleExport = schedule

export function startAppleExport() {
  if (!appleAvailable) return
  const unsubscribe = [
    useApp.subscribe((state, last) => {
      if (state.tasks !== last.tasks || state.reminders !== last.reminders) schedule()
    }),
    planningStore.subscribe(schedule),
    workspaceOperation.subscribe(schedule),
  ]
  const visible = () => { if (!document.hidden) schedule() }
  document.addEventListener('visibilitychange', visible)
  schedule()
  return () => {
    generation++
    clearTimeout(timer)
    pending = false
    unsubscribe.forEach(stop => stop())
    document.removeEventListener('visibilitychange', visible)
  }
}
