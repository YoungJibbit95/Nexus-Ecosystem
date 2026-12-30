import { createWithEqualityFn as create } from 'zustand/traditional'
import { persist } from 'zustand/middleware'
import { agentTerminalCommand, agentHint, agentHelp } from '@nexus/core/cloud/terminalCommand'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { zonedDate } from '@nexus/core/planning/domain'
import { scopedKey } from '../app/mobileWorkspace'
import { destinations, isAvailable, orderedViews } from '../components/mobile/destinations'
import type { View } from '../components/Sidebar'
import { calculate, macroKey, parseCommand, readMacros, resolveView, writeTarget } from '../components/terminal/commands'
import { canvasAction, enqueueCanvasAction } from '../components/terminal/canvasCommands'
import { createStoreManagerStorage } from './persistence/storeManager'
import { useApp } from './appStore'
import { useCanvas } from './canvasStore'
import { planningStore } from './planningStore'
import { PRESETS, type useTheme } from './themeStore'

export type TerminalHit = { title: string; view: View; id?: string; canvasId?: string; day?: string }
export type TerminalLine = {
  type: 'input' | 'output' | 'error' | 'success' | 'warn'
  text: string
  hits?: TerminalHit[]
  timestamp: string
}
export type TerminalContext = {
  agentAvailable?: boolean
  setView: (v: View) => void
  t: ReturnType<typeof useTheme.getState>
  app: ReturnType<typeof useApp.getState>
  available?: View[]
  authorize?: (view: View) => Promise<boolean>
  openPalette?: (query?: string) => void
}
interface TerminalState {
  isOpen: boolean
  agentOpen: boolean
  minimized: boolean
  history: TerminalLine[]
  lastCommand: string
  macros: Record<string, string[]>
  recording: string | null
  busy: boolean
  undoStack: string[]
  redoStack: string[]
  setOpen: (open: boolean) => void
  addHistory: (line: Omit<TerminalLine, 'timestamp'>) => void
  clearHistory: () => void
  executeCommand: (cmd: string, context: TerminalContext) => Promise<void>
}
export const terminalViews = (available?: View[]) => orderedViews.filter(view =>
  isAvailable(view, available) && (available || (view !== 'devtools' && view !== 'diagnostics')))

function results(views: View[], query: string, only?: View) {
  const app = useApp.getState()
  const hits: TerminalHit[] = []
  const term = query.toLocaleLowerCase()
  const enabled = (v: View) => (!only || only === v) && views.includes(v)
  const match = (...values: (string | undefined)[]) => !term || values.some(text => text?.slice(0, 4000).toLocaleLowerCase().includes(term))
  function collect<T>(view: View, rows: T[], describe: (row: T) => TerminalHit | undefined) {
    if (!enabled(view)) return
    let count = 0
    for (const row of rows) {
      const hit = describe(row)
      if (!hit) continue
      hits.push(hit)
      if (++count >= (only ? 24 : 4)) return
    }
  }
  collect('notes', app.notes, n => match(n.title, n.content, n.tags?.join(' ')) ? { view: 'notes', id: n.id, title: n.title || 'Ohne Titel' } : undefined)
  collect('tasks', app.tasks, n => match(n.title, n.desc, n.tags?.join(' ')) ? { view: 'tasks', id: n.id, title: n.title } : undefined)
  collect('reminders', app.reminders, n => match(n.title, n.msg) ? { view: 'reminders', id: n.id, title: n.title } : undefined)
  collect('code', app.codes, n => match(n.name, n.content) ? { view: 'code', id: n.id, title: n.name } : undefined)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  collect('calendar', planningStore.getSnapshot().events, n => match(n.title) ? { view: 'calendar', title: n.title, day: zonedDate(n.start, zone) } : undefined)
  const boards = useCanvas.getState().canvases
  collect('canvas', boards, c => match(c.name) ? { view: 'canvas', id: c.id, title: c.name + ' · ' + c.nodes.length + ' Karten' } : undefined)
  if (!only && enabled('canvas')) {
    let count = 0
    outer: for (const c of boards) for (const node of c.nodes) {
      if (!match(node.title, node.content, node.pm?.tags?.join(' '))) continue
      hits.push({ view: 'canvas', id: node.id, canvasId: c.id, title: (node.title || 'Karte') + ' · ' + c.name })
      if (++count === 4) break outer
    }
  }
  return hits
}

