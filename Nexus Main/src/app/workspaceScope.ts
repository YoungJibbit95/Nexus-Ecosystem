export const LOCAL_WORKSPACE_ID = 'local'

export type WorkspaceScope = { id: string; name: string }

let scope: WorkspaceScope = { id: LOCAL_WORKSPACE_ID, name: 'Lokaler Workspace' }
let selected = false

// Persisted stores capture their keys during module initialization.
export function selectWorkspaceScope(next: WorkspaceScope) {
  if (selected && scope.id !== next.id) throw new Error('Der Workspace kann erst nach einem Neustart gewechselt werden.')
  scope = next
  selected = true
}

export const getWorkspaceScope = () => scope
export const usesLocalWorkspace = () => scope.id === LOCAL_WORKSPACE_ID

export function workspaceStorageKey(key: string) {
  return usesLocalWorkspace() ? key : key + ':workspace:' + scope.id
}
