import React, { memo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronRight, Edit3, Plus, Trash2 } from 'lucide-react'
import type { Components } from 'react-markdown'
import { NexusMarkdown } from '../../components/NexusMarkdown'
import { openProductTarget } from '../../app/useProductNavigation'
import { useApp } from '../../store/appStore'
import { NexusCodeBlock, NexusInlineCode } from './NotesMagicKit'
import { asRange, documentBlocks, toggleMarkdownTask, type NoteBlock } from './documentBlocks'
import { changeColumn, reminderInstant } from './noteEditing'
import { magicLabel } from './magicCatalog'
import {
  moveDocumentBlock, readMagicFence, replaceSource, sourceRange,
} from '../../../../Nexus Main/src/views/notes/notesDocumentSource'
import {
  NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, parseNotesReminderMagic, parseNotesTaskMagic,
  serializeNotesReminderMagic, serializeNotesTaskMagic,
} from '../../../../Nexus Main/src/views/notes/notesMagicPlanning'

const labels = new Map(NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.map(entry => [entry.id, entry.label]))
const plugins = [documentBlocks]
type DocumentProps = {
  source: string
  noteId: string
  accent: string
  onEdit: (block: NoteBlock) => void
  onChange: (source: string) => void
  onOpenLink: (title: string) => void
  current: () => string
  navigate?: (view: string) => void
}

function PlanningBlock({ language, body, noteId, navigate, commit, valid }: {
  language: string; body: string; noteId: string; navigate: DocumentProps['navigate']
  commit: (body: string) => void; valid: () => boolean
}) {
  const task = language === 'nexus-task' ? parseNotesTaskMagic(body) : undefined
  const reminder = task ? undefined : parseNotesReminderMagic(body)
  const kind = task ? 'task' : 'reminder'
  const id = task ? task.linkedTaskId : reminder?.linkedReminderId
  const target = useApp(store => id ? (task ? store.tasks.find(item => item.id === id) : store.reminders.find(item => item.id === id)) : undefined)
  const [error, setError] = useState('')
  const title = task ? task.title : reminder!.title
  const label = task ? 'Aufgabe' : 'Erinnerung'
  function create() {
    if (!valid() || id) return
    const store = useApp.getState()
    if (task) {
      const previous = new Set(store.tasks.map(item => item.id))
      store.addTask(task.title, task.status, task.desc, task.priority)
      const created = useApp.getState().tasks.find(item => !previous.has(item.id))
      if (!created) return
      store.updateTask(created.id, { linkedNoteId: noteId, deadline: task.deadline, tags: ['notes'] })
      commit(serializeNotesTaskMagic({ ...task, linkedTaskId: created.id }))
    } else if (reminder) {
      const datetime = reminderInstant(reminder.datetime)
      if (!datetime) { setError('Bitte zuerst einen gültigen Zeitpunkt im Block eintragen.'); return }
      const previous = new Set(store.reminders.map(item => item.id))
      store.addRem({ title, msg: reminder.msg, repeat: reminder.repeat, datetime, linkedNoteId: noteId, linkedTaskId: reminder.linkedTaskId })
      const created = useApp.getState().reminders.find(item => !previous.has(item.id))
      if (!created) return
      commit(serializeNotesReminderMagic({ ...reminder, datetime, linkedReminderId: created.id }))
    }
  }
  return <div className="nn-planning-block">
    <strong>{target?.title || title}</strong>
    <p>{target ? ('status' in target ? target.status : target.done ? 'Erledigt' : new Date(target.datetime).toLocaleString('de-DE'))
      : task ? [task.status, task.priority, task.deadline].filter(Boolean).join(' · ') : reminder!.datetime}</p>
    <p>{task ? task.desc : reminder!.msg}</p>
    {id ? target
      ? <button disabled={!navigate} onClick={() => openProductTarget({ kind, id }, navigate)}>{label} öffnen <ChevronRight size={16} /></button>
      : <small>Die verknüpfte {label} fehlt.</small>
      : <button onClick={create}><Plus size={16} />{label} erstellen</button>}
    {error && <p role="alert">{error}</p>}
  </div>
}