const help = [
  'today · Tagesübersicht',
  'stats · Statistik',
  'views · Bereiche',
  'goto agenda · Kalender öffnen',
  'search Plan · Inhalte suchen',
  'spotlight Plan · Suche öffnen',
  'list tasks · Liste anzeigen',
  'new note|task|reminder Titel',
  'canvas list|new|focus',
  'canvas layout board|timeline|mindmap',
  'canvas template roadmap Titel',
  'mode dark|light · Darstellung',
  'theme list · Farbdesigns',
  'profile focus|cinematic|compact|default',
  'calc 3*(5+2) · Rechnen',
  'macro start|stop|list|show|run|delete',
  'undo · Befehl für redo vormerken',
  'redo · Erneut ausführen',
  'history · Befehle',
  'clear · Verlauf löschen',
  'exit · Schließen',
].join('\n')

export const useTerminal = create<TerminalState>()(
  persist((set, get) => ({
    isOpen: false, agentOpen: false, minimized: false, history: [], lastCommand: '',
    macros: {}, recording: null, busy: false, undoStack: [], redoStack: [],
    setOpen: open => set({ isOpen: open, agentOpen: open && get().agentOpen, minimized: false, recording: open ? get().recording : null }),
    addHistory: line => set(s => ({ history: [...s.history, { ...line, timestamp: new Date().toISOString() }].slice(-160) })),
    clearHistory: () => set({ history: [], lastCommand: '', undoStack: [], redoStack: [] }),

    async executeCommand(raw, ctx) {
      if (get().busy) return
      const views = terminalViews(ctx.available)
      const generation = draftRegistry.getGeneration()
      const startedOpen = get().isOpen
      const add = (text: string, type: TerminalLine['type'] = 'output', hits?: TerminalHit[]) => get().addHistory({ type, text, hits })
      const warn = (message: string) => add(message, 'warn')
      const success = (message: string) => add(message, 'success')
      const blocked = () => warn('Bereich nicht verfügbar.')
      const go = (view: View) => {
        if (!views.includes(view)) return blocked()
        ctx.setView(view)
        if (!get().recording) get().setOpen(false)
      }
      const show = (hits: TerminalHit[], title: string) => hits.length ? add(title, 'output', hits) : warn('Keine Einträge gefunden.')

      function run(line: string, replay?: 'macro' | 'redo') {
        const input = line.trim()
        if (!input) return
        if (input.length > 512) return warn('Maximal 512 Zeichen pro Befehl.')
        if (workspaceOperation.isActive()) return warn('Der Workspace wird aktualisiert.')
        const agent = agentTerminalCommand(input, !!replay)
        if (agent) {
          if (agent !== 'open') return warn(agentHint[agent])
          set({ isOpen: true, minimized: false, agentOpen: true })
          return
        }
        const { command, first, second, title, detail, rest } = parseCommand(input)
        const app = useApp.getState()
        const { t } = ctx
        const { recording, macros, undoStack, redoStack } = get()
        if (replay === 'macro' && ['macro','redo','undo'].includes(command)) return warn('Verschachtelter Aufruf übersprungen.')
        add(input, 'input')
        set({ lastCommand: input })
        if (command === 'clear') return get().clearHistory()
        if (command === 'undo') {
          if (!undoStack.length) return warn('Keine weiteren Befehle.')
          const cmd = undoStack[undoStack.length - 1]
          set({ undoStack: undoStack.slice(0, -1), redoStack: [cmd, ...redoStack] })
          return add('Für redo vorgemerkt · ' + cmd + '\nDaten bleiben unverändert.')
        }
        if (command === 'redo') {
          if (!redoStack.length) return warn('Kein Befehl vorgemerkt.')
          set({ redoStack: redoStack.slice(1) })
          return run(redoStack[0], 'redo')
        }
        if (command === 'macro') {
          const key = macroKey(title)
          if (first === 'stop') {
            if (!recording) return warn('Keine laufende Aufnahme.')
            set({ recording: null })
            return success(recording + ' gespeichert.')
          }
          if (!first || first === 'list') return add(Object.entries(macros).map(([name, steps]) => name + ' · ' + steps.length).join('\n') || 'Noch keine Makros.')
          if (!key) return warn('Makroname fehlt oder ist ungültig.')
          const steps = macros[key]
          if (first === 'start') {
            if (recording) return warn('Stoppe zuerst die Aufnahme.')
            if (steps?.length >= 60) return warn('Makro voll. Wähle einen neuen Namen.')
            set({ recording: key, macros: { ...macros, [key]: steps || [] } })
            return success((steps ? 'Fortsetzung' : 'Aufnahme') + ' · ' + key)
          }
          if (!steps) return warn('Makro nicht gefunden.')
          if (first === 'show') return add(steps.join('\n') || 'Keine Schritte.')
          if (first === 'delete' || first === 'rm') {
            const next = { ...macros }
            delete next[key]
            set({ macros: next, recording: recording === key ? null : recording })
            return success('Makro entfernt.')
          }
          if (first === 'run') {
            if (recording) return warn('Stoppe zuerst die Aufnahme.')
            if (!steps.length) return warn('Keine Schritte.')
            for (const step of steps) run(step, 'macro')
            return
          }
          return warn('macro start|stop|list|show|run|delete')
        }
        set({ undoStack: [...undoStack, input].slice(-120), redoStack: replay === 'redo' ? redoStack : [] })
        if (recording && !replay) {
          const steps = [...macros[recording], input]
          set({ macros: { ...macros, [recording]: steps }, recording: steps.length >= 60 ? null : recording })
          if (steps.length >= 60) warn('Aufnahme nach 60 Schritten beendet.')
        }
        if (command === 'help') return add(ctx.agentAvailable ? agentHelp + '\n' + help : help)
        if (command === 'history') return add(get().history.filter(line => line.type === 'input').slice(-11,-1).map(line => line.text).join('\n') || 'Noch keine Befehle.')
        if (command === 'time') return add(new Date().toLocaleString())
        if (command === 'exit') return get().setOpen(false)
        if (command === 'terminal') {
          if (first && !['open','close','toggle'].includes(first)) return warn('terminal open|close|toggle')
          return get().setOpen(first === 'open' || (first !== 'close' && !get().isOpen))
        }
        if (command === 'views') return show(views.map(view => ({ title: view, view })), 'Bereiche')
        if (command === 'goto' || command === 'settings') {
          const view = resolveView(command === 'settings' ? 'settings' : first, views)
          if (!view) return warn('Unbekannter Bereich. Prüfe views.')
          success(destinations[view].label)
          return go(view)
        }
        if (command === 'spotlight') {
          if (!ctx.openPalette) return warn('Suche nicht verfügbar.')
          get().setOpen(false)
          return ctx.openPalette(rest)
        }
        if (command === 'canvas') {
          if (!views.includes('canvas')) return blocked()
          if (!first || first === 'list' || first === 'ls') return show(results(views, '', 'canvas'), 'Canvases')
          if (first === 'new' || first === 'create') {
            useCanvas.getState().addCanvas(title || 'Neues Canvas')
            success('Canvas erstellt.')
          } else {
            const action = canvasAction(first, second, detail)
            if (!action) return warn('canvas list|new|layout|template|focus')
            if (!useCanvas.getState().getActiveCanvas()) {
              if (action.kind === 'focus') return warn('Kein Canvas vorhanden.')
              useCanvas.getState().addCanvas(detail || 'Neues Canvas')
            }
            enqueueCanvasAction(useCanvas.getState().getActiveCanvas()!.id, action)
            success('An Canvas übergeben.')
          }
          return go('canvas')
        }
        if (command === 'new') {
          const view = resolveView(first, views)
          if (!view) return blocked()
          if (view === 'notes') {
            app.addNote()
            const id = useApp.getState().activeNoteId
            if (title && id) app.updateNote(id, { title, content: '# ' + title + '\n\n' })
          } else if (view === 'tasks') app.addTask(title || 'Neue Aufgabe', 'todo')
          else if (view === 'reminders') app.addRem({ title: title || 'Neue Erinnerung', msg: '', datetime: new Date(Date.now() + 3600000).toISOString(), repeat: 'none' })
          else if (view === 'code') return warn('Neue Dateien erstellst du in Nexus Code.')
          else return warn('new note|task|reminder Titel')
          success(title || 'Erstellt.')
          return go(view)
        }
        if (command === 'list') {
          const target = resolveView(first, views)
          if (!target || !['notes','tasks','reminders','canvas','code','calendar'].includes(target)) return warn('list notes|tasks|reminders|canvas|code|calendar')
          return show(results(views, '', target), destinations[target].label)
        }
        if (command === 'search') return rest ? show(results(views, rest), 'Treffer') : warn('search Suchbegriff')
        if (command === 'today' || command === 'stats') {
          const lines: string[] = []
          const hits: TerminalHit[] = []
          if (command === 'today') {
            const now = new Date()
            lines.push(now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }))
            if (views.includes('calendar')) {
              const start = new Date(now).setHours(0, 0, 0, 0)
              const end = new Date(now).setHours(24, 0, 0, 0)
              const time = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })
              const events = planningStore.getSnapshot().events
                .filter(event => Date.parse(event.start) < end && Date.parse(event.end) > start)
                .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
              for (const event of events.slice(0, 4)) {
                const range = event.allDay ? 'Ganztägig' : time.format(new Date(event.start)) + '–' + time.format(new Date(event.end))
                lines.push(range + '  ' + event.title)
              }
              if (events.length > 4) lines.push('Weitere Termine in der Agenda · ' + (events.length - 4))
            }
          }
          if (views.includes('tasks')) {
            const open = app.tasks.filter(task => task.status !== 'done').length
            lines.push(open + ' offene Aufgaben · ' + (app.tasks.length - open) + ' erledigt')
          }
          if (views.includes('reminders')) {
            const now = Date.now(), end = new Date().setHours(23,59,59,999)
            const due = app.reminders.filter(r => !r.done).map(r => Date.parse(r.snoozeUntil || r.datetime))
            lines.push(command === 'stats' ? due.length + ' offene Erinnerungen' :
              'Erinnerungen · ' + due.filter(d => d >= now && d <= end).length + ' heute · ' + due.filter(d => d < now).length + ' überfällig')
          }
          if (views.includes('notes')) {
            if (command === 'stats') lines.push(app.notes.length + ' Notizen')
            else {
              const latest = [...app.notes].sort((a,b) => Date.parse(b.updated) - Date.parse(a.updated)).slice(0,3)
              for (const n of latest) hits.push({ view: 'notes', id: n.id, title: n.title || 'Ohne Titel' })
            }
          }
          if (command === 'stats' && views.includes('code')) lines.push(app.codes.length + ' Archivdateien')
          if (command === 'stats' && views.includes('canvas')) lines.push(useCanvas.getState().canvases.length + ' Canvases')
          if (command === 'today' && views.includes('calendar')) hits.unshift({ view: 'calendar', title: 'Agenda' })
          return add(lines.join('\n') || 'Übersicht', 'output', hits)
        }
        if (command === 'mode' || command === 'theme') {
          if (first === 'dark' || first === 'light') {
            t.setMode(first)
            return success(first === 'dark' ? 'Dunkel' : 'Hell')
          }
          if (command === 'mode') return warn('mode dark|light')
          if (!first || first === 'list') return add(PRESETS.join('\n'))
          const query = rest.toLocaleLowerCase()
          const name = PRESETS.find(n => n.toLocaleLowerCase() === query) || PRESETS.find(n => n.toLocaleLowerCase().includes(query))
          if (!name) return warn('Unbekanntes Farbdesign. Prüfe theme list.')
          t.preset(name)
          return success(name)
        }
        if (command === 'profile') {
          if (!['focus','cinematic','compact','default'].includes(first)) return warn('profile focus|cinematic|compact|default')
          const compact = first === 'compact' || first === 'focus'
          const density = compact ? 'compact' : first === 'cinematic' ? 'spacious' : 'comfortable'
          t.setQOL({ panelDensity: density, reducedMotion: first === 'compact', quickActions: first === 'focus' })
          t.setVisual({ compactMode: compact, spacingDensity: density })
          t.setToolbar({ toolbarMode: first === 'focus' ? 'spotlight' : 'island' })
          if (first === 'cinematic') t.setBackground({ overlayOpacity: .08, vignette: true, vignetteStrength: .45, scanlines: false })
          t.setAnimations({ glowPulse: first === 'cinematic', floatEffect: first === 'cinematic' })
          return success('Profil · ' + first)
        }
        if (command === 'calc') {
          const result = calculate(rest)
          return result === null ? warn('Ungültiger Ausdruck. Beispiel calc 3*(5+2)') : success(String(result))
        }
        add('Unbekannter Befehl. Öffne die Befehlsliste.', 'error')
      }

      try {
        const { command, first, title } = parseCommand(raw)
        const macro = command === 'macro' && first === 'run' ? get().macros[macroKey(title)] : undefined
        const steps = macro ?? (command === 'redo' ? get().redoStack.slice(0, 1) : [raw])
        // Check the whole batch before the first write, including commands replayed via redo.
        const targets = new Set(steps.map(writeTarget))
        targets.delete(undefined)
        if (targets.size) {
          set({ busy: true })
          for (const target of targets) {
            if (!views.includes(target) || !ctx.authorize || !await ctx.authorize(target)) return blocked()
          }
          if ((startedOpen && !get().isOpen) || workspaceOperation.isActive() || generation !== draftRegistry.getGeneration()) return
        }
        run(raw)
      }
      catch { add('Befehl fehlgeschlagen.', 'error') }
      finally { if (get().busy) set({ busy: false }) }
    },
  }), {
    name: scopedKey('nx-terminal-v2'),
    storage: createStoreManagerStorage<Pick<TerminalState,'macros'>>({ debounceMs: 650, idleTimeoutMs: 500, flushBudgetMs: 8 }),
    partialize: state => ({ macros: state.macros }),
    merge: (saved, state) => ({ ...state, macros: readMacros((saved as Partial<TerminalState>)?.macros) }),
  })
)
