import { parseRuntimeExchange, type RuntimeExchange } from '@nexus/core/workspace/runtimeExchange'
import { Bell, CheckSquare, Code2, FileText, PenSquare } from 'lucide-react'
import type { FC } from 'react'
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
  preview?: string
  tags?: string[]
  lang?: string
  priority?: string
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

export const TYPE_META: Record<ItemType, { icon: FC<any>; color: string; label: string }> = {
  note:     { icon: FileText,    color: '#007AFF', label: 'Notiz' },
  code:     { icon: Code2,       color: '#BF5AF2', label: 'Code' },
  task:     { icon: CheckSquare, color: '#FF9F0A', label: 'Aufgabe' },
  reminder: { icon: Bell,        color: '#FF453A', label: 'Erinnerung' },
  canvas:   { icon: PenSquare,   color: '#30D158', label: 'Canvas' },
}

export const parseRuntimeSnapshot = (raw: string): WorkspaceRuntimeSnapshot | null =>
  parseRuntimeExchange(raw) as WorkspaceRuntimeSnapshot | null
