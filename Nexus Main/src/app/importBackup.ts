import { createWorkspaceBackupSnapshot, type WorkspaceBackupSnapshot } from './workspaceBackup'

type Sources = Parameters<typeof createWorkspaceBackupSnapshot>[0]
type Result = { snapshot: WorkspaceBackupSnapshot } | { error: string }

function openWorker() {
  return new Worker(new URL('../workers/importBackupWorker.ts', import.meta.url), { type: 'module' })
}

// Only the pure snapshot builder runs off-thread. The restore transaction
// still verifies the returned schema and checksum before any journal write.
export async function buildImportBackup(sources: Sources, open = openWorker) {
  const { notes, codes, tasks } = sources.app
  let volume = 0
  for (const list of [notes, codes]) {
    for (const entry of list) volume += entry.content.length
  }
  for (const canvas of sources.canvas.canvases) volume += canvas.nodes.length * 512
  if (volume < 512 * 1024 && tasks.length < 1_000) return createWorkspaceBackupSnapshot(sources)

  let worker: Worker | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let result: Result | undefined
  try {
    const channel = open()
    worker = channel
    result = await new Promise<Result>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Import worker timed out')), 30_000)
      channel.onerror = channel.onmessageerror = () => reject(new Error('Import worker unavailable'))
      channel.onmessage = event => resolve(event.data)
      channel.postMessage(sources)
    })
  } catch {
    // Transport failure only. A rejected payload must not be retried.
    result = undefined
  } finally {
    clearTimeout(timer)
    worker?.terminate()
  }
  if (!result) return createWorkspaceBackupSnapshot(sources)
  if ('error' in result) throw new Error(result.error)
  return result.snapshot
}
