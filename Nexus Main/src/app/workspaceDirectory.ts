import type { CodeFile, Folder, Note, Reminder, Task } from '../store/appStore'
import type { Canvas } from '../store/canvasStore'
import type { Workspace } from '../store/workspaceStore'
import type { WorkspaceRuntimeState } from '../lib/workspaceFsRuntime'
import { joinFsPath, WORKSPACE_EXPORT_DIRNAME } from '../lib/workspacePaths'

type DirectoryApi = NonNullable<Window['api']>['fs']

const getCodeLangFromPath = (filePath: string) => {
  const ext = (filePath.split('.').pop() || '').toLowerCase()
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    py: 'python',
    md: 'markdown',
    json: 'json',
    html: 'html',
    css: 'css',
    sh: 'shell',
    yml: 'yaml',
    yaml: 'yaml',
  }
  return map[ext] || ext || 'plaintext'
}
const toSafeId = () =>
  (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const toRelPath = (baseDir: string, fullPath: string) => {
  const base = baseDir.replace(/\\/g, '/').replace(/\/+$/, '') + '/'
  const file = fullPath.replace(/\\/g, '/')
  if (!file.startsWith(base)) return ''
  return file.slice(base.length)
}
const parseMarkdownTitle = (content: string, fallback = 'Untitled') => {
  const hit = content.match(/^#\s+(.+?)\s*$/m)
  return hit?.[1]?.trim() || fallback
}
const ensureStringArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
const normalizeWorkspaceDefinition = (workspace: any): Workspace | null => {
  if (!workspace || typeof workspace !== 'object' || typeof workspace.id !== 'string') return null
  const fallbackTimestamp = new Date().toISOString()
  const createdAt = typeof workspace.created === 'string' && workspace.created ? workspace.created : fallbackTimestamp
  const lastAccessedAt =
    typeof workspace.lastAccessed === 'string' && workspace.lastAccessed ? workspace.lastAccessed : fallbackTimestamp
  return {
    ...workspace,
    id: workspace.id,
    name: typeof workspace.name === 'string' && workspace.name ? workspace.name : 'Workspace',
    icon: typeof workspace.icon === 'string' && workspace.icon ? workspace.icon : '🗂️',
    color: typeof workspace.color === 'string' && workspace.color ? workspace.color : '#007AFF',
    description: typeof workspace.description === 'string' ? workspace.description : undefined,
    created: createdAt,
    lastAccessed: lastAccessedAt,
    noteIds: ensureStringArray(workspace.noteIds),
    codeIds: ensureStringArray(workspace.codeIds),
    taskIds: ensureStringArray(workspace.taskIds),
    reminderIds: ensureStringArray(workspace.reminderIds),
    canvasIds: ensureStringArray(workspace.canvasIds),
  }
}

type Entry = NonNullable<Awaited<ReturnType<DirectoryApi['readDir']>>['entries']>[number]

// Walk one page at a time. Avoid descending into dependency trees, VCS
// metadata or the app's own exported copies when discovering loose projects.
async function* projectFiles(root: string, fs: DirectoryApi) {
  const nested = joinFsPath(root, WORKSPACE_EXPORT_DIRNAME)
  let page = await fs.readDir(nested, false)
  if (!page.ok && page.code && page.code !== 'ENOENT') throw new Error(page.error || 'Workspace-Ordner konnte nicht gelesen werden.')
  const base = page.ok ? nested : root
  if (!page.ok) page = await fs.readDir(base, false)
  const directories = [base]
  while (directories.length) {
    const directory = directories.pop()!
    if (directory !== base) page = await fs.readDir(directory, false)
    while (true) {
      if (!page.ok || !page.entries) throw new Error(page.error || 'Workspace-Ordner konnte nicht gelesen werden.')
      const batch: Array<Entry & { rel: string; lower: string }> = []
      for (const entry of page.entries) {
        const rel = toRelPath(base, entry.path)
        if (!rel) continue
        if (entry.isDirectory) {
          if (rel !== 'Nexus Exports' && !/(^|\/)(?:\.git|\.svn|node_modules|\.pnpm-store|\.agents)$/i.test(rel)) directories.push(entry.path)
          continue
        }
        const lower = '/' + rel.toLowerCase()
        if (lower.endsWith('/manifest.json') || lower.endsWith('/workspace-export.txt')) continue
        if (lower.endsWith('/workspaces/workspaces.json') ||
          (lower.includes('/notes/') && lower.endsWith('.md')) || lower.includes('/code/') ||
          (/\/(tasks|reminders|canvas)\//.test(lower) && lower.endsWith('.json'))) {
          batch.push({ ...entry, rel, lower })
        }
      }
      for (let i = 0; i < batch.length; i += 4) {
        const results = await Promise.all(batch.slice(i, i + 4).map(async file => {
          const result = await fs.read(file.path)
          if (!result.ok || typeof result.data !== 'string') throw new Error(`Workspace file could not be read: ${file.rel}`)
          return { ...file, content: result.data }
        }))
        yield* results
      }
      if (page.nextOffset === undefined) break
      page = await fs.readDir(directory, false, page.nextOffset)
    }
  }
}
/** Read the older section-based layout without mutating application state. */
export async function readLooseWorkspace(root: string, fsApi: DirectoryApi) {
  const folders = new Map<string, Folder>()
  function folderFor(file: string) {
    let parentId: string | null = null
    let path = ''
    for (const name of file.split('/').slice(0, -1)) {
      path += '/' + name
      let folder = folders.get(path)
      if (!folder) {
        folder = { id: toSafeId(), name, parentId, created: new Date().toISOString() }
        folders.set(path, folder)
      }
      parentId = folder.id
    }
    return parentId
  }

  const importedNotes: Note[] = []
  const importedCodes: CodeFile[] = []
  const importedTasks: Task[] = []
  const importedReminders: Reminder[] = []
  const importedCanvases: Canvas[] = []
  let importedWorkspaceDefs: Workspace[] | null = null

  for await (const file of projectFiles(root, fsApi)) {
    const { rel, lower, content } = file

    if (lower.endsWith('/workspaces/workspaces.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!Array.isArray(parsed)) throw new Error('Workspace definitions must be an array')
        {
          importedWorkspaceDefs = parsed
            .map((item) => normalizeWorkspaceDefinition(item))
            .filter((item): item is Workspace => Boolean(item))
          if (importedWorkspaceDefs.length !== parsed.length) throw new Error('Invalid workspace definition')
        }
      } catch { throw new Error(`Invalid workspace definitions: ${rel}`) }
      continue
    }

    if (lower.includes('/notes/') && lower.endsWith('.md')) {
      const titleFromPath = rel.split('/').pop()?.replace(/\.md$/i, '') || 'Imported Note'
      const noteTitle = parseMarkdownTitle(content, titleFromPath)
      importedNotes.push({
        id: toSafeId(),
        folderId: folderFor(rel),
        title: noteTitle,
        content,
        tags: [],
        created: new Date(file.mtimeMs || Date.now()).toISOString(),
        updated: new Date(file.mtimeMs || Date.now()).toISOString(),
        dirty: false,
      })
      continue
    }

    if (lower.includes('/code/')) {
      const fileName = rel.split('/').pop() || `imported-${toSafeId()}.txt`
      importedCodes.push({
        id: toSafeId(),
        folderId: folderFor(rel),
        name: fileName,
        lang: getCodeLangFromPath(fileName),
        content,
        dirty: false,
        created: new Date(file.mtimeMs || Date.now()).toISOString(),
        updated: new Date(file.mtimeMs || Date.now()).toISOString(),
        lastSaved: new Date(file.mtimeMs || Date.now()).toISOString(),
      })
      continue
    }

    if (lower.includes('/tasks/') && lower.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid task object')
        {
          importedTasks.push({
            ...parsed,
            id: toSafeId(),
            title: String(parsed.title || 'Imported Task'),
            desc: String(parsed.desc || parsed.description || ''),
            status: parsed.status === 'done' || parsed.status === 'doing' ? parsed.status : 'todo',
            priority: parsed.priority === 'high' || parsed.priority === 'low' ? parsed.priority : 'mid',
            deadline: parsed.deadline ? String(parsed.deadline) : undefined,
            tags: Array.isArray(parsed.tags) ? parsed.tags.map((tag: any) => String(tag)) : [],
            color: parsed.color ? String(parsed.color) : undefined,
            blocked: Boolean(parsed.blocked),
            blockedReason: parsed.blockedReason ? String(parsed.blockedReason) : undefined,
            dependsOnTaskIds: Array.isArray(parsed.dependsOnTaskIds)
              ? parsed.dependsOnTaskIds.map((entry: any) => String(entry)).filter(Boolean)
              : [],
            linkedCanvasNodeId: parsed.linkedCanvasNodeId ? String(parsed.linkedCanvasNodeId) : undefined,
            subtasks: Array.isArray(parsed.subtasks)
              ? parsed.subtasks.map((sub: any) => ({
                ...sub,
                id: String(sub?.id || toSafeId()),
                title: String(sub?.title || 'Subtask'),
                done: Boolean(sub?.done),
              }))
              : [],
            created: parsed.created ? String(parsed.created) : new Date(file.mtimeMs || Date.now()).toISOString(),
            updated: parsed.updated ? String(parsed.updated) : new Date(file.mtimeMs || Date.now()).toISOString(),
            linkedNoteId: parsed.linkedNoteId ? String(parsed.linkedNoteId) : undefined,
            folderId: folderFor(rel),
            notes: parsed.notes ? String(parsed.notes) : undefined,
          })
        }
      } catch { throw new Error(`Invalid task file: ${rel}`) }
      continue
    }

    if (lower.includes('/reminders/') && lower.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid reminder object')
        {
          importedReminders.push({
            ...parsed,
            id: toSafeId(),
            title: String(parsed.title || 'Imported Reminder'),
            msg: String(parsed.msg || parsed.message || ''),
            datetime: String(parsed.datetime || new Date(file.mtimeMs || Date.now()).toISOString()),
            repeat: parsed.repeat === 'daily' || parsed.repeat === 'weekly' || parsed.repeat === 'monthly' ? parsed.repeat : 'none',
            done: Boolean(parsed.done),
            snoozeUntil: parsed.snoozeUntil ? String(parsed.snoozeUntil) : undefined,
            linkedNoteId: parsed.linkedNoteId ? String(parsed.linkedNoteId) : undefined,
            linkedTaskId: parsed.linkedTaskId ? String(parsed.linkedTaskId) : undefined,
            folderId: folderFor(rel),
            notes: parsed.notes ? String(parsed.notes) : undefined,
          })
        }
      } catch { throw new Error(`Invalid reminder file: ${rel}`) }
    }

    if (lower.includes('/canvas/') && lower.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content)
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string'
          || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.connections)) throw new Error('Invalid Canvas object')
        {
          const name = typeof parsed.name === 'string' && parsed.name ? parsed.name : 'Imported Canvas'
          const nodes = Array.isArray(parsed.nodes) ? parsed.nodes : []
          const connections = Array.isArray(parsed.connections) ? parsed.connections : []
          importedCanvases.push({
            ...parsed,
            id: String(parsed.id),
            name,
            nodes,
            connections,
            created: typeof parsed.created === 'string' ? parsed.created : new Date(file.mtimeMs || Date.now()).toISOString(),
            updated: typeof parsed.updated === 'string' ? parsed.updated : new Date(file.mtimeMs || Date.now()).toISOString(),
          })
        }
      } catch { throw new Error(`Invalid Canvas file: ${rel}`) }
    }
  }

  const counts = {
    notes: importedNotes.length, codes: importedCodes.length, tasks: importedTasks.length,
    reminders: importedReminders.length, canvases: importedCanvases.length,
  }
  if (!Object.values(counts).some(Boolean) && !importedWorkspaceDefs?.length) return null

  return { counts, applyTo(current: WorkspaceRuntimeState): WorkspaceRuntimeState {
    const nextNotes = importedNotes.length > 0 ? importedNotes : current.notes
    const nextCodes = importedCodes.length > 0 ? importedCodes : current.codes
    return {
      ...current,
      folders: [...current.folders, ...folders.values()],
      notes: nextNotes, openNoteIds: importedNotes.length ? [nextNotes[0].id] : current.openNoteIds, activeNoteId: importedNotes.length ? nextNotes[0].id : current.activeNoteId,
      codes: nextCodes, openCodeIds: importedCodes.length ? [nextCodes[0].id] : current.openCodeIds, activeCodeId: importedCodes.length ? nextCodes[0].id : current.activeCodeId,
      tasks: importedTasks.length > 0 ? importedTasks : current.tasks,
      reminders: importedReminders.length > 0 ? importedReminders : current.reminders,
      canvases: importedCanvases.length > 0 ? importedCanvases : current.canvases,
      activeCanvasId: importedCanvases.length > 0 ? importedCanvases[0].id : current.activeCanvasId,
      workspaces: importedWorkspaceDefs?.length ? importedWorkspaceDefs : current.workspaces,
      activeWorkspaceId: importedWorkspaceDefs?.length ? importedWorkspaceDefs[0].id : current.activeWorkspaceId,
    }
  } }
}
