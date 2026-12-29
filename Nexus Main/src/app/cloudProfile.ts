// A Main cloud workspace has its own Electron storage partition and native session.
// Do not infer identity or access from URL parameters, local settings or the presence of a note.
const bridge = (window as Window & { api?: {
  openMainCloud?: () => Promise<boolean>
  cloudBeta?: unknown
} }).api
export const cloudWorkspace = import.meta.env.MODE === 'cloud-beta' || Boolean(bridge?.cloudBeta)
export const openMainCloud = bridge?.openMainCloud
