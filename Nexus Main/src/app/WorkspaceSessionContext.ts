import { createContext } from 'react'
import type { WorkspaceDiskStatus } from './workspaceDiskSession'

export const WorkspaceSessionContext = createContext<{
  name: string
  directory?: string
  runtimeFile?: string
  diskStatus: WorkspaceDiskStatus
  saveDisk: () => Promise<void>
  beforeLeave: (callback: () => Promise<void>) => () => void
  returnHome: () => void
} | null>(null)
