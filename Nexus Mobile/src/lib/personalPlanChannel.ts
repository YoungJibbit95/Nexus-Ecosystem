import type { PluginListenerHandle } from '@capacitor/core'
import type { PlanBridge } from '@nexus/core/cloud/personalBridge'

type Delta = {key:string,delta:string}
export type PersonalPlugin = {
  request<T>(args:Record<string,unknown>):Promise<{value?:T,error?:string}>
  addListener(name:'partial',listener:(chunk:Delta)=>void):Promise<PluginListenerHandle>
}

export function nativePlanBridge(plugin:PersonalPlugin):PlanBridge {
  // A listener must be installed before the first delta. A view can be
  // dismissed while Capacitor asynchronously registers it.
  const starting=new Set<string>()
  const call:PlanBridge = async <T>(op:string,input:Record<string,unknown>={},receive?:(chunk:string)=>void)=>{
    let listener:PluginListenerHandle|undefined
    const key=String(input.key??'')
    if(op==='cancel') starting.delete(key)
    if(op==='logout') starting.clear()
    try {
      if(op==='send' && receive){
        starting.add(key)
        try {
          listener=await plugin.addListener('partial',event=>{
            if(event.key===input.key) receive(event.delta)
          })
          if(!starting.has(key)) return {error:'PLAN_ABORTED'}
        } finally { starting.delete(key) }
      }
      return await plugin.request<T>({...input,operation:op})
    } finally { await listener?.remove().catch(()=>undefined) }
  }
  return call
}
