import { useState } from 'react'
import { planWorkspaceExportPaths } from './workspaceExportPaths'
import { captureWorkspaceExchange, importWorkspaceExchange, importWorkspaceState } from '../../app/workspaceImport'
import { hydrateWorkspaceSources } from '../../app/workspaceRestore'
import { readLooseWorkspace } from '../../app/workspaceDirectory'
import type { CodeFile, Note, Reminder, Task } from '../../store/appStore'
import { useApp } from '../../store/appStore'
import type { Canvas } from '../../store/canvasStore'
import { useWorkspaceFs, WORKSPACE_EXPORT_DIRNAME } from '../../store/workspaceFsStore'
import type { Workspace } from '../../store/workspaceStore'
import {
  readWorkspaceRuntimeSnapshot,
  writeWorkspaceRuntimeSnapshot,
} from '../../lib/workspaceFsRuntime'

const stripTrailingSeparators = (value: string) => value.replace(/[\\/]+$/, '')
const joinFsPath = (root: string, ...segments: string[]) =>
  `${stripTrailingSeparators(root)}/${segments.join('/')}`
type WorkspaceSyncArgs = {
  notes: Note[]
  codes: CodeFile[]
  tasks: Task[]
  reminders: Reminder[]
  canvases: Canvas[]
  workspaces: Workspace[]
  activeWorkspaceId: string | null
}

