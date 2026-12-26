export type Selection = { start: number; end: number }

// Browser textarea offsets always count LF, including in imported CRLF files.
export function insertText(source: string, selection: Selection, prefix: string, suffix = '', placeholder = '', block = false, literal = false) {
  const { start, end } = selection
  const before = source.slice(0, start)
  const after = source.slice(end)
  const body = literal ? '' : source.slice(start, end) || placeholder
  if (block) {
    prefix = prefix.replace(/^\n+|\n+$/g, '')
    if (before && !/\n[\t ]*\n$/.test(before)) prefix = (before.endsWith('\n') ? '\n' : '\n\n') + prefix
    if (!/^\n[\t ]*\n/.test(after)) suffix += after.startsWith('\n') ? '\n' : '\n\n'
  }
  const cursor = before.length + prefix.length
  return { text: before + prefix + body + suffix + after, start: cursor, end: cursor + body.length }
}

export function changeColumn(row: string, column: number, value: string) {
  const fields = row.split('|')
  while (fields.length <= column) fields.push('')
  const prefix = fields[column].startsWith(' ') ? ' ' : ''
  fields[column] = prefix + value.replace(/\|/g, '｜')
  return fields.join('|')
}

export function toggleChecklist(body: string, index: number, done: boolean) {
  const lines = body.split('\n')
  if (!lines[index]?.trim()) return body
  lines[index] = changeColumn(lines[index], 1, String(!done))
  return lines.join('\n')
}

export function localDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function reminderInstant(input: string, now = Date.now()) {
  const text = input.trim()
  const relative = /^\+(\d+)(m|h|d)$/.exec(text)
  const date = relative
    ? new Date(now + Number(relative[1]) * ({ m: 60, h: 3600, d: 86400 }[relative[2]]! * 1000))
    : new Date(text)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

// Store the *previous* value when a group starts. Undo must also work during
// the first burst of typing, before either debounce or persistence has fired.
export function noteHistory(initial: string) {
  let text = initial
  let lastTyped = -Infinity
  const undo: string[] = []
  const redo: string[] = []
  function change(next: string, typing = false, now = Date.now()) {
    if (next === text) return text
    if (!typing || now - lastTyped > 600 || Math.abs(next.length - text.length) > 1 || next.endsWith('\n')) {
      if (undo.length >= 50) undo.shift()
      undo.push(text)
    }
    lastTyped = typing ? now : -Infinity
    redo.length = 0
    return text = next
  }
  function travel(from: string[], to: string[]) {
    if (!from.length) return text
    lastTyped = -Infinity
    to.push(text)
    return text = from.pop()!
  }
  return {
    change,
    get value() { return text },
    get canUndo() { return undo.length > 0 },
    get canRedo() { return redo.length > 0 },
    undo: () => travel(undo, redo),
    redo: () => travel(redo, undo),
  }
}
