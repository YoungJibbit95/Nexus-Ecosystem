import { cleanSegment, decodeDocument, encodeDocument, folderPaths, formats, keyFor, sections, titleFor, type Section, type Item } from '@nexus/core/workspace/documents'
import { joinFsPath, workspaceFileRevision } from '../lib/workspaceFsRuntime'
import { editWorkspace, itemRevision, workspaceRecords, type Edit } from './workspaceEdits'

type FileApi = NonNullable<Window['api']>['fs']
type Row = { section: Section; id: string; path: string; revision: string }
const sha = /^[a-f0-9]{64}$/

// The runtime remains the recovery source. The index tracks only files created
// by this projection. An unindexed file is never adopted or overwritten.
export function documentFiles(directory: string, fs: FileApi) {
  const root = joinFsPath(directory, 'Nexus Files')
  const index = joinFsPath(root, '.nexus-index.json')
  const file = (relative: string) => joinFsPath(root, relative)
  const rows = new Map<string, Row>()
  const claimed = new Map<string, string>()
  const cached = new Map<string, { item: Item; content: string }>()
  const made = new Set<string>()
  let base: string | null | undefined
  let dirty = false
  async function load() {
    if (base !== undefined) return
    const result = await fs.read(index)
    if (!result.ok && result.code === 'ENOENT') { base = null; dirty = true; return }
    if (!result.ok || !result.revision || !result.data) throw Error('Dateiindex nicht lesbar.')
    const parsed = JSON.parse(result.data)
    if (parsed.version !== 1 || !Array.isArray(parsed.files)) throw Error('Unbekannter Dateiindex.')
    rows.clear()
    claimed.clear()
    for (const row of parsed.files as Row[]) {
      const key = keyFor(row.section, row.id)
      if (!sections.includes(row.section) || typeof row.id !== 'string' || typeof row.path !== 'string' ||
          row.path.split('/').some(s => !s || /^[.]|[ .]$|[\\<>:|"?*\x00-\x1f]/.test(s)) ||
          !row.path.endsWith(formats[row.section].suffix) || !sha.test(row.revision) ||
          rows.has(key) || claimed.has(row.path.toLowerCase())) throw Error('Dateiindex enthält ungültige Einträge.')
      rows.set(key, row)
      claimed.set(row.path.toLowerCase(), key)
    }
    base = result.revision
  }

  async function checkpoint() {
    if (!dirty) return
    const result = await fs.writeWorkspaceFile(index, JSON.stringify({ version: 1, files: [...rows.values()] }, null, 2), base ?? null)
    if (!result.ok || !result.revision) throw Error('Dateiindex konnte nicht gespeichert werden. ' + result.error)
    base = result.revision
    dirty = false
  }
  async function publish(records: ReturnType<typeof workspaceRecords>) {
    await load()
    const paths = folderPaths(records.folders)
    for (const path of paths.values()) {
      if (!made.has(path)) {
        const result = await fs.organizeDocuments!(file(path))
        if (!result.ok) throw Error(result.error)
        made.add(path)
      }
    }
    try {
      for (const section of sections) for (const item of records[section]) {
        const key = keyFor(section, item.id)
        const row = rows.get(key)
        const prefix = item.folderId && paths.has(item.folderId) ? paths.get(item.folderId) + '/' : ''
        const stem = prefix + cleanSegment(titleFor(item))
        const ext = formats[section].suffix
        let path = stem + ext
        for (let n = 2; claimed.has(path.toLowerCase()) && claimed.get(path.toLowerCase()) !== key; n++) path = stem + ' (' + n + ')' + ext
        if (row && row.path.toLowerCase() !== path.toLowerCase()) {
          const moved = await fs.organizeDocuments!(file(path), file(row.path), row.revision)
          if (!moved.ok) throw Error(row.path + ' · ' + moved.error)
          claimed.delete(row.path.toLowerCase())
          row.path = path
          claimed.set(path.toLowerCase(), key)
          dirty = true
        }
        const previous = cached.get(key)
        if (previous?.item === item) continue
        const content = encodeDocument(section, item)
        if (!row || (previous ? previous.content !== content : row.revision !== await workspaceFileRevision(content))) {
          const write = await fs.writeWorkspaceFile(file(row?.path ?? path), content, row?.revision ?? null)
          if (!write.ok || !write.revision) throw Error(path + ' · ' + (write.error || 'Datei zuerst abgleichen.'))
          rows.set(key, { section, id: item.id, path: row?.path ?? path, revision: write.revision })
          claimed.set(path.toLowerCase(), key)
          dirty = true
        }
        cached.set(key, { item, content })
      }
    } finally { await checkpoint() }
  }

  async function pull() {
    await load()
    const records = workspaceRecords()
    const changes: Edit[] = []
    const incoming = new Map<Row, string>()
    const active = sections.flatMap(section => records[section].map(item => ({ item, row: rows.get(keyFor(section, item.id)) })))
    for (let start = 0; start < active.length; start += 8) {
      await Promise.all(active.slice(start, start + 8).map(async ({ row, item }) => {
        if (!row) return
        const { section, id, path } = row
        const read = await fs.read(file(path))
        if (!read.ok || !read.revision || typeof read.data !== 'string') throw Error(path + ' · Datei nicht lesbar. ' + read.error)
        if (read.revision === row.revision) return
        const local = await workspaceFileRevision(encodeDocument(section, item))
        if (local !== read.revision) {
          if (local !== row.revision) throw Error('Konflikt in ' + path + ' · Beide Fassungen wurden geändert. Bitte zusammenführen.')
          const fields = decodeDocument(section, id, read.data, item)
          if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw Error(path + ' · Ungültige Daten.')
          changes.push({ section, id, fields, revision: await itemRevision(item) })
        }
        incoming.set(row, read.revision)
      }))
    }
    if (changes.length) await editWorkspace(changes)
    for (const [row, revision] of incoming) {
      row.revision = revision
      cached.delete(keyFor(row.section, row.id))
      dirty = true
    }
    return changes.length
  }
  async function checkEdits(edits: Edit[]) {
    if (!Array.isArray(edits) || edits.length > 200) throw Error('Höchstens 200 Änderungen pro Auftrag.')
    await load()
    // Refuse a stale agent write before changing local state. The final native
    // compare-and-swap also checks for changes made during the transaction.
    for (let i = 0; i < edits.length; i += 8) {
      await Promise.all(edits.slice(i, i + 8).map(async edit => {
        const row = rows.get(keyFor(edit.section, edit.id))
        if (!row) return
        const read = await fs.read(file(row.path))
        if (!read.ok || read.revision !== row.revision) throw Error(row.path + ' · Extern geändert. Zuerst abgleichen.')
      }))
    }
  }
  return { publish, pull, checkEdits }
}
