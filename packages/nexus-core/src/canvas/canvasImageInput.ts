import { isSyncableCanvasImage } from '../cloud/canvasImage.ts'

// The editor auto-saves each patch. Never send a URL to the board (and
// therefore to image previews) unless the user explicitly accepts local use.
export function canvasImageInput(value: string, limit?: number) {
  if (limit !== undefined && value.length > limit) return 'too-long'
  if (isSyncableCanvasImage(value)) return 'sync'
  if (/^https:\/\/[^\s\\]+$/i.test(value)) {
    try {
      const url = new URL(value)
      if (url.hostname && !url.username && !url.password) return 'local'
    } catch { /* Incomplete while typing. */ }
  }
  return 'invalid'
}

export function editCanvasImage(original: string, value: string, save: (value: string) => void, limit?: number) {
  if (value === original) return
  const kind = canvasImageInput(value, limit)
  if (kind !== 'sync') return { original, value, kind }
  save(value)
}
