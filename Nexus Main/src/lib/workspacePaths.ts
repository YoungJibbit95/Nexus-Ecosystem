export const WORKSPACE_EXPORT_DIRNAME = 'Nexus Workspace'

export const joinFsPath = (root: string, ...segments: string[]) =>
  `${root.replace(/[\\/]+$/, '')}/${segments.join('/')}`
