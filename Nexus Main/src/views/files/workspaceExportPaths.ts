// Plan one snapshot at a time. Imported IDs are manifest data only.
type Entry = { id: string }
type Titled = Entry & { title?: string }
type Named = Entry & { name?: string }

function slug(title?: string) {
  return (title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '').slice(0, 48).replace(/-$/, '') || 'item'
}

function extension(lang?: string) {
  const name = (lang || '').toLowerCase()
  if (name === 'typescript') return 'ts'
  if (name === 'javascript') return 'js'
  if (name === 'markdown') return 'md'
  if (name === 'shell') return 'sh'
  const clean = name.replace(/[^a-z0-9]/g, '')
  return clean && clean.length <= 16 ? clean : 'txt'
}

function collection<T extends Entry>(
  directory: string,
  records: readonly T[],
  title: (record: T) => string | undefined,
  suffix: (record: T) => string,
) {
  const seen = new Set<string>()
  return records.map((record, index) => {
    if (typeof record.id !== 'string' || !record.id.trim() || seen.has(record.id)) {
      throw new Error('Fehlende oder doppelte Datensatz-ID im Workspace-Export.')
    }
    seen.add(record.id)
    const path = `${directory}/${index + 1}-${slug(title(record))}.${suffix(record)}`
    return { record, path }
  })
}

export function planWorkspaceExportPaths<
  N extends Titled, C extends Named & { lang?: string }, T extends Titled, R extends Titled, B extends Named,
>(data: {
  notes: readonly N[]
  codes: readonly C[]
  tasks: readonly T[]
  reminders: readonly R[]
  canvases: readonly B[]
}) {
  return {
    notes: collection('notes', data.notes, item => item.title, () => 'md'),
    codes: collection('code', data.codes, item => item.name, item => extension(item.lang)),
    tasks: collection('tasks', data.tasks, item => item.title, () => 'json'),
    reminders: collection('reminders', data.reminders, item => item.title, () => 'json'),
    canvases: collection('canvas', data.canvases, item => item.name, () => 'json'),
  }
}
