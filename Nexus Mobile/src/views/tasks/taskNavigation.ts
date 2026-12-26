import { useEffect, useSyncExternalStore } from 'react'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'

// The destination may still be loading when the global sheet closes.
let pending: { generation: number } | null = null
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function snapshot() { return pending }

export function openTaskEditor(navigate: (view: 'tasks') => void) {
  if (workspaceOperation.isActive()) return
  pending = { generation: draftRegistry.getGeneration() }
  listeners.forEach(listener => listener())
  navigate('tasks')
}

export function useTaskEditorRequest(active: boolean, open: () => void) {
  const request = useSyncExternalStore(subscribe, snapshot)
  useEffect(() => {
    if (!active || !request || request !== pending || workspaceOperation.isActive()) return
    pending = null
    listeners.forEach(listener => listener())
    if (request.generation === draftRegistry.getGeneration()) open()
  }, [active, request, open])
}
