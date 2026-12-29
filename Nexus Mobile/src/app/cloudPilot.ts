import { useApp } from '../store/appStore'
import { planningStore } from '../store/planningStore'
import { applicationCommands } from './applicationCommands'
import { recoverWorkspaceHandoff } from './workspaceHandoff'

type PilotItem = { kind: 'note' | 'reminder'; title: string; body: string; datetime?: string }

// The lab uses an isolated browser origin. Only acknowledged pilot records are visible.
function local(): PilotItem[] {
  const { receipts } = planningStore.capturePlanning()
  const ids = new Set(Object.entries(receipts)
    .filter(([key, result]) => key.startsWith('pilot:') && result.ids.length === 1)
    .map(([, result]) => result.ids[0]))
  const { notes, reminders } = useApp.getState()
  return [
    ...notes.filter(note => ids.has(note.id)).map(({ title, content }) => ({ kind: 'note' as const, title, body: content })),
    ...reminders.filter(item => ids.has(item.id)).map(({ title, msg, datetime }) => ({ kind: 'reminder' as const, title, body: msg, datetime })),
  ]
}

export async function connectPilot() {
  // Startup recovery hydrates all transaction participants before reading receipts.
  await recoverWorkspaceHandoff()
  return {
    owner: applicationCommands,
    local,
    receipt: (key: string): string | undefined => planningStore.capturePlanning().receipts[key]?.command,
  }
}
