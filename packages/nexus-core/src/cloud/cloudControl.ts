import { useEffect, useSyncExternalStore } from 'react'
import type { Identity } from './betaAccount'
import { eligibleEntry } from './hubGate'
import { setHubAccess } from './hubAccess'

export const mobileProjectMode = 'nx-mobile-cloud-location-v1'
export const choiceKey = (local:string) => 'nx-cloud-decision-v1:'+local
type Control = {
  local?:string
  name:string
  connected:boolean
  linkedProject?:boolean
  username?:string
  open:(chat:boolean)=>void
  stop?:()=>void
  chooseWorkspace?:()=>void
}
const sources = new Map<object,Control>()
const listeners = new Set<()=>void>()
let current:Control|undefined
function publish() {
  current=Array.from(sources.values()).pop()
  listeners.forEach(fn=>fn())
}
export function registerCloudControl(value:Control) {
  const owner={}
  sources.set(owner,value)
  publish()
  return ()=>{sources.delete(owner);publish()}
}
function subscribe(fn:()=>void) {
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export function useCloudControl() {
  return useSyncExternalStore(subscribe,()=>current,()=>undefined)
}
export function openAgentChat() {
  window.dispatchEvent(new CustomEvent('nexus-cloud-hub',{detail:'chat'}))
}
export function openProjectCloud(chat=false) {
  current?.open(chat)
}
export function installProject(local:string,name:string, prompt:boolean, open:Control['open']) {
  registerCloudControl({local:prompt?local:undefined,name,connected:false,linkedProject:!prompt,open})
  window.addEventListener('nexus-cloud-hub',()=>{
    if (!current?.connected) open(true)
  })
}

export function observeNativeAccount(account:Identity|null|undefined) {
  const remove=()=>{clearTimeout(timer);setHubAccess(profile,false)}
  const profile={}
  let timer:number
  const verify=()=>{
    if(!account || account.expiresAt<=Date.now() || !eligibleEntry(account.role,account.agentPlanTier)) return remove()
    setHubAccess(profile,true)
    timer=window.setTimeout(verify,Math.min(account.expiresAt-Date.now(),2147483647))
  }
  verify()
  window.addEventListener('nexus-cloud-account-change',remove,{once:true})
}

export function useProjectInvitation(ready:boolean) {
  const control=useCloudControl()
  useEffect(()=>{
    if (control) return
    let active=true
    let unmount:(()=>void)|undefined
    const explain=()=>void import('./CloudAccountPanel').then(({showCloudProfile})=>{
      if (!active || current) return
      unmount?.()
      unmount=showCloudProfile()
    }).catch(()=>window.alert('Die Cloud-Einrichtung konnte nicht geöffnet werden.'))
    window.addEventListener('nexus-cloud-hub',explain)
    return ()=>{active=false;unmount?.();window.removeEventListener('nexus-cloud-hub',explain)}
  },[control])
  useEffect(()=>{
    if(!ready || !control?.local || control.connected) return
    const id=control.local
    try { if(localStorage.getItem(choiceKey(id)))return } catch { return }
    let disposed=false
    let unmount:(()=>void)|undefined
    void import('./CloudAccountPanel').then(({offerProject})=>{
      if (!disposed && current===control) unmount=offerProject(id,control.name,control.open)
    }).catch(()=>{ /* The same actions are available from Settings. */ })
    return ()=>{disposed=true;unmount?.()}
  },[control,ready])
}
