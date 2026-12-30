import type { VisualSpec } from './visualSpec'

// Open previews only in the authenticated app shell for the current workspace.
// No cross-window event, persistent payload or implicit workspace mutation.
type Receiver = (spec?: VisualSpec, start?: 'project') => boolean
let receiver: Receiver | undefined
export function bindAgentStudio(open: Receiver) {
  receiver = open
  return () => { if (receiver === open) receiver = undefined }
}
export function openAgentStudio(spec?: VisualSpec, start?: 'project') {
  return receiver?.(spec, start) ?? false
}
