const types = {
  note: 'note', notiz: 'note', task: 'task', aufgabe: 'task', event: 'event', termin: 'event',
  erinnerung: 'reminder', reminder: 'reminder', rem: 'reminder', canvas: 'canvas',
  goto: 'view', view: 'view', ansicht: 'view', cmd: 'terminal', term: 'terminal', terminal: 'terminal',
} as const

export function spotlightInput(query: string) {
  const match = /^\s*(?:([a-z]+):|(>))\s*(.*)$/i.exec(query)
  const kind = match?.[2] ? 'terminal' : match && Object.prototype.hasOwnProperty.call(types, match[1].toLowerCase()) && types[match[1].toLowerCase() as keyof typeof types]
  return kind ? { kind, title: match![3].trim() } : { kind: 'search' as const, title: query.trim() }
}

export function searchText(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss')
}

export function prioritized<T extends { id?: string }>(hits: T[], pins: string[], recent: string[]) {
  const order = Array.from(new Set([...pins, ...recent]))
  const rank = (hit: T) => hit.id && order.includes(hit.id) ? order.indexOf(hit.id) : order.length
  return [...hits].sort((a,b) => rank(a) - rank(b))
}
