import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { parseAssistantDraft } from '../../packages/nexus-core/src/assistant-planning/draft'
import { SettingsAssistantPlanningPanel } from '../../Nexus Main/src/views/settings/SettingsAssistantPlanningPanel'
import { previewAssistantPlan } from '../../Nexus Main/src/app/assistantPlan'
import { assistantContextChoices, serializeAssistantContext } from '../../Nexus Main/src/app/assistantContext'
import { captureWorkspaceBackup } from '../../Nexus Main/src/app/workspaceRestore'
import { useApp } from '../../Nexus Main/src/store/appStore'
import { useCanvas } from '../../Nexus Main/src/store/canvasStore'
import { planningCommands, planningStore } from '../../Nexus Main/src/store/planningStore'
import { useWorkspaces } from '../../Nexus Main/src/store/workspaceStore'

const planText = JSON.stringify({
  format: 'nexus-assistant-draft', version: 1, bundleId: 'f90b53a7-6ebb-461d-9e03-7619bc5beddd',
  title: 'Browser-Testprojekt', timeZone: 'Europe/Berlin',
  notes: [{ key: 'brief', title: 'Produktbriefing', markdown: 'Testkontext', magic: [{ template: 'nexus-checklist', values: { rows: 'Entwurf | false' } }] }],
  tasks: [{ key: 'draft', title: 'Entwurf erarbeiten', noteKey: 'brief', deadline: '2099-12-02', subtasks: ['Material sammeln'] }],
  reminders: [{ key: 'follow-up', title: 'Review vorbereiten', datetime: '2099-12-02T09:00:00+01:00', noteKey: 'brief', taskKey: 'draft' }],
  events: [{ key: 'meeting', title: 'Projektstart', start: '2099-12-01T10:00:00+01:00', end: '2099-12-01T11:00:00+01:00' }],
  blocks: [{ key: 'focus', taskKey: 'draft', start: '2099-12-01T12:00:00+01:00', end: '2099-12-01T13:00:00+01:00' }],
  canvases: [{ key: 'roadmap', title: 'Roadmap', nodes: [
    { key: 'milestone', title: 'Erster Entwurf', type: 'milestone' },
    { key: 'task', title: 'Entwurf erarbeiten', type: 'task', ref: 'draft' },
  ], connections: [{ from: 'task', to: 'milestone', label: 'liefert' }] }],
})
const earlierNote = {
  id: 'existing-test-note', title: 'Vorhandene Notiz', content: 'Persönlicher Arbeitsstand',
  tags: [], dirty: false, created: '2026-01-01', updated: '2026-01-01',
}

