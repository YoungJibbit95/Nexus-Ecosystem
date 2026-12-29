import { createWorkspaceBackupSnapshot } from '../app/workspaceBackup'

self.onmessage = ({ data }: MessageEvent<Parameters<typeof createWorkspaceBackupSnapshot>[0]>) => {
  try {
    self.postMessage({ snapshot: createWorkspaceBackupSnapshot(data) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Workspace-Import fehlgeschlagen.' })
  }
}