export function useWorkspaceSync(_sources: WorkspaceSyncArgs) {
  const workspaceRoot = useWorkspaceFs((s) => s.rootPath)
  const setWorkspaceRoot = useWorkspaceFs((s) => s.setRootPath)
  const autoSync = useWorkspaceFs((s) => s.autoSync)
  const setAutoSync = useWorkspaceFs((s) => s.setAutoSync)
  const markWorkspaceSync = useWorkspaceFs((s) => s.markSync)

  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')
  const [loadingWorkspace, setLoadingWorkspace] = useState(false)

  const toast = (message: string) => {
    setSyncMsg(message)
    window.setTimeout(() => setSyncMsg(''), 3200)
  }

  const selectWorkspaceRoot = async (): Promise<string | null> => {
    const picker = window.api?.fs?.pickDirectory
    if (!picker) {
      toast('Ordnerauswahl ist nur in der Desktop-App verfügbar.')
      return null
    }

    const result = await picker()
    if (!result.ok || !result.path) {
      if (!result.canceled) toast(result.error || 'Ordner konnte nicht ausgewählt werden.')
      return null
    }

    setWorkspaceRoot(result.path)
    toast(`Workspace-Ordner gesetzt: ${result.path}`)
    return result.path
  }

  const importWorkspaceFromDisk = async () => {
    if (loadingWorkspace || syncing) return
    const fsApi = window.api?.fs
    if (!fsApi?.read || !fsApi?.readDir) {
      toast('Workspace-Import ist nur in der Desktop-App verfügbar.')
      return
    }

    let root = workspaceRoot
    if (!root) {
      const selected = await selectWorkspaceRoot()
      if (!selected) return
      root = selected
    }

    setLoadingWorkspace(true)
    try {
      const runtimeSnapshot = await readWorkspaceRuntimeSnapshot(root, fsApi)
      if (runtimeSnapshot) {
        await importWorkspaceExchange(runtimeSnapshot)
        markWorkspaceSync('runtime-import')
        toast('Workspace Runtime gespeichert und geladen.')
        return
      }

      const imported = await readLooseWorkspace(root, fsApi)
      if (!imported) {
        toast('Keine importierbaren Workspace-Dateien gefunden.')
        return
      }
      await importWorkspaceState(imported.applyTo)
      const { notes, codes, tasks, reminders, canvases } = imported.counts
      useApp.getState().logActivity('system', 'workspace-imported', `${notes} Notes · ${codes} Code`, { targetView: 'files' })
      markWorkspaceSync('import')
      toast(`Workspace geladen: ${notes} Notes · ${codes} Code · ${tasks} Tasks · ${reminders} Reminders · ${canvases} Canvas`)
    } catch (error: any) {
      toast(`Workspace-Import fehlgeschlagen: ${error?.message || 'Unbekannter Fehler'}`)
    } finally {
      setLoadingWorkspace(false)
    }
  }

  const exportWorkspaceToDisk = async () => {
    if (syncing || loadingWorkspace) return
    const fsApi = window.api?.fs
    if (!fsApi?.write) {
      toast('Datei-Export ist in dieser Laufzeit nicht verfügbar.')
      return
    }

    let root = workspaceRoot
    if (!root) {
      const selected = await selectWorkspaceRoot()
      if (!selected) return
      root = selected
    }

    setSyncing(true)
    try {
    await hydrateWorkspaceSources()
    const runtimeSnapshot = await captureWorkspaceExchange()
    const { notes, codes, tasks, reminders, canvases, workspaces, activeWorkspaceId } = runtimeSnapshot.state
    const exportedAt = new Date().toISOString()
    const exportRoot = joinFsPath(root, WORKSPACE_EXPORT_DIRNAME)
    const manifest: {
      exportedAt: string
      app: string
      counts: Record<string, number>
      files: Array<{ type: 'note' | 'code' | 'task' | 'reminder' | 'meta' | 'summary' | 'canvas'; sourceId?: string; path: string }>
    } = {
      exportedAt,
      app: 'Nexus Main',
      counts: {
        notes: notes.length,
        code: codes.length,
        tasks: tasks.length,
        reminders: reminders.length,
        canvases: canvases.length,
        workspaces: workspaces.length,
      },
      files: [],
    }

    const writeWithManifest = async (
      relativePath: string,
      content: string,
      meta: { type: 'note' | 'code' | 'task' | 'reminder' | 'meta' | 'summary' | 'canvas'; sourceId?: string },
    ) => {
      const absolutePath = joinFsPath(exportRoot, relativePath)
      const result = await fsApi.write(absolutePath, content)
      if (!result.ok) {
        throw new Error(result.error || `Write failed: ${relativePath}`)
      }
      manifest.files.push({ ...meta, path: relativePath })
    }

      // Validate every collection before the first write, including the snapshot.
      const paths = planWorkspaceExportPaths({ notes, codes, tasks, reminders, canvases })
      const runtimeWrite = await writeWorkspaceRuntimeSnapshot(root, runtimeSnapshot, fsApi)
      if (!runtimeWrite.ok) {
        throw new Error(runtimeWrite.error || 'Runtime Snapshot konnte nicht geschrieben werden.')
      }
      manifest.files.push({ type: 'meta', path: 'state/runtime.json' })

      for (const { record: note, path: noteFile } of paths.notes) {
        const noteBody = `# ${note.title || 'Untitled'}\n\n${note.content || ''}\n`
        await writeWithManifest(noteFile, noteBody, { type: 'note', sourceId: note.id })
      }

      for (const { record: code, path: codeFile } of paths.codes) {
        await writeWithManifest(codeFile, code.content || '', { type: 'code', sourceId: code.id })
      }

      for (const { record: task, path: taskFile } of paths.tasks) {
        await writeWithManifest(taskFile, JSON.stringify(task, null, 2), { type: 'task', sourceId: task.id })
      }

      for (const { record: reminder, path: reminderFile } of paths.reminders) {
        await writeWithManifest(reminderFile, JSON.stringify(reminder, null, 2), { type: 'reminder', sourceId: reminder.id })
      }

      for (const { record: canvas, path: canvasFile } of paths.canvases) {
        await writeWithManifest(canvasFile, JSON.stringify(canvas, null, 2), { type: 'canvas', sourceId: canvas.id })
      }

      await writeWithManifest('workspaces/workspaces.json', JSON.stringify(workspaces, null, 2), { type: 'meta' })

      const aiExport = [
        `# Nexus Workspace Export`,
        ``,
        `Generated: ${exportedAt}`,
        ``,
        `## Notes`,
        ...notes.map((note) => `- ${note.title || 'Untitled'} (${note.id})`),
        ``,
        `## Code`,
        ...codes.map((code) => `- ${code.name} [${code.lang}] (${code.id})`),
        ``,
        `## Tasks`,
        ...tasks.map((task) => `- ${task.title} [${task.status}/${task.priority}] (${task.id})`),
        ``,
        `## Reminders`,
        ...reminders.map((reminder) => `- ${reminder.title} (${reminder.datetime}) (${reminder.id})`),
        ``,
        `## Canvas`,
        ...canvases.map((canvas) => `- ${canvas.name} (${canvas.id})`),
      ].join('\n')
      await writeWithManifest('workspace-export.txt', aiExport, { type: 'summary' })

      await writeWithManifest('manifest.json', JSON.stringify(manifest, null, 2), { type: 'meta' })
      markWorkspaceSync('runtime-export')
      toast(`Export abgeschlossen: ${manifest.files.length} Dateien`)
      void window.api?.notify?.('Nexus Workspace', `Export abgeschlossen (${manifest.files.length} Dateien)`)
    } catch (error: any) {
      toast(`Export fehlgeschlagen: ${error?.message || 'Unbekannter Fehler'}`)
    } finally {
      setSyncing(false)
    }
  }

  return {
    workspaceRoot,
    setWorkspaceRoot,
    autoSync,
    setAutoSync,
    syncing,
    syncMsg,
    loadingWorkspace,
    selectWorkspaceRoot,
    importWorkspaceFromDisk,
    exportWorkspaceToDisk,
  }
}
