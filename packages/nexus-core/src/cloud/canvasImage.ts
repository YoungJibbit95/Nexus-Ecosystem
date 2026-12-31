// Remote and device-local URLs are kept local. Never fetch them during sync.
export function isSyncableCanvasImage(content: unknown): boolean {
  return typeof content === 'string' && (content === '' ||
    /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(content))
}
