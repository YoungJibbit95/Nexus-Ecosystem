import { executeReminderCommand, type ReminderCommandResult } from '@nexus/core/reminders/reminderDomain'
import { createWithEqualityFn as create } from 'zustand/traditional'
import { persist } from 'zustand/middleware'
import { genId } from '../lib/utils'
import { createIndexedDbStorage } from './persistence/indexedDbStorage'
import { usesLocalWorkspace, workspaceStorageKey } from '../app/workspaceScope'
import { NEXUS_README_GUIDE_VERSION, createInitialAppData } from './appStoreInitialData'

/* ============================================================
   TYPES
============================================================ */

export type Note = {
  id: string
  title: string
  content: string
  tags: string[]
  created: string
  updated: string
  dirty: boolean
  backlinks?: string[]
  pinned?: boolean
  folderId?: string | null
}

export type CodeFile = {
  id: string
  name: string
  lang: string
  content: string
  dirty: boolean
  created: string
  updated: string
  lastSaved?: string
  readonly?: boolean
  pinned?: boolean
  folderId?: string | null
}

export type Task = {
  id: string
  title: string
  desc: string
  status: 'todo' | 'doing' | 'done'
  priority: 'low' | 'mid' | 'high'
  deadline?: string
  tags: string[]
  color?: string
  subtasks: { id: string; title: string; done: boolean }[]
  blocked?: boolean
  blockedReason?: string
  dependsOnTaskIds?: string[]
  linkedCanvasNodeId?: string
  created: string
  updated: string
  linkedNoteId?: string
  folderId?: string | null
  notes?: string
}

export type Reminder = {
  id: string
  title: string
  msg: string
  datetime: string
  repeat: 'none' | 'daily' | 'weekly' | 'monthly'
  done: boolean
  snoozeUntil?: string
  linkedNoteId?: string
  linkedTaskId?: string
  folderId?: string | null
  notes?: string
}

export type Activity = {
  id: string
  type: 'note' | 'code' | 'task' | 'reminder' | 'system'
  action: string
  targetName: string
  timestamp: string
  targetId?: string
  targetView?: 'notes' | 'code' | 'tasks' | 'reminders' | 'calendar' | 'canvas' | 'files' | 'dashboard' | 'flux'
  workspaceId?: string | null
}

export type Folder = {
  id: string
  name: string
  parentId: string | null
  color?: string
  created: string
}

/* ============================================================
   STORE INTERFACE
============================================================ */

interface Store {
  notes: Note[]
  openNoteIds: string[]
  activeNoteId: string | null

  codes: CodeFile[]
  openCodeIds: string[]
  activeCodeId: string | null

  tasks: Task[]
  reminders: Reminder[]

  folders: Folder[]
  activities: Activity[]

  logActivity: (
    type: Activity['type'],
    action: string,
    targetName: string,
    meta?: Pick<Activity, 'targetId' | 'targetView' | 'workspaceId'>,
  ) => void

  // Notes
  addNote: () => void
  updateNote: (id: string, p: Partial<Note>) => void
  delNote: (id: string) => void
  setNote: (id: string) => void
  openNote: (id: string) => void
  closeNote: (id: string) => void
  saveNote: (id: string) => void
  safeCloseNote: (id: string) => void

  // Code
  addCode: (name?: string, lang?: string, draft?: { content: string; background: true }) => CodeFile
  updateCode: (id: string, p: Partial<CodeFile>) => void
  delCode: (id: string) => void
  setCode: (id: string) => void
  openCode: (id: string) => void
  closeCode: (id: string) => void
  saveCode: (id: string) => void
  safeCloseCode: (id: string) => void

  // Tasks
  addTask: (
    title: string,
    status: 'todo' | 'doing' | 'done',
    desc?: string,
    priority?: 'low' | 'mid' | 'high'
  ) => Task
  updateTask: (id: string, p: Partial<Task>) => void
  changeTasks: (ids: ReadonlySet<string>, patch: ((task: Task) => Partial<Task>) | null) => void
  delTask: (id: string) => void
  moveTask: (id: string, s: 'todo' | 'doing' | 'done') => void
  addSubtask: (taskId: string, title: string) => void
  toggleSubtask: (taskId: string, subtaskId: string) => void

