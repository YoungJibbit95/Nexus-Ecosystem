// Local UI only. Neither the transport nor a window message can select a target.
export type LocalArea = 'tasks' | 'reminders' | 'calendar'
export type Destination = { view: 'notes', id: string, title: string } | { view: LocalArea } | { query: string }

type View = 'dashboard' | 'files' | 'flux' | 'info' | 'notes' | 'code' | 'canvas' | 'settings' | LocalArea
type Router = { available: readonly string[], navigate: (next: View) => Promise<void> }
let router: Router | undefined

export function bindCloudNavigation(available: readonly string[], navigate: Router['navigate']) {
  const current = { available, navigate }
  router = current
  return () => { if (router === current) router = undefined }
}

export function localRoute(view: View) {
  const current = router
  return current?.available.includes(view) ? () => current.navigate(view) : undefined
}
