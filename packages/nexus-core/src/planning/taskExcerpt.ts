// Keep compact cards inexpensive. The dialog always receives the original source.
export function taskExcerpt(source: string, limit = 175): string {
  const clean = source.slice(0, 1200)
    .replace(/^\s*(?:```|~~~)[^\n]*/gm, '')
    .replace(/^\s*(?:#{1,6}\s+|>+\s*|(?:[-*+]|\d+\.)\s+(?:\[[xX ]\]\s+)?)/gm, '')
    .replace(/!?\[([^\]\n]+)\]\([^\n)]*\)/g, '$1')
    .replace(/\[\[([^\]\n]+)\]\]/g, '$1')
    // Excerpts are React text nodes. Preserve literal tags and type parameters.
    .replace(/\*\*|~~|`/g, '')
    .replace(/(^|\s)(?:__|[_*])([^_*\n]+)(?:__|[_*])(?=\s|[.,?!]|$)/g, '$1$2')
    .replace(/\b([\da-f]{8})[\da-f]{12,}\b/gi, '$1…')
    .replace(/\s+/g, ' ').trim()
  if (clean.length <= limit) return clean
  return clean.slice(0, limit).replace(/[\ud800-\udbff]$/, '').trimEnd() + '…'
}

export function taskTag(tag: string) {
  return '#' + tag.trim().replace(/^#+/, '')
}