  // Reminders
  addRem: (r: Omit<Reminder, 'id' | 'done'>) => Reminder
  delRem: (id: string) => void
  doneRem: (id: string) => Promise<ReminderCommandResult>
  snoozeRem: (id: string, minutes: number) => Promise<ReminderCommandResult>
  updateReminder: (id: string, p: Partial<Reminder>) => void

  // Folders
  addFolder: (name: string, parentId?: string | null) => void
  updateFolder: (id: string, p: Partial<Folder>) => void
  delFolder: (id: string) => void

  // Derived
  getLinkedTask: (remId: string) => Task | null
  getActiveCode: () => CodeFile | undefined
  hasUnsavedChanges: () => boolean
}

/* ============================================================
   HELPERS
============================================================ */

const now = () => new Date().toISOString()
const INITIAL_APP_DATA = usesLocalWorkspace() ? createInitialAppData(now) : {
  notes: [] as Note[], openNoteIds: [] as string[], activeNoteId: null,
  codes: [] as CodeFile[], openCodeIds: [] as string[], activeCodeId: null,
  tasks: [] as Task[], reminders: [] as Reminder[],
}
const WELCOME_GUIDE_NOTE = INITIAL_APP_DATA.notes.find(note => note.id === 'welcome-v6-release')
const LEGACY_WELCOME_NOTE_IDS = new Set(['welcome', 'welcome-v6', 'welcome-v6-release'])
const SEED_README_NOTES_BY_ID = new Map(INITIAL_APP_DATA.notes.map(note => [note.id, note]))

const isWelcomeSeedNote = (note: Note) => (
  LEGACY_WELCOME_NOTE_IDS.has(note.id) ||
  (note.tags?.includes('welcome') && /willkommen/i.test(note.title))
)

const refreshSeedGuideNotes = (notes: Note[]) => {
  if (!WELCOME_GUIDE_NOTE) return notes
  return notes.map(note => {
    const seedNote = SEED_README_NOTES_BY_ID.get(note.id) || (isWelcomeSeedNote(note) ? WELCOME_GUIDE_NOTE : undefined)
    const alreadyCurrent = note.content.includes(NEXUS_README_GUIDE_VERSION)
    if (!seedNote || alreadyCurrent || note.dirty) return note
    return {
      ...note,
      title: seedNote.title,
      content: seedNote.content,
      tags: Array.from(new Set([...(note.tags || []), ...seedNote.tags])),
      updated: now(),
      dirty: false,
    }
  })
}

const ensureV6ReadmeNotes = (notes: Note[] | undefined) => {
  const existingNotes = Array.isArray(notes) ? notes : []
  const seen = new Set(existingNotes.map(note => note.id))
  const hasRefreshableLegacyWelcome = existingNotes.some(note => isWelcomeSeedNote(note) && !note.dirty)
  const missingSeedNotes = INITIAL_APP_DATA.notes.filter(note => {
    if (seen.has(note.id)) return false
    if (note.id === 'welcome-v6-release' && hasRefreshableLegacyWelcome) return false
    return true
  })
  const withSeedNotes = missingSeedNotes.length ? [...missingSeedNotes, ...existingNotes] : existingNotes
  return refreshSeedGuideNotes(withSeedNotes)
}

const mergeV6OpenNotes = (openNoteIds: string[] | undefined, notes: Note[]) => {
  const existingOpenIds = Array.isArray(openNoteIds) ? openNoteIds : []
  const noteIds = new Set(notes.map(note => note.id))
  const seedOpenIds = INITIAL_APP_DATA.openNoteIds.filter(id => noteIds.has(id))
  return [
    ...seedOpenIds,
    ...existingOpenIds.filter(id => noteIds.has(id) && !seedOpenIds.includes(id)),
  ]
}

/* ============================================================
   STORE
============================================================ */

