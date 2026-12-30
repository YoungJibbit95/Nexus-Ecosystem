/** A display-only fallback. Leave the stored title and any deliberate spacing intact. */
export function displayTitle(title: string | null | undefined) {
  return title?.trim() ? title : 'Unbenannt'
}
