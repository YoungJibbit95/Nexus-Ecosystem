import { flushSync } from 'react-dom'
import { displayTitle } from '../lib/displayTitle'
import { loadMobileFont } from '../app/mobileFonts'
import React, { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  AlarmClock, Bold, BookOpen, Check, CheckSquare2, ChevronDown, ChevronRight, Code2, Columns2,
  Copy, Download, Ellipsis, Eye, FileUp, FileText, ListPlus, Focus, Heading2, Italic, Link2, List, ListChecks,
  ListOrdered, ListTree, Maximize2, Minus, Network, NotebookTabs, Pencil, Pin, PinOff, Plus, Quote, Redo2, Save,
  Settings2, Share, Smile, Sparkles, Strikethrough, Table, Tags, Trash2, Undo2, X,
} from 'lucide-react'
import { getApplicationCapture, openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { draftRegistry } from '@nexus/core/storage/draftRegistry'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { useEntityNavigationTarget } from '@nexus/core/planning/entityNavigation'
import { isViewCommandScopeActive, useActiveViewCommandScope } from '../app/ViewCommandScope'
import { NOTES_UI_STATE_STORAGE_KEY as legacyNotesKey } from '../app/privacyMigrations.js'
import { scopedKey } from '../app/mobileWorkspace'
import { MobileSheet } from '../components/mobile/MobileViewContract'
import { useApp, type Note } from '../store/appStore'
import { planningStore } from '../store/planningStore'
import { useCanvas } from '../store/canvasStore'
import { useTheme } from '../store/themeStore'
import { MobileContextUsage } from './product/MobileContext'
import { NavigationNotice, type Navigate } from './product/MobileProductParts'
import { useNotesAnalysis } from './notes/useNotesAnalysis'
import { NotesSidebarPanels, type NoteOrder } from './notes/NotesSidebarPanels'
import { NotesSettingsModal } from './notes/NotesSettingsModal'
import { BlockEditor, NotesDocument } from './notes/NotesDocument'
import { MagicBuilder } from './notes/MagicBuilder'
import { NoteContents } from './notes/NoteContents'
import { noteTitleKey } from './notes/noteLibrary'
import { type NoteBlock } from './notes/documentBlocks'
import { insertText, localDateTime, reminderInstant, type Selection } from './notes/noteEditing'
import { useNoteDraft } from './notes/useNoteDraft'
import './notes/mobileNotes.css'
import './notes/noteMenus.css'

const EmojiPicker = lazy(() => import('./notes/NotesEmojiPicker'))
const sheetNames = {
  library: 'Notizen', quick: 'Zu Notiz springen', menu: 'Notizaktionen', settings: 'Editor einstellen',
  format: 'Formatieren', insert: 'Einfügen', magic: 'Magic einfügen', emoji: 'Emoji auswählen', context: 'Inhalt und Verknüpfungen',
  link: 'Notiz verlinken', tags: 'Tags bearbeiten', block: 'Abschnitt bearbeiten', delete: 'Notiz löschen?',
  reminder: 'Erinnerung planen', missing: 'Verknüpfte Notiz fehlt',
}
type Sheet = keyof typeof sheetNames
type Mode = 'edit' | 'split' | 'preview'
type Preferences = { mode: Mode; sortBy: NoteOrder; tagFilter: string | null; focusMode: boolean }

const NOTES_UI_STATE_STORAGE_KEY = scopedKey(legacyNotesKey)
function readPreferences(): Preferences {
  const defaults: Preferences = { mode: 'edit', sortBy: 'updated', tagFilter: null, focusMode: false }
  try {
    const parsed = JSON.parse(window.localStorage.getItem(NOTES_UI_STATE_STORAGE_KEY) || '{}')
    if (['edit', 'split', 'preview'].includes(parsed.mode)) defaults.mode = parsed.mode
    if (['title', 'created', 'updated'].includes(parsed.sortBy)) defaults.sortBy = parsed.sortBy
    if (typeof parsed.tagFilter === 'string') defaults.tagFilter = parsed.tagFilter
    if (typeof parsed.focusMode === 'boolean') defaults.focusMode = parsed.focusMode
  } catch { /* Invalid preferences do not prevent opening a note. */ }
  return defaults
}

export function NotesView({ setView }: { setView?: Navigate } = {}) {
  const generation = useSyncExternalStore(draftRegistry.subscribe, draftRegistry.getGeneration)
  const notes = useApp(store => store.notes)
  const activeId = useApp(store => store.activeNoteId)
  const note = notes.find(entry => entry.id === activeId) || notes[0]
  const [preferences, setPreferences] = useState(readPreferences)
  const { mode, sortBy, tagFilter, focusMode } = preferences
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    const payload = {
      mode,
      sortBy,
      tagFilter,
      focusMode,
    }
    try {
      window.localStorage.setItem(NOTES_UI_STATE_STORAGE_KEY, JSON.stringify(payload))
    } catch { /* Session-only when storage is disabled. */ }
  }, [mode, sortBy, tagFilter, focusMode])
  useEffect(() => { setSearchQuery('') }, [generation])

  return <NoteWorkspace key={generation + ':' + (note?.id || '')} {...{
    preferences, generation, note, notes, searchQuery, setSearchQuery, setView,
  }} changePreferences={patch => setPreferences(previous => ({ ...previous, ...patch }))} />
}

