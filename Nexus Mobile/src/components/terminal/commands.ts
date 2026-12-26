import type { View } from '../Sidebar'

export type Entry = { command: string; label: string; view?: View }
export const entries: Entry[] = [
  { command: 'today', label: 'Heute' },
  { command: 'stats', label: 'Überblick' },
  { command: 'search ', label: 'Durchsuchen' },
  { command: 'calc ', label: 'Rechnen' },
  { command: 'spotlight ', label: 'Spotlight' },
  { command: 'views', label: 'Bereiche' },
  { command: 'new note ', label: 'Neue Notiz', view: 'notes' },
  { command: 'new task ', label: 'Aufgabe', view: 'tasks' },
  { command: 'new reminder ', label: 'Erinnerung in 1 Std.', view: 'reminders' },
  { command: 'list notes', label: 'Notizen', view: 'notes' },
  { command: 'list tasks', label: 'Aufgaben', view: 'tasks' },
  { command: 'list reminders', label: 'Erinnerungen', view: 'reminders' },
  { command: 'canvas list', label: 'Alle Boards', view: 'canvas' },
  { command: 'canvas new ', label: 'Neues Board', view: 'canvas' },
  { command: 'canvas focus', label: 'Einpassen', view: 'canvas' },
  { command: 'canvas layout ', label: 'Anordnen', view: 'canvas' },
  { command: 'canvas template ', label: 'Vorlage', view: 'canvas' },
  { command: 'theme list', label: 'Farben' },
  { command: 'mode dark', label: 'Dunkel' },
  { command: 'mode light', label: 'Hell' },
  { command: 'profile ', label: 'Profil' },
  { command: 'macro start ', label: 'Aufnehmen' },
  { command: 'macro stop', label: 'Aufnahme stoppen' },
  { command: 'macro list', label: 'Makros' },
  { command: 'macro show ', label: 'Schritte' },
  { command: 'macro run ', label: 'Makro starten' },
  { command: 'macro delete ', label: 'Makro löschen' },
  { command: 'undo', label: 'Befehl vormerken' },
  { command: 'redo', label: 'Erneut ausführen' },
  { command: 'time', label: 'Uhrzeit' },
  { command: 'history', label: 'Letzte Befehle' },
  { command: 'help', label: 'Hilfe' },
  { command: 'clear', label: 'Verlauf löschen' },
  { command: 'exit', label: 'Schließen' },
]

const viewAliases = new Map<string, View>([
  ['dash','dashboard'], ['home','dashboard'], ['heute','dashboard'],
  ['cal','calendar'], ['plan','calendar'], ['kalender','calendar'], ['agenda','calendar'],
  ['note','notes'], ['notizen','notes'], ['editor','code'], ['task','tasks'], ['aufgaben','tasks'],
  ['notiz','notes'], ['aufgabe','tasks'], ['erinnerung','reminders'],
  ['rem','reminders'], ['reminder','reminders'], ['erinnerungen','reminders'],
  ['file','files'], ['dateien','files'], ['dev','devtools'], ['diag','diagnostics'],
  ['config','settings'], ['einstellungen','settings'], ['about','info'], ['hilfe','info'],
])
const aliases = new Map([
  ['ls','views'], ['open','goto'], ['cd','goto'], ['view','goto'],
  ['palette','spotlight'], ['find','search'], ['preset','theme'], ['cls','clear'],
  ['close','exit'], ['now','time'], ['date','time'],
])

export const normalize = (raw: string) => raw.trimStart().replace(/^\/+/, '').replace(/\s+/g,' ')
export const resolveView = (value: string, available: View[]) => {
  const view = viewAliases.get(value) ?? value
  return available.find(item => item === view)
}

export function parseCommand(raw: string) {
  const [action, ...args] = normalize(raw).trim().split(' ')
  const name = action.toLowerCase()
  return {
    command: aliases.get(name) || name,
    first: (args[0] || '').toLowerCase(),
    second: (args[1] || '').toLowerCase(),
    rest: args.join(' '),
    title: args.slice(1).join(' '),
    detail: args.slice(2).join(' '),
  }
}

/** Reuse the same alias resolution for individual commands and macro preflight. */
export function writeTarget(raw: string): View | undefined {
  const { command, first } = parseCommand(raw)
  if (command === 'canvas' && ['new','create','layout','template','focus','fit'].includes(first)) return 'canvas'
  if (command === 'new') return resolveView(first, ['tasks','notes','reminders'])
}

export function macroKey(name: string) {
  const value = name.trim().replace(/\s+/g,'-').toLocaleLowerCase()
  return /^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,47}$/u.test(value) && !Object.prototype.hasOwnProperty.call(Object.prototype, value) ? value : ''
}

export function readMacros(value: unknown): Record<string, string[]> {
  const safe: Record<string, string[]> = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return safe
  for (const [name, steps] of Object.entries(value)) {
    if (!name || name !== macroKey(name) || !Array.isArray(steps) || steps.length > 60) continue
    if (steps.every(step => typeof step === 'string' && step.length <= 512 && !['macro','undo','redo'].includes(parseCommand(step).command))) safe[name] = steps
  }
  return safe
}

// Small arithmetic grammar. Expressions are never evaluated as JavaScript.
export function calculate(raw: string): number | null {
  const value = raw.replace(/,/g, '.').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
  if (!value || value.length > 256 || /[^\d.+\-*/%()\s]/.test(value)) return null
  const tokens = value.match(/\d+\.?\d*|\.\d+|[^\s]/g) || []
  let i = 0
  function atom(): number {
    const token = tokens[i++]
    if (token === '-') return -atom()
    if (token === '+') return atom()
    if (token === '(') {
      const result = sum()
      return tokens[i++] === ')' ? result : NaN
    }
    return Number(token)
  }
  function product() {
    let n = atom()
    while (['*','/','%'].includes(tokens[i])) {
      const op = tokens[i++], right = atom()
      n = op === '*' ? n * right : op === '/' ? n / right : n % right
      if (!Number.isFinite(n)) return NaN
    }
    return n
  }
  function sum() {
    let n = product()
    while (tokens[i] === '+' || tokens[i] === '-') n += (tokens[i++] === '+' ? 1 : -1) * product()
    return n
  }
  const result = sum()
  return i === tokens.length && Number.isFinite(result) ? result : null
}
