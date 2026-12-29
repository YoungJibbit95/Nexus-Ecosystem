import { createContext } from 'react'
import type { WorkspaceDiskStatus } from './workspaceDiskSession'
import type { useAgent } from './useAgent'

export const WorkspaceSessionContext = createContext<{
  name: string
  directory?: string
  runtimeFile?: string
  diskStatus: WorkspaceDiskStatus
  agent: ReturnType<typeof useAgent>
  syncDocuments: () => Promise<{ imported: number }>
  documentsEnabled: boolean
  saveDisk: () => Promise<void>
  beforeLeave: (callback: () => Promise<void>) => () => void
  returnHome: () => void
} | null>(null)
