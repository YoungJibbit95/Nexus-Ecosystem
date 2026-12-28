import type { CodeFile, Note, Reminder, Task } from '../../store/appStore'

// A linked widget only needs its own entity. Keep the complete list available
// for the picker if its link is missing or removed. Store arrays are immutable.
function indexFor<T extends { id: string }>() {
  const indexes = new WeakMap<T[], Map<string, T>>()
  const singletons = new WeakMap<T, T[]>()
  return (items: T[], id?: string | null) => {
    if (!id) return items
    let index = indexes.get(items)
    if (!index) {
      index = new Map()
      for (const item of items) if (!index.has(item.id)) index.set(item.id, item)
      indexes.set(items, index)
    }
    const linked = index.get(id)
    if (!linked) return items
    let view = singletons.get(linked)
    if (!view) {
      view = [linked]
      singletons.set(linked, view)
    }
    return view
  }
}

export const nodeNotes = indexFor<Note>()
export const nodeTasks = indexFor<Task>()
export const nodeCodes = indexFor<CodeFile>()
export const nodeReminders = indexFor<Reminder>()
