import { requestEntityNavigation } from '@nexus/core/planning/entityNavigation'
import { zonedDate } from '@nexus/core/planning/domain'
import type { Section } from '@nexus/core/workspace/documents'
import { openProductTarget } from './useProductNavigation'
import { workspaceRecords } from './workspaceEdits'

let active: { view: string; navigate: (next: string) => Promise<void> } | undefined
export function bindAgentNavigation(view: string, navigate: (next: string) => Promise<void>) {
  active = { view, navigate }
  return () => { if (active?.navigate === navigate) active = undefined }
}
export const agentView = () => active?.view
const views = { notes: 'notes', canvases: 'canvas', events: 'calendar', blocks: 'calendar', tasks: 'tasks', reminders: 'reminders' }

export async function showInNexus(view?: string, section?: Section, id?: string) {
  if (!active) throw Error('Nexus lädt noch. Bitte erneut versuchen.')
  const { navigate } = active
  const destination = section && Object.prototype.hasOwnProperty.call(views, section) ? views[section] : view
  if (!destination || !['dashboard', 'files', ...Object.values(views)].includes(destination)) throw Error('Unbekannte Ansicht.')
  if (section || id) {
    if (!section || !Object.prototype.hasOwnProperty.call(views, section) || !id || view) throw Error('Bereich und ID oder eine Ansicht angeben.')
    const item = workspaceRecords()[section].find(item => item.id === id)
    if (!item) throw Error('Eintrag fehlt.')
    if (section === 'notes' || section === 'canvases') {
      requestEntityNavigation('main', { kind: section === 'notes' ? 'note' : 'canvas', id })
    } else if (section === 'tasks' || section === 'reminders') {
      openProductTarget({ kind: section === 'tasks' ? 'task' : 'reminder', id }, () => {})
    } else openProductTarget({ kind: 'agenda', day: zonedDate(item.start, item.timeZone) }, () => {})
  }
  await navigate(destination)
  return { requestedView: destination }
}
