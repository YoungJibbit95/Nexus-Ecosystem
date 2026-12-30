export type PlanBridge = <T>(op:string,input?:Record<string,unknown>,receive?:(delta:string)=>void)=>Promise<{value?:T,error?:string}>
let mobile:PlanBridge|undefined

export function installDevicePlan(call:PlanBridge) { mobile=call }
export function bridge() {
  return mobile ?? (window as Window & {api?:{planChat?:PlanBridge}}).api?.planChat
}
export function hasPlanChat() { return typeof bridge()==='function' }
