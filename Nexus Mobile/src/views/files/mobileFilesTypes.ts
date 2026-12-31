import { parseRuntimeExchange, type RuntimeExchange } from '@nexus/core/workspace/runtimeExchange'
import { Bell, Code2, Workflow, type LucideIcon } from 'lucide-react'
import { resourceIcons } from '../../components/mobile/resourceIcons'
import type { CodeFile, Note, Reminder, Task } from '../../store/appStore'
import type { Workspace } from '../../store/workspaceStore'

export const MOBILE_FILE_WORKSPACE_ICONS = ['🏠','💼','🚀','🎨','📚','🔬','🎮','💡','⚡','🌊','🎯','🔥','✨','🌿','💎','🎵']
export const MOBILE_FILE_WORKSPACE_COLORS = ['#007AFF','#5E5CE6','#FF453A','#FF9F0A','#30D158','#00C7BE','#BF5AF2','#FF6B9E','#64D2FF','#FFD60A']

export type ItemType = 'note'|'code'|'task'|'reminder'|'canvas'
export type ViewMode = 'grid'|'list'
export type SmartViewMode = 'all' | 'workspace' | 'recent' | 'pinned' | 'unassigned'

export interface FileItem {
  id: string
  title: string
  type: ItemType
  updated: string
  scheduled?: string
  preview?: string
  searchText?: string
  tags?: string[]
  status?: string
  folderId?: string | null
  pinned?: boolean
}

export type WorkspaceRuntimeState = {
    notes: Note[]
    openNoteIds: string[]
    activeNoteId: string | null
    codes: CodeFile[]
    openCodeIds: string[]
    activeCodeId: string | null
    tasks: Task[]
    reminders: Reminder[]
    folders: any[]
    canvases: any[]
    activeCanvasId: string | null
    workspaces: Workspace[]
    activeWorkspaceId: string | null
}
export type WorkspaceRuntimeSnapshot = RuntimeExchange<WorkspaceRuntimeState>

export const TYPE_META: Record<ItemType, { icon: LucideIcon; color: string; label: string; title: string }> = {
  note:     { ...resourceIcons.notes, label: 'Notiz',      title: 'Notizen' },
  code:     { icon: Code2,      color: '#af70f8', label: 'Code',       title: 'Code' },
  task:     { ...resourceIcons.tasks, label: 'Aufgabe',    title: 'Aufgaben' },
  reminder: { icon: Bell,       color: '#ff516d', label: 'Erinnerung', title: 'Erinnerungen' },
  canvas:   { icon: Workflow,   color: '#17bd99', label: 'Canvas',     title: 'Canvas' },
}

export const parseRuntimeSnapshot = (raw: string): WorkspaceRuntimeSnapshot | null =>
  parseRuntimeExchange(raw) as WorkspaceRuntimeSnapshot | null