// Opening a menu or autosaving must not rebuild Markdown or close open details.
export function NotesDocument(props: DocumentProps) {
  const actions = useRef(props)
  actions.current = props
  return <ParsedNote source={props.source} noteId={props.noteId} accent={props.accent} actions={actions} />
}

const ParsedNote = memo(function ParsedNote({ source, noteId, accent, actions }: {
  source: string; noteId: string; accent: string; actions: React.RefObject<DocumentProps>
}) {
  function valid() { return actions.current.current() === source }
  const components: Components = {
    section({ node, children }) {
      const range = sourceRange(node)
      if (!range) return <>{children}</>
      const props = node!.properties
      const language = String(props['data-language'] || '')
      const label = labels.get(language) || String(props['data-label'] || 'Abschnitt')
      const block = { source, range, label, language, previous: asRange(props['data-before']), next: asRange(props['data-after']) }
      const open = () => { if (valid()) actions.current.onEdit(block) }
      return <section className="nn-block" data-source-start={range.start}>
        <div onClick={event => {
          if ((event.target as Element).closest('a,button,input,textarea,select,summary') || window.getSelection()?.toString()) return
          open()
        }}>{children}</div>
        <button aria-label={label + ' bearbeiten'} className="nn-block-edit" onClick={open}><Edit3 size={16} /></button>
      </section>
    },
    input({ node, ...props }) {
      const index = Number(node?.properties['data-task-start'])
      if (props.type !== 'checkbox' || !Number.isInteger(index)) return <input {...props} />
      return <button className="nn-check" aria-label="Punkt erledigt" role="checkbox" aria-checked={!!props.checked}
        onClick={() => { if (valid()) actions.current.onChange(toggleMarkdownTask(source, index)) }}><span>{props.checked && <Check size={16} />}</span></button>
    },
    button({ node, children }) {
      const title = String(node?.properties['data-wiki-title'] || '')
      return <button className="nn-wiki" onClick={() => actions.current.onOpenLink(title)}>{children}</button>
    },
    code({ node, className, children }) {
      if (!className?.startsWith('language-')) {
        if (String(children).endsWith('\n')) return <pre><code>{children}</code></pre>
        return <NexusInlineCode accent={accent}>{children}</NexusInlineCode>
      }
      const language = className.slice('language-'.length)
      const range = sourceRange(node)
      const fence = range && readMagicFence(source, range)
      const commit = (body: string) => {
        if (range && fence && valid()) actions.current.onChange(replaceSource(source, range, fence.withBody(body)))
      }
      if (fence && (language === 'nexus-task' || language === 'nexus-reminder')) {
        return <PlanningBlock language={language} noteId={noteId} navigate={actions.current.navigate} body={fence.body} commit={commit} valid={valid} />
      }
      return <NexusCodeBlock className={className} accent={accent} onChange={fence ? commit : undefined}>{children}</NexusCodeBlock>
    },
  }
  return <NexusMarkdown content={source} components={components} rehypePlugins={plugins} />
})

