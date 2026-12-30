import { Capacitor, registerPlugin } from '@capacitor/core'
import { installDevicePlan } from '@nexus/core/cloud/personalBridge'
import { nativePlanBridge, type PersonalPlugin } from './personalPlanChannel'

export function installPersonalPlan() {
  if (Capacitor.getPlatform()!=='ios' || !Capacitor.isNativePlatform() ||
      !Capacitor.isPluginAvailable('NexusPersonalPlan')) return
  installDevicePlan(nativePlanBridge(registerPlugin<PersonalPlugin>('NexusPersonalPlan')))
}