export const useApp = create<Store>()(
  persist(
    (set, get) => ({
      /* ================= NOTES ================= */

      notes: INITIAL_APP_DATA.notes,
      openNoteIds: INITIAL_APP_DATA.openNoteIds,
      activeNoteId: INITIAL_APP_DATA.activeNoteId,

      folders: [],
      activities: [],

      logActivity: (type, action, targetName, meta) => set(s => ({
        activities: [{
          id: genId(),
          type,
          action,
          targetName,
          timestamp: now(),
          targetId: meta?.targetId,
          targetView: meta?.targetView,
          workspaceId: meta?.workspaceId ?? null,
        }, ...s.activities].slice(0, 120)
      })),



      addNote: () =>
        set(s => {
          const n: Note = {
            id: genId(),
            title: 'Unbenannt',
            content: '# Unbenannt\n\n',
            tags: [],
            created: now(),
            updated: now(),
            dirty: false
          }
          get().logActivity('note', 'created', n.title, { targetId: n.id, targetView: 'notes' })
          return {
            notes: [n, ...s.notes],
            openNoteIds: [n.id, ...s.openNoteIds],
            activeNoteId: n.id
          }
        }),

      updateNote: (id, p) =>
        set(s => {
          const idx = s.notes.findIndex(n => n.id === id)
          if (idx === -1) return s
          const current = s.notes[idx]
          const next = { ...current, ...p, updated: now(), dirty: true }
          const notes = s.notes.slice()
          notes[idx] = next
          return { notes }
        }),

      delNote: id =>
        set(s => {
          const open = s.openNoteIds.filter(n => n !== id)
          return {
            notes: s.notes.filter(n => n.id !== id),
            openNoteIds: open,
            activeNoteId:
              s.activeNoteId === id ? open[0] ?? null : s.activeNoteId
          }
        }),

      setNote: id => set({ activeNoteId: id }),

      openNote: id =>
        set(s => ({
          openNoteIds: s.openNoteIds.includes(id)
            ? s.openNoteIds
            : [...s.openNoteIds, id],
          activeNoteId: id
        })),

      closeNote: id =>
        set(s => {
          const open = s.openNoteIds.filter(n => n !== id)
          return {
            openNoteIds: open,
            activeNoteId:
              s.activeNoteId === id ? open[0] ?? null : s.activeNoteId
          }
        }),

      saveNote: id =>
        set(s => {
          const idx = s.notes.findIndex(n => n.id === id)
          if (idx === -1) return s
          const current = s.notes[idx]
          const notes = s.notes.slice()
          notes[idx] = { ...current, dirty: false, updated: now() }
          return { notes }
        }),

      safeCloseNote: id => {
        const note = get().notes.find(n => n.id === id)
        if (!note) return
        if (note.dirty && !confirm('Unsaved changes. Close anyway?')) return
        get().closeNote(id)
      },

      /* ================= CODE ================= */

      codes: INITIAL_APP_DATA.codes,
      openCodeIds: INITIAL_APP_DATA.openCodeIds,
      activeCodeId: INITIAL_APP_DATA.activeCodeId,

      addCode: (name = 'untitled.txt', lang = 'plaintext', draft) => {
        const file: CodeFile = {
          id: genId(),
          name,
          lang,
          content: draft?.content ?? '',
          dirty: false,
          created: now(),
          updated: now(),
          lastSaved: now()
        }

        get().logActivity('code', 'created', file.name, { targetId: file.id, targetView: 'code' })
        set(s => ({
          codes: [file, ...s.codes],
          openCodeIds: draft?.background ? s.openCodeIds : [file.id, ...s.openCodeIds],
          activeCodeId: draft?.background ? s.activeCodeId : file.id
        }))

        return file
      },

      updateCode: (id, p) =>
        set(s => {
          const idx = s.codes.findIndex(c => c.id === id)
          if (idx === -1) return s
          const current = s.codes[idx]
          const codes = s.codes.slice()
          codes[idx] = {
            ...current,
            ...p,
            updated: now(),
            dirty:
              Object.prototype.hasOwnProperty.call(p, 'dirty')
                ? p.dirty!
                : true
          }
          return { codes }
        }),

      delCode: id =>
        set(s => {
          const open = s.openCodeIds.filter(c => c !== id)
          return {
            codes: s.codes.filter(c => c.id !== id),
            openCodeIds: open,
            activeCodeId:
              s.activeCodeId === id ? open[0] ?? null : s.activeCodeId
          }
        }),

      setCode: id => set({ activeCodeId: id }),

      openCode: id =>
        set(s => ({
          openCodeIds: s.openCodeIds.includes(id)
            ? s.openCodeIds
            : [...s.openCodeIds, id],
          activeCodeId: id
        })),

      closeCode: id =>
        set(s => {
          const open = s.openCodeIds.filter(c => c !== id)
          return {
            openCodeIds: open,
            activeCodeId:
              s.activeCodeId === id ? open[0] ?? null : s.activeCodeId
          }
        }),

      saveCode: id =>
        set(s => {
          const idx = s.codes.findIndex(c => c.id === id)
          if (idx === -1) return s
          const current = s.codes[idx]
          const codes = s.codes.slice()
          codes[idx] = { ...current, dirty: false, lastSaved: now() }
          return { codes }
        }),

      safeCloseCode: id => {
        const file = get().codes.find(c => c.id === id)
        if (!file) return
        if (file.dirty && !confirm('Unsaved changes. Close anyway?')) return
        get().closeCode(id)
      },

      /* ================= TASKS ================= */

      tasks: INITIAL_APP_DATA.tasks,

      addTask: (title, status, desc = '', priority = 'mid') => {
        const t: Task = {
          id: genId(),
          title,
          desc,
          status,
          priority,
          tags: [],
          subtasks: [],
          blocked: false,
          dependsOnTaskIds: [],
          created: now(),
          updated: now()
        }
        get().logActivity('task', 'created', t.title, { targetId: t.id, targetView: 'tasks' })
        set(s => ({
          tasks: [t, ...s.tasks]
        }))
        return t
      },

      updateTask: (id, p) =>
        set(s => ({
          tasks: s.tasks.map(t =>
            t.id === id ? { ...t, ...p, updated: now() } : t
          )
        })),

      changeTasks: (ids, patch) => set(s => {
        const updated = now()
        return { tasks: patch
          ? s.tasks.map(task => ids.has(task.id) ? { ...task, ...patch(task), updated } : task)
          : s.tasks.filter(task => !ids.has(task.id)) }
      }),

      delTask: id =>
        set(s => ({
          tasks: s.tasks.filter(t => t.id !== id)
        })),

      moveTask: (id, status) => {
        const current = get().tasks.find((task) => task.id === id)
        if (current && current.status !== status) {
          get().logActivity('task', `status:${current.status}->${status}`, current.title, {
            targetId: current.id,
            targetView: 'tasks',
          })
        }
        set(s => ({
          tasks: s.tasks.map(t =>
            t.id === id ? { ...t, status, updated: now() } : t
          )
        }))
      },

      addSubtask: (taskId, title) =>
        set(s => ({
          tasks: s.tasks.map(t =>
            t.id === taskId
              ? {
                ...t,
                subtasks: [
                  ...t.subtasks,
                  { id: genId(), title, done: false }
                ]
              }
              : t
          )
        })),

      toggleSubtask: (taskId, subtaskId) =>
        set(s => ({
          tasks: s.tasks.map(t =>
            t.id === taskId
              ? {
                ...t,
                subtasks: t.subtasks.map(st =>
                  st.id === subtaskId
                    ? { ...st, done: !st.done }
                    : st
                )
              }
              : t
          )
        })),

      /* ================= REMINDERS ================= */

      reminders: INITIAL_APP_DATA.reminders,

      addRem: r => {
        const reminder: Reminder = { ...r, id: genId(), done: false }
        get().logActivity('reminder', 'created', reminder.title, { targetId: reminder.id, targetView: 'reminders' })
        set(s => ({
          reminders: [
            ...s.reminders,
            reminder,
          ]
        }))
        return reminder
      },

      delRem: id =>
        set(s => ({
          reminders: s.reminders.filter(r => r.id !== id)
        })),

      doneRem: async id => {
        const reminder = get().reminders.find(item => item.id === id)
        const result = await executeReminderCommand('main', {kind:'complete',id})
        if (result.ok && reminder) get().logActivity('reminder', reminder.repeat === 'none' ? 'completed' : 'occurrence-completed', reminder.title, {targetId:id,targetView:'reminders'})
        return result
      },

      snoozeRem: (id, minutes) => executeReminderCommand('main', {kind:'snooze',id,minutes}),

      updateReminder: (id, p) =>
        set(s => ({
          reminders: s.reminders.map(r =>
            r.id === id ? { ...r, ...p } : r
          )
        })),

      /* ================= FOLDERS ================= */

      addFolder: (name, parentId = null) => set(s => ({
        folders: [{ id: genId(), name, parentId, created: now() }, ...s.folders]
      })),

      updateFolder: (id, p) => set(s => ({
        folders: s.folders.map(f => f.id === id ? { ...f, ...p } : f)
      })),

      delFolder: id => set(s => {
        // When deleting a folder, we dissociating files (move to root) 
        // Or we could delete them? Moving to root is safer.
        return {
          folders: s.folders.filter(f => f.id !== id),
          notes: s.notes.map(n => n.folderId === id ? { ...n, folderId: null } : n),
          codes: s.codes.map(c => c.folderId === id ? { ...c, folderId: null } : c),
          tasks: s.tasks.map(t => t.folderId === id ? { ...t, folderId: null } : t),
          reminders: s.reminders.map(r => r.folderId === id ? { ...r, folderId: null } : r)
        }
      }),

      /* ================= DERIVED ================= */

      getLinkedTask: remId => {
        const rem = get().reminders.find(r => r.id === remId)
        if (!rem?.linkedTaskId) return null
        return (
          get().tasks.find(t => t.id === rem.linkedTaskId) ??
          null
        )
      },

      getActiveCode: () =>
        get().codes.find(c => c.id === get().activeCodeId),

      hasUnsavedChanges: () =>
        get().notes.some(n => n.dirty) ||
        get().codes.some(c => c.dirty)
    }),
    {
      name: workspaceStorageKey('nx-app-v3'),
      storage: createIndexedDbStorage<Store>({
        dbName: workspaceStorageKey('nexus-main-state-v1'),
        storeName: 'persist',
        debounceMs: 3_600,
        shareHydration: true,
        deferEncoding: true,
        idleTimeoutMs: 1_800,
        flushBudgetMs: 12,
        segmentStateKeys: [
          'notes',
          'openNoteIds',
          'activeNoteId',
          'codes',
          'openCodeIds',
          'activeCodeId',
          'tasks',
          'reminders',
          'folders',
          'activities',
        ],
      }),
      partialize: (state) => ({
        notes: state.notes,
        openNoteIds: state.openNoteIds,
        activeNoteId: state.activeNoteId,
        codes: state.codes,
        openCodeIds: state.openCodeIds,
        activeCodeId: state.activeCodeId,
        tasks: state.tasks,
        reminders: state.reminders,
        folders: state.folders,
        activities: state.activities,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<Store> | undefined) ?? {}
        // Saved collections are authoritative, including imported seed IDs and emptiness.
        // Help is seeded on first boot only; hydration must not rewrite customer content.
        const hasSavedNotes = Array.isArray(persisted.notes)
        const notes = hasSavedNotes ? persisted.notes! : ensureV6ReadmeNotes(currentState.notes)
        const noteIds = new Set(notes.map(note => note.id))
        const openNoteIds = hasSavedNotes
          ? [...new Set((persisted.openNoteIds ?? []).filter(id => noteIds.has(id)))]
          : mergeV6OpenNotes(currentState.openNoteIds, notes)
        const activeNoteId = persisted.activeNoteId && notes.some(note => note.id === persisted.activeNoteId)
          ? persisted.activeNoteId
          : openNoteIds[0] ?? notes[0]?.id ?? null

        return {
          ...currentState,
          ...persisted,
          notes,
          openNoteIds,
          activeNoteId,
        }
      },
    }
  )
)