const rows: Record<string, string[]> = {
  'nexus-list': ['Eintrag', 'Detail'], 'nexus-checklist': ['Eintrag', 'Erledigt'],
  'nexus-progress': ['Eintrag', 'Prozent'], 'nexus-timeline': ['Zeitpunkt', 'Ereignis'],
  'nexus-metrics': ['Kennzahl', 'Wert', 'Änderung'], 'nexus-steps': ['Schritt', 'Detail'],
  'nexus-quadrant': ['Bereich', 'Inhalt'], 'nexus-kanban': ['Spalte', 'Aufgabe'],
}
const headers: Record<string, string[]> = {
  'nexus-alert': ['Typ'], 'nexus-card': ['Bild-URL', 'Titel', 'Beschreibung'],
  'nexus-callout': ['Typ', 'Titel'], 'nexus-details': ['Titel'], 'nexus-grid': ['Spalten'],
  'nexus-task': ['Titel', 'Status', 'Priorität', 'Fälligkeit'], 'nexus-reminder': ['Titel', 'Zeitpunkt', 'Wiederholung'],
}
export const choices: Record<string, string[]> = {
  'Erledigt': ['false', 'true'], 'Status': ['todo', 'doing', 'done'], 'Priorität': ['low', 'mid', 'high'],
  'Wiederholung': ['none', 'daily', 'weekly', 'monthly'], 'Typ': ['info', 'success', 'warning', 'error', 'tip'],
}

export function BlockFields({ language, value, onChange }: { language: string; value: string; onChange: (next: string) => void }) {
  const lines = value.split('\n')
  const columns = rows[language] || headers[language]
  if (!columns) return <label>Inhalt<textarea aria-label="Abschnitt bearbeiten" value={value}
    rows={Math.min(12, Math.max(4, lines.length + 2))} onChange={event => onChange(event.target.value)} /></label>
  const table = !!rows[language]
  return <>
    {(table ? lines : lines.slice(0, 1)).map((row, i) => <fieldset key={i}>
      {columns.map((label, j) => {
        const part = row.split('|')[j]?.trimStart() || ''
        const set = (next: string) => onChange(lines.map((current, index) => index === i ? changeColumn(row, j, next) : current).join('\n'))
        return <label key={label}>{label}
          {choices[label] ? <select value={part.trim()} onChange={event => set(event.target.value)}>
            {Array.from(new Set([part.trim(), ...choices[label]])).map(choice => <option key={choice} value={choice}>{magicLabel(choice) || '–'}</option>)}
          </select> : <input value={part} inputMode={['Prozent', 'Spalten'].includes(label) ? 'numeric' : undefined}
            onChange={event => set(event.target.value)} />}
        </label>
      })}
      {table && <button type="button" aria-label={'Zeile ' + (i + 1) + ' entfernen'}
        onClick={() => onChange(lines.filter((_, index) => index !== i).join('\n'))}><Trash2 size={16} />Zeile entfernen</button>}
    </fieldset>)}
    {table ? <button type="button" onClick={() => onChange(value + '\n')}><Plus size={16} />Zeile hinzufügen</button>
      : language !== 'nexus-card' && <label>Text<textarea rows={4} value={lines.slice(1).join('\n')}
        onChange={event => onChange(lines[0] + '\n' + event.target.value)} /></label>}
  </>
}

export function BlockEditor({ block, onApply }: { block: NoteBlock; onApply: (next: string) => void }) {
  const { source, range, previous, next, language = '' } = block
  const fence = language && readMagicFence(source, range)
  const raw = source.slice(range.start, range.end)
  const marker = /^#{1,6}[\t ]+/.exec(raw)?.[0] || ''
  const initial = fence ? fence.body : raw.slice(marker.length)
  const [value, setValue] = useState(initial)
  const changed = initial !== value
  const submit = () => onApply(replaceSource(source, range, fence ? fence.withBody(value) : marker + value))
  return <form className="nn-fields" onSubmit={event => { event.preventDefault(); submit() }}>
    <BlockFields language={language} value={value} onChange={setValue} />
    {(previous || next) && <div className="nn-row">
      <button type="button" disabled={!previous || changed} onClick={() => onApply(moveDocumentBlock(source, range, previous!))}><ArrowUp size={16} />Nach oben</button>
      <button type="button" disabled={!next || changed} onClick={() => onApply(moveDocumentBlock(source, range, next!))}><ArrowDown size={16} />Nach unten</button>
    </div>}
    <button className="nn-wide nn-accent"><Check size={18} />Übernehmen</button>
  </form>
}
