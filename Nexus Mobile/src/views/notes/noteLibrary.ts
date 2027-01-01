import type { Note } from '../../store/appStore'

export const noteTitleKey = (value: string) => value.toLocaleLowerCase('de-DE').normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()

const bodies = new WeakMap<Note, { raw: string; key: string }>()

// Only rank actual matches. The shared ranker also awards points for pins and
// recency, which otherwise lets an unrelated new note win a keyboard search.
export function matchingNotes(notes: Note[], query: string) {
  const key = noteTitleKey(query)
  if (!key) return notes
  return notes.filter(note => {
    if (noteTitleKey(note.title).includes(key) || note.tags.some(tag => noteTitleKey(tag).includes(key))) return true
    let body = bodies.get(note)
    if (!body || body.raw !== note.content) {
      body = { raw: note.content, key: noteTitleKey(note.content) }
      bodies.set(note, body)
    }
    return body.key.includes(key)
  })
}

export function cleanPreview(line: string) {
  // A closing run of hashes is markup only on an ATX heading. Keep "C#" intact.
  const text = /^\s*#{1,6}\s/.test(line) ? line.trimEnd().replace(/[ \t]+#+$/, '') : line
  return text.replace(/(?:\x60{3}|~{3})(?:nexus-[\w-]+)?/g, '').replace(/^[#>*\s-]+/, '')
    .replace(/\[(?: |x|X)\]/g, '').replace(/[*\x60\[\]]/g, '').replace(/\s*\|\s*(true|false)\b/gi, '')
    // Underscores within identifiers are literal, unlike _emphasis_ delimiters.
    .replace(/(^|[^\p{L}\p{N}_])(__?)(?![_\s])(.+?)\2(?![\p{L}\p{N}_])/gu, '$1$3')
    .replace(/\s+/g, ' ').trim()
}

export function previewLine(note: Note) {
  const lines = note.content.slice(0, 480).replace(/^(?:\x60{3}|~{3})[^\n]*$/gm, '').split('\n')
    .map(cleanPreview).filter(Boolean)
  const offset = noteTitleKey(lines[0] || '') === noteTitleKey(note.title) ? 1 : 0
  return lines.slice(offset, offset + 2).join(' · ').slice(0, 130)
}
