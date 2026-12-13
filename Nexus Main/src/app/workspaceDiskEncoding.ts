import { validateRuntimeExchange, type RuntimeExchange } from '../../../packages/nexus-core/src/workspace/runtimeExchange'

export type DiskState = Extract<RuntimeExchange, { version: 2 }>['state']

export function encodeDiskRuntime(state: DiskState, previous?: string) {
  const header = { version: 2, app: 'Nexus Main', exportedAt: new Date().toISOString() }
  validateRuntimeExchange({ ...header, state })
  const encoded = JSON.stringify(state)
  if (encoded === previous) return null
  // The timestamp is metadata and must not dirty an otherwise identical file.
  return { state: encoded, content: JSON.stringify(header).slice(0, -1) + ',"state":' + encoded + '}' }
}

const collections = ['notes', 'codes', 'tasks', 'canvases'] as const
type Collection = typeof collections[number]
type Replacement = [index: number, item: { id: string }]
export type DiskRequest = {
  fields: Partial<DiskState>
  edits: Partial<Record<Collection, Replacement[]>>
  commitPrevious: boolean
}
export type DiskResponse = { content: string | null } | { error: string }

/** Zustand replaces edited records. Send only those records across the worker
 * boundary. A collection size change sends that array in its original order. */
export function diskRequest(state: DiskState, previous?: DiskState, commitPrevious = false): DiskRequest {
  const fields: Partial<DiskState> = { ...state }
  const edits: DiskRequest['edits'] = {}
  if (previous) {
    for (const key of Object.keys(state) as (keyof DiskState)[]) {
      if (key !== 'planning' && key !== 'reminderOccurrences' && state[key] === previous[key]) delete fields[key]
    }
    for (const key of collections) {
      const current = fields[key]
      if (!current || current.length !== previous[key].length) continue
      const changed: Replacement[] = []
      current.forEach((item, index) => {
        if (item !== previous[key][index]) changed.push([index, item])
      })
      edits[key] = changed
      delete fields[key]
    }
  }
  return { fields, edits, commitPrevious }
}

/** The most recently validated snapshot is the basis for deltas. Only a
 * successful filesystem revision may advance the duplicate-write check. */
export function createDiskProcessor() {
  let state: DiskState | undefined
  let saved: string | undefined
  let pending: string | undefined
  return ({ fields, edits, commitPrevious }: DiskRequest): DiskResponse => {
    if (commitPrevious && pending !== undefined) saved = pending
    pending = undefined
    try {
      const next = { ...state, ...fields } as DiskState
      for (const key of collections) {
        const changes = edits[key]
        if (!changes?.length) continue
        const records = next[key].slice()
        for (const [index, item] of changes) records[index] = item
        next[key] = records
      }
      const result = encodeDiskRuntime(next, saved)
      state = next
      pending = result?.state
      return { content: result?.content ?? null }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Ungültiger Workspace.' }
    }
  }
}