type WorkspaceProps = {
  preferences: Preferences
  changePreferences: (patch: Partial<Preferences>) => void
  generation: number
  note?: Note
  notes: Note[]
  searchQuery: string
  setSearchQuery: (query: string) => void
  setView: Navigate
}

function NoteWorkspace({ preferences, changePreferences, generation, note, notes, searchQuery, setSearchQuery, setView }: WorkspaceProps) {
  const { mode, focusMode, tagFilter, sortBy } = preferences
  const scope = useActiveViewCommandScope()
  const t = useTheme()
  const draft = useNoteDraft(note, generation, scope)
  const deferred = useDeferredValue(draft.text)
  const analysis = useNotesAnalysis(deferred, 4000)
  const titleRef = useRef<HTMLInputElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const preview = useRef<HTMLElement>(null)
  const lineNumbers = useRef<HTMLPreElement>(null)
  const importInput = useRef<HTMLInputElement>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [block, setBlock] = useState<NoteBlock | null>(null)
  const [missingTitle, setMissingTitle] = useState('')
  const [tag, setTag] = useState('')
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerTag, setPickerTag] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [when, setWhen] = useState('')
  const [repeat, setRepeat] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none')
  const [ratio, setRatio] = useState(50)
  const [blockTools, setBlockTools] = useState(false)
  const selection = useRef<(Selection & { source: string }) | null>(null)
  const { updateNote, addNote, delNote, openNote, addRem } = useApp.getState()
  const visibleMode = !note ? 'edit' : mode
  const focal = note && focusMode
  const setMode = (mode: Mode) => changePreferences({ mode })
  const close = () => { setSheet(null); setBlock(null) }
  const contextMessage = useEntityNavigationTarget('mobile', 'note', useCallback(ref => {
    if (ref.kind !== 'note') return false
    if (useApp.getState().notes.filter(item => item.id === ref.id).length !== 1) {
      setMessage('Verknüpfte Notiz fehlt oder ist mehrdeutig.')
      return true
    }
    setSheet(null)
    openNote(ref.id)
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.nn-workspace[data-active="true"] .nn-title')?.focus())
    return true
  }, [openNote]), scope)

  useEffect(() => { if (!scope) setSheet(null) }, [scope])
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 4800)
    return () => window.clearTimeout(timer)
  }, [message])

  function show(next: Sheet) {
    if (!isViewCommandScopeActive(scope)) return
    const area = editor.current
    if (!sheet) selection.current = area && { start: area.selectionStart, end: area.selectionEnd, source: draft.current() }
    if (next === 'link' || next === 'quick') { setPickerQuery(''); setPickerTag(null) }
    if (next === 'reminder') setWhen(localDateTime(new Date(Date.now() + 3600000)))
    if (['library', 'quick', 'context', 'link'].includes(next)) draft.flush()
    setSheet(next)
  }

  useEffect(() => {
    function keyDown(event: KeyboardEvent) {
      if (!isViewCommandScopeActive(scope) || getApplicationCapture('mobile') || event.defaultPrevented || sheet || event.isComposing) return
      if (event.key === 'Escape' && focal) { changePreferences({ focusMode: false }); return }
      if (!event.ctrlKey && !event.metaKey) return
      const key = event.key.toLowerCase()
      if (key === 'p') show('quick')
      else if (key === 's' && note) void draft.save()
      else if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true]')) return
      else if (key === 'f') show('library')
      else if (key === '1') setMode('edit')
      else if (key === '2') setMode('split')
      else if (key === '3') setMode('preview')
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keyDown)
    return () => window.removeEventListener('keydown', keyDown)
  })

  function select(id: string) {
    draft.flush()
    close()
    openNote(id)
  }

  function create(title?: string) {
    if (!isViewCommandScopeActive(scope) || getApplicationCapture('mobile')) return
    draft.flush()
    close()
    openApplicationCapture('mobile', 'note', undefined, title)
  }

  async function importMarkdown(file?: File) {
    if (!file) return
    try {
      const text = await file.text()
      if (generation !== draftRegistry.getGeneration() || !isViewCommandScopeActive(scope)) return
      const title = text.match(/^#\s+(.+?)\s*$/m)?.[1]?.trim() || file.name.replace(/\.md$/i, '')
      draft.flush()
      close()
      addNote()
      const id = useApp.getState().activeNoteId
      if (!id) return
      updateNote(id, { title: title.trim() || 'Unbenannt', content: text, tags: ['imported'] })
      useApp.getState().saveNote(id)
      changePreferences({ mode: 'preview', focusMode: false, tagFilter: null })
      setSearchQuery('')
    } catch { close(); setMessage('Die Datei konnte nicht gelesen werden.') }
  }

  async function share() {
    if (!note) return
    try {
      await navigator.share({ title: note.title, text: draft.current() })
      close()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      close()
      setMessage('Teilen ist auf diesem Gerät nicht verfügbar.')
    }
  }

  function download() {
    if (!note) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([draft.current()], { type: 'text/markdown;charset=utf-8' }))
    link.download = (note.title.trim() || 'Notiz').replace(/[\\/:*?"<>|]/g, '_') + '.md'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1500)
    close()
  }

  function insert(prefix: string, suffix = '', placeholder = '', asBlock = false, literal = false, keepSelection = false) {
    const source = draft.current()
    const area = editor.current
    if (sheet && selection.current && selection.current.source !== source) {
      close()
      setMessage('Die Notiz hat sich geändert. Bitte wähle die Einfügestelle erneut.')
      return
    }
    const remembered = sheet && selection.current
    const selected = remembered || { start: area?.selectionStart ?? source.length, end: area?.selectionEnd ?? source.length }
    const range = keepSelection ? { start: selected.end, end: selected.end } : selected
    const result = insertText(source, range, prefix, suffix, placeholder, asBlock, literal)
    close()
    selection.current = null
    draft.change(result.text)
    if (!area && !asBlock && !literal) setMode('edit')
    requestAnimationFrame(() => {
      const target = editor.current
      if (target) { target.focus(); target.setSelectionRange(result.start, result.end) }
      else if (preview.current) preview.current.scrollTop = preview.current.scrollHeight
    })
  }

  function keyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    const key = event.key.toLowerCase()
    if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      insert(' '.repeat(t.editor.tabSize))
      return
    }
    if (!event.ctrlKey && !event.metaKey) return
    if (key === 'b') insert('**', '**', 'fett')
    else if (key === 'i') insert('*', '*', 'kursiv')
    else if (key === 'k') insert('[', '](url)', 'Link-Text')
    else if (key === 'z' && !event.shiftKey) draft.undo()
    else if (key === 'y' || key === 'z') draft.redo()
    else return
    event.preventDefault()
  }

  function jump(index: number) {
    close()
    requestAnimationFrame(() => {
      const article = preview.current
      const block = article?.querySelector('[data-source-start="' + index + '"]')
      if (block && article) article.scrollTop += block.getBoundingClientRect().top - article.getBoundingClientRect().top
      const area = editor.current
      if (area) {
        area.focus()
        area.setSelectionRange(index, index)
        const line = draft.text.slice(0, index).split('\n').length
        area.scrollTop = Math.max(0, (line - 3) * Math.max(16, t.notes.fontSize) * t.notes.lineHeight)
      }
    })
  }

  function openLink(title: string) {
    // Match the knowledge graph's title normalization, but ask the reader
    // to choose between duplicates instead of opening the first match.
    const key = noteTitleKey(title)
    const target = notes.filter(item => noteTitleKey(item.title) === key)
    if (target.length === 1) select(target[0].id)
    else if (target.length > 1) { changePreferences({ tagFilter: null }); setSearchQuery(title); show('library') }
    else { setMissingTitle(title); show('missing') }
  }
  async function task() {
    if (!note) return
    draft.flush()
    close()
    try {
      const result = await planningStore.promoteEntity({ kind: 'note', id: note.id })
      setMessage(result.ok === true ? 'Notiz und Aufgabe sind verknüpft.' : result.message)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Aufgabe konnte nicht angelegt werden.') }
  }
  function canvas() {
    if (!note) return
    draft.flush()
    const store = useCanvas.getState()
    const title = note.title || 'Notiz'
    store.addCanvas(title + ' Canvas')
    const created = useCanvas.getState().getActiveCanvas()
    if (!created || created.id === store.activeCanvasId) return
    for (const type of ['note', 'markdown'] as const) {
      const previous = new Set(useCanvas.getState().getActiveCanvas()?.nodes.map(node => node.id))
      store.addNode(type, type === 'note' ? 140 : 560, 120)
      const node = useCanvas.getState().getActiveCanvas()?.nodes.find(node => !previous.has(node.id))
      if (node) store.updateNode(node.id, { title: type === 'note' ? title : 'Kontext: ' + title, linkedNoteId: note.id,
        content: type === 'note' ? draft.text.slice(0, 1200) : draft.text })
    }
    close()
    setView?.('canvas')
  }

  const fontSize = Math.max(16, t.notes.fontSize)
  useEffect(() => loadMobileFont(t.notes.fontFamily), [t.notes.fontFamily])
  const editorStyle = { fontFamily: t.notes.fontFamily === 'system-ui' ? 'system-ui' : '"' + t.notes.fontFamily + '", ui-monospace, monospace',
    fontSize, lineHeight: t.notes.lineHeight, tabSize: t.editor.tabSize }
  const library = sheet === 'library' || sheet === 'quick' || sheet === 'link'
  const linking = sheet === 'link'
  const status = draft.failure ? draft.status || 'Speichern fehlgeschlagen. Bitte erneut versuchen.' : message
  const timestamp = note?.updated
  const updated = useMemo(() => timestamp == null ? '' : new Date(timestamp).toLocaleString('de-DE', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }), [timestamp])
  const saveState = draft.failure ? 'failed' : draft.dirty ? 'changed' : draft.status ? 'feedback' : 'idle'
  const saveLabel = draft.failure ? 'Erneut versuchen' : draft.dirty ? 'Speichern' : draft.status || updated

  function switchMode(next: Mode) {
    // Stay in the tap gesture so iOS can open the keyboard when switching to Markdown.
    flushSync(() => { close(); setMode(next) })
    if (next === 'preview') preview.current?.focus({ preventScroll: true })
    else editor.current?.focus({ preventScroll: true })
  }

  const pickImport = () => { close(); importInput.current?.click() }

  return <div className="nn-workspace nx-mobile-view-screen" data-active={scope} data-mode={visibleMode} data-block-tools={blockTools && !focal}>
    <input ref={importInput} type="file" accept=".md,.markdown,text/markdown" hidden onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      void importMarkdown(file)
    }} />
    <NavigationNotice message={contextMessage} />
    <header className="nn-bar" data-focus={Boolean(focal)}>
      {!focal && (note ? <button className="ny-notes-list" aria-label="Zu Notiz springen" aria-haspopup="dialog"
        aria-keyshortcuts="Meta+P Control+P" aria-description={'Notiz wechseln. Aktuell ' + displayTitle(note.title)} onClick={() => show('quick')}>
        <span>Notizen <ChevronDown size={16} aria-hidden /></span><small>Wechseln</small>
      </button> : <strong>Notizen</strong>)}
      <div className="nn-tools" role="group" aria-label="Notizansicht">
        {!focal && <button className="nn-notebook" aria-label="Notizenliste öffnen" aria-description="Bibliothek durchsuchen, sortieren und filtern"
          aria-haspopup="dialog" onClick={() => show('library')}><NotebookTabs size={20} aria-hidden /><span>Bibliothek</span></button>}
        {note && <>
          <button className="nn-view" aria-label={mode === 'edit' ? 'Dokument anzeigen' : 'Markdown bearbeiten'}
            title={mode === 'edit' ? 'Dokument anzeigen' : 'Markdown bearbeiten'}
            onClick={() => switchMode(mode === 'edit' ? 'preview' : 'edit')}>
            {mode === 'edit' ? <Eye size={20} /> : <Pencil size={19} />}
          </button>
          {focal ? <button aria-label="Fokus beenden" onClick={() => changePreferences({ focusMode: false })}><Maximize2 size={19} /></button>
            : <button aria-label="Notizaktionen" aria-haspopup="dialog" onClick={() => show('menu')}><Ellipsis size={22} /></button>}
        </>}
      </div>
      {!focal && <button className="ny-plus" aria-label="Notiz erstellen" aria-haspopup="dialog" onClick={() => create()}><Plus size={23}/></button>}
    </header>
    {note && <div className="ny-document" role="group" aria-label={'Aktuelle Notiz · ' + (mode === 'edit' ? 'Markdown' : mode === 'split' ? 'Geteilte Ansicht' : 'Dokument')}>
      <input ref={titleRef} className="nn-title" aria-label="Notiztitel" placeholder="Titel …" value={note.title}
          onChange={event => updateNote(note.id, { title: event.target.value })}
          onKeyDown={event => { if (!event.nativeEvent.isComposing && event.key === 'Enter') switchMode('edit') }} />
      {!focal && <div className="nn-meta">
        <button aria-label={draft.failure ? 'Erneut versuchen' : draft.dirty ? 'Änderungen speichern' : 'Speichern'}
          aria-keyshortcuts="Meta+S Control+S" className="ny-save" data-state={saveState}
          title={'Zuletzt bearbeitet · ' + updated} onClick={() => void draft.save()}>
          {draft.dirty || draft.failure ? <Save size={17} /> : <Check size={17} />}
          <span>{saveLabel}</span>
        </button>
        {!!note.tags.length && <button className="ny-note-tags" aria-haspopup="dialog"
          aria-label={'Tags bearbeiten · ' + note.tags.join(', ')} onClick={() => show('tags')}>
          <Tags size={16} aria-hidden />
          <span>{note.tags[0]}</span>{note.tags.length > 1 && <small>+{note.tags.length - 1}</small>}
          <small className="nn-tag-count">{note.tags.length}</small>
        </button>}
        <button aria-label="Inhalt und Verknüpfungen" className="nn-open-contents" aria-haspopup="dialog" onClick={() => show('context')}>
          <ListTree size={18} aria-hidden /><span>Inhalt</span>
        </button>
      </div>}
    </div>}
    {!focal && note && <MobileContextUsage hideEmpty target={{ kind: 'note', id: note.id }} navigate={setView} />}
    {!draft.failure && <span className="sr-only" role="status">{!draft.dirty && draft.status}</span>}
    {status && <div role={draft.failure ? 'alert' : 'status'} className="nn-status">{status}</div>}
    {!note ? <div className="nn-empty">
      <FileText size={38} /><h2>Deine erste Notiz</h2>
      <button className="nn-accent" onClick={() => create()}><Plus size={19} />Neue Notiz</button>
      <button onClick={pickImport}><FileUp size={18} />Markdown importieren</button>
    </div> : <>
      <div className="nn-panes" style={{ '--nn-ratio': ratio + '%' } as React.CSSProperties}>
        {mode !== 'preview' && <div className="nn-editor" style={editorStyle}>
          {t.editor.lineNumbers && !t.editor.wordWrap && <div className="nn-gutter" aria-hidden>
            <pre ref={lineNumbers}>{analysis.lineNumbersText}</pre>
          </div>}
          <textarea aria-label="Markdown-Editor" ref={editor} value={draft.text} style={editorStyle}
            wrap={t.editor.wordWrap ? 'soft' : 'off'} placeholder="Notiz schreiben …" onKeyDown={keyDown}
            onChange={event => draft.change(event.target.value, true)} onBlur={draft.flush}
            onScroll={event => { if (lineNumbers.current) lineNumbers.current.style.transform = 'translateY(-' + event.currentTarget.scrollTop + 'px)' }} />
        </div>}
        {mode !== 'edit' && <article tabIndex={-1} className="nn-doc" aria-label="Notizinhalt" ref={preview} style={{ fontSize, lineHeight: t.notes.lineHeight }}>
          <NotesDocument source={mode === 'split' ? deferred : draft.text} accent={t.accent} noteId={note.id}
            onEdit={next => { setBlock(next); show('block') }} current={draft.current}
            onChange={draft.change} onOpenLink={openLink} navigate={setView} />
          <button className="nn-add" onClick={() => {
            const end = draft.text.length
            setBlock({ source: draft.text, range: { start: end, end }, label: 'Absatz' })
            show('block')
          }}><Plus size={18} />{draft.text ? 'Absatz hinzufügen' : 'Notiz schreiben'}</button>
        </article>}
      </div>
      {!focal && <div className="nn-dock" role="group" aria-label="Notizwerkzeuge">
        <button aria-label="Formatieren" className="nn-open-format" aria-haspopup="dialog" onClick={() => show('format')}>
          <span className="nn-aa" aria-hidden>Aa</span><span>Format</span>
        </button>
        <button aria-label="Einfügen" className="nn-open-insert" aria-haspopup="dialog" onClick={() => show('insert')}>
          <ListPlus size={21} aria-hidden /><span>Einfügen</span>
        </button>
        <button aria-label="Magic einfügen" className="nn-open-magic" aria-haspopup="dialog" onClick={() => show('magic')}>
          <Sparkles size={19} aria-hidden /><span>Magic</span>
        </button>
        <div className="nn-history" role="group" aria-label="Änderungsverlauf">
          <button aria-label="Rückgängig" aria-keyshortcuts="Meta+Z Control+Z" disabled={!draft.canUndo} onMouseDown={event => event.preventDefault()} onClick={draft.undo}><Undo2 size={20} /></button>
          <button aria-label="Wiederholen" aria-keyshortcuts="Meta+Shift+Z Control+Y" disabled={!draft.canRedo} onMouseDown={event => event.preventDefault()} onClick={draft.redo}><Redo2 size={20} /></button>
        </div>
      </div>}
    </>}

    <MobileSheet key={sheet || 'closed'} open={!!sheet} onClose={close}
      title={sheet === 'block' && block ? block.label + ' bearbeiten' : sheet ? sheetNames[sheet] : ''}
      mode={library && sheet !== 'quick' ? 'fullscreen' : 'bottom'} maxHeight={sheet === 'magic' || sheet === 'context' ? '94dvh' : undefined}
      footer={sheet === 'library' && <div className="nn-library-actions">
        <button onClick={pickImport}><FileUp size={18}/>Importieren</button>
        <button onClick={() => create()}><Plus size={19}/>Neue Notiz</button>
      </div>}>
      <div className="nn-sheet">
        {library && <NotesSidebarPanels notes={notes} activeId={note?.id} quick={sheet === 'quick'} linking={linking}
          query={sheet === 'library' ? searchQuery : pickerQuery} onQuery={sheet === 'library' ? setSearchQuery : setPickerQuery}
          tag={sheet === 'library' ? tagFilter : pickerTag} onTag={sheet === 'library' ? next => changePreferences({ tagFilter: next }) : setPickerTag}
          order={sheet === 'quick' ? 'updated' : sortBy} onOrder={order => changePreferences({ sortBy: order })}
          onSelect={target => {
            if (linking) {
              if (!target.title.trim() || /[\]#|\n]/.test(target.title)
                || notes.some(item => item.id !== target.id && noteTitleKey(item.title) === noteTitleKey(target.title))) {
                close()
                setMessage('Für einen Link wird ein eindeutiger Titel ohne #, | oder ] benötigt.')
                return
              }
              insert('[[' + target.title + ']]', '', '', false, true)
            } else select(target.id)
          }} />}
        {sheet === 'settings' && <NotesSettingsModal onClose={close} />}
        {sheet === 'magic' && <MagicBuilder hasSelection={!!selection.current && selection.current.end > selection.current.start}
          onInsert={(snippet, inline, preserve) => insert(snippet, '', '', !inline, true, preserve)} />}
        {sheet === 'emoji' && <Suspense fallback={<p>Emojis werden geladen …</p>}>
          <EmojiPicker onInsert={symbol => insert(symbol, '', '', false, true)} />
        </Suspense>}
        {sheet === 'block' && block && <BlockEditor block={block} onApply={value => {
          if (block.source !== draft.current()) { close(); setMessage('Die Notiz hat sich geändert. Abschnitt erneut öffnen.'); return }
          const appended = block.range.start === block.source.length && block.range.end === block.range.start
          if (appended) {
            const extra = value.slice(block.range.start)
            if (extra) draft.change(insertText(block.source, block.range, extra, '', '', true, true).text)
            requestAnimationFrame(() => { if (preview.current) preview.current.scrollTop = preview.current.scrollHeight })
          } else draft.change(value)
          close()
        }} />}
        {sheet === 'missing' && <>
          <p>Für „{missingTitle}“ gibt es noch keine Notiz.</p>
          <button className="nn-accent" onClick={() => create(missingTitle)}><Plus size={18} />Notiz anlegen</button>
        </>}
        {sheet === 'format' && <>
          <div className="nn-formats">
            {([
              [Heading2, 'Überschrift', '\n## ', '', 'Überschrift'], [Bold, 'Fett', '**', '**', 'fett'],
              [Italic, 'Kursiv', '*', '*', 'kursiv'], [Strikethrough, 'Durchstreichen', '~~', '~~', 'Text'],
              [Code2, 'Code', '\x60', '\x60', 'Code'],
              [Quote, 'Zitat', '\n> ', '', 'Zitat'], [List, 'Liste', '\n- ', '', 'Eintrag'],
              [ListOrdered, 'Nummeriert', '\n1. ', '', 'Eintrag'], [ListChecks, 'Checkliste', '\n- [ ] ', '', 'Aufgabe'],
            ] as const).map(([Icon, label, prefix, suffix, placeholder]) =>
              <button key={label} onClick={() => insert(prefix, suffix, placeholder)}><Icon size={18} />{label}</button>)}
          </div>
        </>}
        {sheet === 'insert' && <>
          <div className="nn-formats">
            <button onClick={() => insert('[', '](url)', 'Text')}><Link2 size={18} />Weblink</button>
            <button onClick={() => show('link')}><Link2 size={17} />Notizlink</button>
            <button onClick={() => show('emoji')}><Smile size={17} />Emoji</button>
            <button onClick={() => insert('| Kopf | Kopf |\n| --- | --- |\n| Zelle | Zelle |', '', '', true)}><Table size={18} />Tabelle</button>
            <button onClick={() => insert('---', '', '', true)}><Minus size={18} />Trennlinie</button>
          </div>
          <h3>Vorlage anfügen</h3>
          <div className="nn-row">
            {([
              ['Tag', '## Tagesfokus\n- [ ] Prioritäten\n- Blocker\n\n## Rückblick\n- Was lief gut?\n- Was verbessern?'],
              ['Meeting', '## Meeting\n- Ziel\n- Teilnehmende\n- Entscheidungen\n- [ ] Nächster Schritt'],
              ['Projekt', '## Projektplan\n- Umfang\n- Meilensteine\n- Risiken\n\n## Aufgaben\n- [ ] '],
            ] as const).map(([label, template]) => <button key={label} onClick={() => {
              selection.current = { source: draft.text, start: draft.text.length, end: draft.text.length }
              insert(template, '', '', true, true)
            }}>{label}</button>)}
          </div>
        </>}
        {note && sheet === 'context' && <NoteContents note={note} notes={notes} source={draft.text}
          cursor={selection.current?.start} jump={jump} openLink={openLink} select={select} navigate={setView}
          createTask={() => void task()} createCanvas={canvas} show={show} />}
        {note && sheet === 'tags' && <>
          <form className="nn-row" onSubmit={event => {
            event.preventDefault()
            const next = tag.trim().replace(/^#/, '')
            if (next && !note.tags.includes(next)) updateNote(note.id, { tags: [...note.tags, next] })
            setTag('')
          }}>
            <input data-initial-focus aria-label="Neuer Tag" value={tag} onChange={event => setTag(event.target.value)} placeholder="Neuer Tag" />
            <button className="nn-accent" disabled={!tag.trim()}><Plus size={16} />Hinzufügen</button>
          </form>
          <div className="nn-tags">{note.tags.map(value => <button key={value} aria-label={'Tag entfernen: ' + value}
            onClick={() => updateNote(note.id, { tags: note.tags.filter(entry => entry !== value) })}>#{value}<X size={15} /></button>)}</div>
        </>}
        {note && sheet === 'reminder' && <form className="nn-fields" onSubmit={event => {
          event.preventDefault()
          const datetime = reminderInstant(when)
          if (!datetime) return
          addRem({ title: note.title || 'Notiz', msg: draft.text.slice(0, 220), datetime, repeat, linkedNoteId: note.id })
          close()
          setMessage('Erinnerung angelegt.')
        }}>
          <label>Zeitpunkt<input required type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} /></label>
          <label>Wiederholung<select value={repeat} onChange={event => setRepeat(event.target.value as typeof repeat)}>
            <option value="none">Einmalig</option><option value="daily">Täglich</option>
            <option value="weekly">Wöchentlich</option><option value="monthly">Monatlich</option>
          </select></label>
          <button className="nn-accent nn-wide"><AlarmClock size={18} />Erinnerung anlegen</button>
        </form>}
        {note && sheet === 'delete' && <>
          <p>„{displayTitle(note.title)}“ dauerhaft löschen? Verweise auf diese Notiz verlieren ihr Ziel.</p>
          <div className="nn-row">
            <button onClick={close}>Abbrechen</button>
            <button className="nn-danger" onClick={() => { close(); delNote(note.id) }}><Trash2 size={16} />Löschen</button>
          </div>
        </>}
        {note && sheet === 'menu' && <>
          <div className="nn-row nn-modes">
            {([['preview', BookOpen, 'Dokument'], ['edit', Code2, 'Markdown'], ['split', Columns2, 'Geteilt']] as const).map(([value, Icon, label]) =>
              <button key={value} aria-pressed={mode === value} onClick={() => switchMode(value)}><Icon size={18} />{label}</button>)}
          </div>
          {mode === 'split' && <label>Editoranteil · {ratio} %
            <input type="range" min={30} max={70} value={ratio} onChange={event => setRatio(Number(event.target.value))} />
          </label>}
          <p>{analysis.words} {analysis.words === 1 ? 'Wort' : 'Wörter'} · {analysis.readMins} Min. Lesezeit · {analysis.chars} Zeichen</p>
          <div className="nn-menu">
            <button onClick={() => { updateNote(note.id, { pinned: !note.pinned }); close() }}>
              {note.pinned ? <PinOff size={18} /> : <Pin size={18} />}{note.pinned ? 'Notiz lösen' : 'Notiz anheften'}
            </button>
            <button onClick={() => show('tags')}><Tags size={18} />Tags bearbeiten <ChevronRight size={17} /></button>
            {mode !== 'edit' && <button aria-pressed={blockTools} onClick={() => { setBlockTools(!blockTools); close() }}>
              <Pencil size={18} />Blockwerkzeuge {blockTools ? 'ausblenden' : 'anzeigen'}
            </button>}
            <button onClick={() => { close(); changePreferences({ focusMode: true }) }}><Focus size={18} />Fokusmodus</button>
            <button onClick={() => show('settings')}><Settings2 size={18} />Editor einstellen <ChevronRight size={17} /></button>
          </div>
          <h3>Mit Notiz verknüpfen</h3>
          <div className="nn-menu">
            <button onClick={() => void task()}><CheckSquare2 size={18} />Aufgabe erstellen</button>
            <button onClick={() => show('reminder')}><AlarmClock size={18} />Erinnerung planen <ChevronRight size={17} /></button>
            <button onClick={canvas}><Network size={18} />Canvas erstellen</button>
          </div>
          <h3>Inhalt</h3>
          <div className="nn-menu">
            <button onClick={async () => {
              const copied = await writeClipboardTextSafely(draft.current())
              close()
              setMessage(copied ? 'Inhalt kopiert.' : 'Zugriff auf die Zwischenablage fehlgeschlagen.')
            }}><Copy size={18} />Inhalt kopieren</button>
            {typeof navigator.share === 'function' && <button onClick={() => void share()}><Share size={18} />Notiz teilen</button>}
            <button onClick={pickImport}><FileUp size={18} />Markdown importieren</button>
            <button onClick={download}><Download size={18} />Markdown exportieren</button>
            <button className="nn-danger" onClick={() => show('delete')}><Trash2 size={18} />Notiz löschen</button>
          </div>
        </>}
      </div>
    </MobileSheet>
  </div>
}