async function eventually<T>(check: () => T | undefined | null | false): Promise<T> {
  for (let attempt = 0; attempt < 160; attempt++) {
    const value = check()
    if (value) return value
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  throw new Error('Settings flow did not finish in time')
}

export async function runAssistantPlanningStage(stage: string, assert: (condition: unknown, message: string) => void) {
  const draft = parseAssistantDraft(planText)
  await captureWorkspaceBackup()
  if (stage === 'assistant-planning') useApp.setState(state => ({ notes: [...state.notes, earlierNote] }))
  const initialNoteCount = useApp.getState().notes.length
  const workspaceName = 'Planungs-Testworkspace'
  const workspace = stage === 'assistant-planning'
    ? useWorkspaces.getState().addWorkspace(workspaceName, '📁', '#007AFF')
    : useWorkspaces.getState().workspaces.find(item => item.name === workspaceName)!
  const verify = async () => {
    const note = useApp.getState().notes.find(note => note.title === 'Produktbriefing')!
    const task = useApp.getState().tasks.find(task => task.title === 'Entwurf erarbeiten')!
    const reminder = useApp.getState().reminders.find(reminder => reminder.title === 'Review vorbereiten')!
    const board = useCanvas.getState().canvases.find(canvas => canvas.name === 'Roadmap')!
    const planning = planningStore.capturePlanning()
    const savedWorkspace = useWorkspaces.getState().workspaces.find(item => item.id === workspace.id)!
    assert(note.content.includes('nexus-checklist') && note.content.includes(`task:${task.id}`) && note.content.includes(`reminder:${reminder.id}`), 'Notes Magic stores real task and reminder links')
    assert(task.linkedNoteId === note.id && reminder.linkedTaskId === task.id && board.nodes[1].linkedTaskId === task.id && board.connections[0].fromId === board.nodes[1].id, 'task, reminder, Canvas node and connection resolve to native entities')
    assert(savedWorkspace.noteIds.includes(note.id) && savedWorkspace.taskIds.includes(task.id) && savedWorkspace.reminderIds.includes(reminder.id) && savedWorkspace.canvasIds.includes(board.id), 'the chosen workspace owns the new entries')
    assert(planning.events.some(event => event.title === 'Projektstart') && planning.blocks.some(block => block.taskId === task.id && block.acceptedIssues.some(issue => issue.code === 'unknown-coverage')), 'agenda stores event and work block with accepted issues')
    assert(useApp.getState().notes.find(note => note.id === earlierNote.id)?.content === earlierNote.content, 'an existing unrelated note survives import')
    assert(useApp.getState().notes.filter(note => note.title === 'Produktbriefing').length === 1 && (await previewAssistantPlan(draft, workspace.id)).status === 'imported', 'the receipt survives and prevents duplicates')
    const context = assistantContextChoices((await captureWorkspaceBackup()).data)
    const json = JSON.parse(serializeAssistantContext(context, new Set([`notes:${note.id}`])))
    assert(json.notes.length === 1 && json.notes[0].markdown.includes('Testkontext') && !json.tasks && !json.events && json.calendarCoverage === 'partial', 'only selected context leaves the export')
  }
  if (stage === 'assistant-planning-reload') return verify()

  const host = document.getElementById('root')!
  const root = createRoot(host)
  const button = (label: string) => Array.from(host.querySelectorAll('button')).find(node => node.textContent === label)
  const busy = () => host.querySelector('[role=status]')?.textContent === 'Bitte warten …'
  try {
    useWorkspaces.getState().setActive(workspace.id)
    flushSync(() => root.render(<SettingsAssistantPlanningPanel />))
    const file = host.querySelector<HTMLInputElement>('input[type=file]')!
    const transfer = new DataTransfer()
    transfer.items.add(new File([planText], 'test.nexus-plan.json', { type: 'application/json' }))
    file.files = transfer.files
    file.dispatchEvent(new Event('change', { bubbles: true }))

    const confirmButton = await eventually(() => button(`In ${workspaceName} übernehmen`))
    assert(confirmButton.disabled && useApp.getState().notes.length === initialNoteCount, 'upload previews all entries and requires review before saving')
    const { generation, revision } = planningStore.capturePlanning()
    const change = await planningCommands.execute({
      key: 'test-conflict', kind: 'capture-event', expected: { generation, revision },
      fields: { title: 'Bestehender Termin', start: '2099-12-01T10:30:00+01:00', end: '2099-12-01T11:30:00+01:00',
        allDay: false, timeZone: draft.timeZone, source: { kind: 'manual' } },
    })
    assert(change.ok, 'a new overlapping commitment entered the live agenda')
    host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click()
    await eventually(() => !confirmButton.disabled)
    confirmButton.click()
    await eventually(() => host.querySelector('[role=alert]')?.textContent?.includes('geändert') && !busy())
    assert(useApp.getState().notes.length === initialNoteCount, 'a stale preview saves nothing')

    button('Entwurf prüfen')!.click()
    const checkedButton = await eventually(() => button(`In ${workspaceName} übernehmen`))
    assert(host.textContent?.includes('Bestehender Termin'), 'the revised preview names the conflicting commitment')
    host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click()
    await eventually(() => !checkedButton.disabled)
    checkedButton.click()
    await eventually(() => host.querySelector('[role=status]')?.textContent?.includes('in Nexus gespeichert'))
    await verify()
  } finally { root.unmount() }
}
