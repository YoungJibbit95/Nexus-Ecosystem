import type {Identity, Workspace} from './betaAccount'
import {eligibleEntry,authorizedWorkspace} from './hubGate.ts'

export function canPrepare(user:Identity,workspace?:Workspace){
  if (!workspace) return eligibleEntry(user.role,user.agentPlanTier)
  return authorizedWorkspace(user,workspace) && (workspace.connectionStatus===undefined||workspace.connectionStatus==='ready')
}

export function previewLimits(items:Workspace[],name:string) {
  const personal=items.filter(w=>w.kind!=='team')
  const sameName=personal.some(w=>w.name.trim().toLocaleLowerCase()===name.trim().toLocaleLowerCase())
  const reported=items.find(w=>Number.isSafeInteger(w.accountJournalBytes)&&Number.isSafeInteger(w.accountJournalByteLimit))
  const free=reported && reported.accountJournalByteLimit!>0 ?
    Math.max(0,reported.accountJournalByteLimit!-reported.accountJournalBytes!) : undefined
  return {sameName,free}
}

// A local hint for returning to the right screen. No consent, code, name,
// token or workspace content is restored. The scope was derived per user.
export function setupIntent(scope:string,action:'save'|'clear'|'check',storage?:Storage) {
  try {
    const store=storage??window.localStorage
    const key='nx-connect-next:'+scope
    if(action==='save')store.setItem(key,String(Date.now()+24*60*60*1000))
    if(action==='clear')store.removeItem(key)
    if(action==='check'){
      const expiry=Number(store.getItem(key))
      if(expiry>Date.now() && expiry<=Date.now()+86400000)return true
      store.removeItem(key)
    }
  } catch { /* The user can always open the connections panel manually. */ }
  return false
}
