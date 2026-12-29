import { useSyncExternalStore } from 'react'

let source: object | undefined
const listeners = new Set<() => void>()
function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => { listeners.delete(callback) }
}

export function setHubAccess(owner: object, visible: boolean) {
  if (!visible && source !== owner) return
  source = visible ? owner : undefined
  listeners.forEach(callback => callback())
}

export function useCloudHubAvailable() {
  return useSyncExternalStore(subscribe, () => !!source, () => false)
}
