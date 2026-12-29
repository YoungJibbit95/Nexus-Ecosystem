import { useEffect, useSyncExternalStore } from 'react'
import { eligibleEntry } from './hubGate'

// This controls local navigation only. It never grants access to workspace data.
const owners = new Set<object>()
const listeners = new Set<() => void>()
function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => { listeners.delete(callback) }
}

export function setHubAccess(owner: object, visible: boolean) {
  const count=owners.size
  if (visible) owners.add(owner)
  else owners.delete(owner)
  if (count!==owners.size) listeners.forEach(callback => callback())
}

export function useAccountEntry(role?:string, tier?:string, expiresAt?:number) {
  useEffect(()=>{
    if (!expiresAt || !eligibleEntry(role,tier)) return
    const owner={}
    let timer:number
    const update=()=>{
      clearTimeout(timer)
      const remaining=expiresAt-Date.now()
      setHubAccess(owner, remaining>0)
      if (remaining>0) timer=window.setTimeout(update,Math.min(remaining,2147483647))
    }
    update()
    document.addEventListener('visibilitychange',update)
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',update);setHubAccess(owner,false)}
  },[role,tier,expiresAt])
}
export function useCloudHubAvailable() {
  return useSyncExternalStore(subscribe, () => !!owners.size, () => false)
}
