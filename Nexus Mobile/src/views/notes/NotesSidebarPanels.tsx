import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { FileUp, Pin, PinOff, Plus, Search, X } from 'lucide-react'
import { rankNotesForQuery } from '@nexus/core/notes/knowledge'
import { useApp, type Note } from '../../store/appStore'

export type NoteOrder = 'updated' | 'created' | 'title'

type Props = {
  notes: Note[]
  activeId?: string
  query: string
  onQuery: (query: string) => void
  tag: string | null
  onTag: (tag: string | null) => void
  order: NoteOrder
  onOrder: (order: NoteOrder) => void
  onSelect: (note: Note) => void
  onCreate: () => void
  onImport: () => void
  linking?: boolean
  quick?: boolean
}

export function NotesSidebarPanels({
  notes, activeId, query, onQuery, tag, onTag, order, onOrder, onSelect, onCreate, onImport, linking, quick,
}: Props) {
  const updateNote = useApp(store => store.updateNote)
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const [limit, setLimit] = useState(40)
  const deferred = useDeferredValue(query)
  const tags = useMemo(() => Array.from(new Set(notes.flatMap(note => note.tags))).sort(), [notes])
  const results = useMemo(() => {
    const filtered = notes.filter(note => (!linking || note.id !== activeId) && (!tag || note.tags.includes(tag)))
    if (deferred.trim()) return rankNotesForQuery(filtered, deferred, filtered.length)
    return filtered.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (order === 'title'
      ? a.title.localeCompare(b.title, 'de') : Date.parse(b[order]) - Date.parse(a[order])))
      .slice(0, limit).map(note => ({ note, preview: note.content.slice(0, 130).replace(/[#*]/g, '').trim() }))
  }, [notes, deferred, tag, order, limit, linking, activeId])
  useEffect(() => { setCursor(0); setLimit(40) }, [deferred, tag, order])
  useEffect(() => {
    if (!quick) return
    const frame = requestAnimationFrame(() => { input.current?.focus(); input.current?.select() })
    return () => cancelAnimationFrame(frame)
  }, [quick])
  const count = deferred.trim() ? results.length : notes.filter(note =>
    (!linking || note.id !== activeId) && (!tag || note.tags.includes(tag))).length

  return <div className="nn-library">
    <div className="nn-search">
      <Search size={18} />
      <input type="search" ref={input} value={query} aria-label="Notizen durchsuchen"
        placeholder="Titel, Tag oder Inhalt" onChange={event => onQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || deferred !== query) return
          if (event.key === 'Enter' && results[cursor]) { event.preventDefault(); onSelect(results[cursor].note) }
          if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault()
            const next = Math.max(0, Math.min(cursor + (event.key === 'ArrowDown' ? 1 : -1), results.length - 1, limit - 1))
            setCursor(next)
            event.currentTarget.closest('.nn-library')?.querySelector('[data-index="' + next + '"]')?.scrollIntoView({ block: 'nearest' })
          }
        }} />
      {query && <button aria-label="Suche leeren" onClick={() => { onQuery(''); input.current?.focus() }}><X size={18} /></button>}
    </div>
    <div className="nn-row">
      <select aria-label="Nach Tag filtern" value={tag || ''} onChange={event => onTag(event.target.value || null)}>
        <option value="">Alle Tags</option>
        {tags.map(value => <option key={value} value={value}>#{value}</option>)}
      </select>
      <select aria-label="Notizen sortieren" disabled={!!deferred.trim()} value={deferred.trim() ? 'rank' : order}
        onChange={event => onOrder(event.target.value as NoteOrder)}>
        {deferred.trim() && <option value="rank">Relevanz</option>}
        <option value="updated">Geändert</option>
        <option value="created">Erstellt</option>
        <option value="title">Titel</option>
      </select>
    </div>
    {!linking && <div className="nn-row">
      <button className="nn-accent" onClick={onCreate}><Plus size={18} />Neue Notiz</button>
      <button onClick={onImport}><FileUp size={18} />Importieren</button>
    </div>}
    <h3 aria-live="polite">{count} {count === 1 ? 'Notiz' : 'Notizen'}</h3>
    {!count && <p>{linking && notes.length < 2 ? 'Für einen Link wird eine zweite Notiz benötigt.' : 'Keine passenden Notizen.'}</p>}
    <ul className="nn-results" aria-busy={deferred !== query}>
      {results.slice(0, limit).map(({ note, preview }, index) => <li key={note.id} data-index={index} data-cursor={cursor === index}>
        <button onClick={() => onSelect(note)} aria-current={note.id === activeId || undefined} disabled={deferred !== query}>
          <strong>{note.title || 'Ohne Titel'}</strong>
          <span>{preview || 'Leer'}</span>
          <small>{new Date(note.updated).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}
            {note.tags.slice(0, 3).map(tag => '  ·  #' + tag)}{note.dirty ? '  ·  Geändert' : ''}</small>
        </button>
        {!linking && <button aria-pressed={!!note.pinned} aria-label={(note.pinned ? 'Lösen: ' : 'Anheften: ') + note.title}
          onClick={() => updateNote(note.id, { pinned: !note.pinned })}>
          {note.pinned ? <PinOff size={18} /> : <Pin size={18} />}
        </button>}
      </li>)}
    </ul>
    {count > limit && <button className="nn-wide" onClick={() => setLimit(limit + 40)}>Weitere Notizen anzeigen</button>}
  </div>
}
