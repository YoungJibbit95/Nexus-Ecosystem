import type { Access } from './deskAccess'
import type { ManagerPermit } from './managerPermission'
import type { Step } from './managerProtocol'
import { managerApply, managerItems, type ManagerItem } from './managerStore'

export type Receipt={state:'saved',id:string}|{state:'error',message:string}
const reason={
  invalid:'Angaben passen nicht zum Eintrag. Bitte den Auftrag präzisieren.',
  stale:'Das Original wurde geändert. Lies die aktuellen Daten neu ein.',
  inactive:'Die Freigabe ist nicht mehr aktiv.',
  conflict:'Der Termin oder die Verknüpfung kollidiert mit vorhandenen Daten.',
  storage:'Speichern nicht bestätigt. Bitte den Eintrag im Workspace prüfen.',
  duplicate:'Dieser Auftrag wurde bereits verarbeitet. Bitte den Workspace prüfen.',
  unknown:'Die Verfügbarkeit ist unklar. Prüfe deinen Kalender und erlaube die Ausnahme bei Bedarf ausdrücklich.',
}

// Each command is its own journal transaction. Stop on the first failure and
// report partial success instead of replaying operations with uncertain outcomes.
export async function applySelection(input:{
  access:Access, permit:ManagerPermit, steps:Step[], selected:boolean[], allowUnknown:boolean[],
  active:()=>boolean, receipt:(index:number,result:Receipt)=>void
}){
  const {steps,selected,allowUnknown,permit,active,access:{linked},receipt}=input
  const created=new Map<number,ManagerItem>()
  const valid=()=>active()&&permit.valid()
  for(const [index,step] of steps.entries()){
    if(!selected[index]||!valid())continue
    let saved=false
    try {
      if(!await permit.verify()||!valid()){
        if(active())receipt(index,{state:'error',message:reason.inactive})
        return
      }
      const target=step.dependsOn===undefined?step.target:created.get(step.dependsOn)
      if(step.dependsOn!==undefined&&!target){
        receipt(index,{state:'error',message:'Der zugehörige neue Eintrag fehlt.'})
        return
      }
      const change=target?{...step.change,target:target.kind+':'+target.id}:step.change
      const result=await managerApply(linked.runtime,change,step.key,step.before,valid,target,
        change.kind==='block'&&allowUnknown[index]===true)
      if(!active())return
      if(result.ok===false){
        receipt(index,{state:'error',message:reason[result.code]??reason.storage})
        return
      }
      saved=true
      receipt(index,{state:'saved',id:result.id})
      if(!step.before&&steps.some(s=>s.dependsOn===index)){
        const current=managerItems(linked.runtime).find(item=>item.kind===change.kind&&item.id===result.id)
        if(current)created.set(index,current)
      }
    } catch {
      if(!saved&&active())receipt(index,{state:'error',message:reason.storage})
      return
    }
  }
}
