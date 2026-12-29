import type { WorkspaceRuntimeState } from '../lib/workspaceFsRuntime'

type Sources = Pick<WorkspaceRuntimeState, 'folders' | 'notes' | 'codes' | 'tasks' | 'reminders' | 'canvases'>
type Writer = NonNullable<Window['api']>['fs']['writeWorkspaceFile']
const section = /^(notes|tasks|reminders|code|canvas)$/i
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

function segment(input: string) {
  const cleaned = Array.from(input.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim()).slice(0, 72).join('').replace(/[. ]+$/, '')
  if (!cleaned) return 'Ohne Titel'
  return reserved.test(cleaned) ? '_' + cleaned : cleaned
}

// Exports are immutable, human-readable copies. Never infer ownership of
// existing user files from their title, timestamp, or matching contents.
export async function exportProjectFiles(root: string, data: Sources, write: Writer) {
  const exportedAt = new Date().toISOString()
  const directory = 'Nexus Exports/' + exportedAt.replace(/[:.]/g, '-') + '-' + crypto.randomUUID().slice(0, 8)
  const folders = new Map(data.folders.map(folder => [folder.id, folder]))
  const roots = data.folders.filter(folder => !folder.parentId).sort((a, b) => b.name.length - a.name.length)
  const paths = new Map<string, string>()
  const used = new Set<string>()
  function project(id?: string | null) {
    if (!id) return ''
    const cached = paths.get(id)
    if (cached !== undefined) return cached
    const parts: string[] = []
    const seen = new Set<string>()
    let current = folders.get(id)
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      parts.unshift(segment(current.name))
      current = current.parentId ? folders.get(current.parentId) : undefined
    }
    if (section.test(parts[parts.length - 1] || '')) parts.pop()
    const path = parts.length ? parts.join('/') + '/' : ''
    paths.set(id, path)
    return path
  }
  const files: { path: string; id: string; body: () => string }[] = []
  function add(folder: string, type: string, id: string, title: string, suffix: string, body: () => string) {
    const stem = folder + type + '/' + segment(title)
    let path = stem + suffix
    for (let i = 2; used.has(path.toLowerCase()); i++) path = stem + '-' + i + suffix
    used.add(path.toLowerCase())
    files.push({ path, id, body })
  }
  for (const note of data.notes) add(project(note.folderId), 'Notes', note.id, note.title, '.md', () => note.content)
  for (const file of data.codes) add(project(file.folderId), 'Code', file.id, file.name, '', () => file.content)
  for (const task of data.tasks) add(project(task.folderId), 'Tasks', task.id, task.title, '.json', () => JSON.stringify(task, null, 2))
  for (const reminder of data.reminders) add(project(reminder.folderId), 'Reminders', reminder.id, reminder.title, '.json', () => JSON.stringify(reminder, null, 2))
  for (const canvas of data.canvases) {
    const parent = roots.find(folder => canvas.name === folder.name || canvas.name.startsWith(folder.name + ' '))
    add(project(parent?.id), 'Canvas', canvas.id, canvas.name, '.nexus-canvas.json', () => JSON.stringify(canvas, null, 2))
  }
  const base = root.replace(/[\\/]+$/, '') + '/' + directory + '/'
  async function save(path: string, content: string) {
    const result = await write(base + path, content, null)
    if (!result.ok) throw new Error(result.error || 'Schreiben fehlgeschlagen.')
  }
  try {
    for (let index = 0; index < files.length; index += 4) {
      const batch = await Promise.allSettled(files.slice(index, index + 4).map(file => save(file.path, file.body())))
      for (const result of batch) if (result.status === 'rejected') throw result.reason
    }
    await save('manifest.json', JSON.stringify({
      exportedAt, files: files.map(({ path, id }) => ({ path, id })),
    }, null, 2))
  } catch (error) {
    throw new Error(`Export unvollständig in ${directory}. ${error instanceof Error ? error.message : 'Schreiben fehlgeschlagen.'}`)
  }
  return { directory, count: files.length }
}
