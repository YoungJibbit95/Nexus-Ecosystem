import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Check, FileText, Link2, Pin, Search, SlidersHorizontal, X } from 'lucide-react'
import { rankNotesForQuery } from '@nexus/core/notes/knowledge'
import { useApp, type Note } from '../../store/appStore'
import { displayTitle } from '../../lib/displayTitle'
import { cleanPreview, matchingNotes, previewLine } from './noteLibrary'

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
  linking?: boolean
  quick?: boolean
}

export function NotesSidebarPanels({
  notes, activeId, query, onQuery, tag, onTag, order, onOrder, onSelect, linking, quick,
}: Props) {
  const updateNote = useApp(store => store.updateNote)
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const [limit, setLimit] = useState(40)
  const [filters, setFilters] = useState(false)
  const deferred = useDeferredValue(query)
  const tags = useMemo(() => quick ? [] : Array.from(new Set(notes.flatMap(note => note.tags))).sort(), [notes, quick])
  const filtered = useMemo(() => matchingNotes(notes.filter(note =>
    (!linking || note.id !== activeId) && (!tag || note.tags.includes(tag))), deferred),
  [notes, deferred, tag, linking, activeId])
  const searching = !!deferred.trim()
  const results = useMemo(() => {
    if (searching) return rankNotesForQuery(filtered, deferred, limit)
    return [...filtered].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (order === 'title'
      ? a.title.localeCompare(b.title, 'de') : Date.parse(b[order]) - Date.parse(a[order])))
      .slice(0, limit).map(note => ({ note, preview: previewLine(note) }))
  }, [deferred, filtered, limit, order, searching])
  useEffect(() => { setCursor(0); setLimit(40) }, [deferred, tag, order])
  useEffect(() => {
    if (!quick) return
    const frame = requestAnimationFrame(() => { input.current?.focus(); input.current?.select() })
    return () => cancelAnimationFrame(frame)
  }, [quick])
  const count = filtered.length
  const heading = order === 'title' ? 'Nach Titel' : order === 'created' ? 'Zuletzt erstellt' : 'Zuletzt geändert'
  const firstUnpinned = results.findIndex(item => !item.note.pinned)

  return <div className="nn-library" data-quick={quick}>
    <div className="nn-finder">
      <div className="nn-search">
        <Search size={18} />
        <input type="search" ref={input} value={query} aria-label="Notizen durchsuchen" enterKeyHint="search"
          placeholder="Titel, Tag oder Inhalt" onChange={event => onQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || deferred !== query) return
            if (event.key === 'Enter' && results[cursor]) { event.preventDefault(); onSelect(results[cursor].note) }
            if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
              event.preventDefault()
              const next = Math.max(0, Math.min(cursor + (event.key === 'ArrowDown' ? 1 : -1), count - 1))
              if (next >= limit) setLimit(limit + 40)
              setCursor(next)
              requestAnimationFrame(() => input.current?.closest('.nn-library')?.querySelector('[data-index="' + next + '"]')?.scrollIntoView({ block: 'nearest' }))
            }
          }}/>
        {query && <button aria-label="Suche leeren" onClick={() => { onQuery(''); input.current?.focus() }}><X size={18}/></button>}
      </div>
      {!quick && <button aria-label="Sortieren und filtern" aria-expanded={filters} onClick={() => setFilters(!filters)}><SlidersHorizontal size={19}/></button>}
    </div>
    {filters && <div className="nn-row">
      <label>Tag<select aria-label="Nach Tag filtern" value={tag || ''} onChange={event => onTag(event.target.value || null)}>
        <option value="">Alle Tags</option>
        {tags.map(value => <option key={value} value={value}>#{value}</option>)}
      </select></label>
      <label>Sortierung<select aria-label="Notizen sortieren" disabled={searching} value={searching ? 'rank' : order}
        onChange={event => onOrder(event.target.value as NoteOrder)}>
        {searching && <option value="rank">Relevanz</option>}
        <option value="updated">Geändert</option>
        <option value="created">Erstellt</option>
        <option value="title">Titel</option>
      </select></label>
    </div>}
    {tag && <button className="nn-tag-reset" onClick={() => onTag(null)}>#{tag} <X size={15}/></button>}
    <span className="sr-only" aria-live="polite">{count} {count === 1 ? 'Notiz' : 'Notizen'}</span>
    {!count && <div className="nn-no-notes">
      <FileText size={28}/><p>{linking && notes.length < 2 ? 'Für einen Link wird eine zweite Notiz benötigt.' : 'Keine passenden Notizen.'}</p>
      {(tag || query) && <button onClick={() => { onTag(null); onQuery('') }}>Alle anzeigen</button>}
    </div>}
    <ul className="nn-results" aria-busy={deferred !== query}>
      {results.map(({ note, preview }, index) => {
        const active = note.id === activeId
        const title = displayTitle(note.title)
        return <React.Fragment key={note.id}>
          {(index === 0 || !searching && index === firstUnpinned) &&
            <li className="nn-divider"><h3>{searching ? 'Treffer' : note.pinned ? 'Angeheftet' : heading}</h3>
              {index === 0 && <span>{count} {!searching && note.pinned ? 'insgesamt' : count === 1 ? 'Notiz' : 'Notizen'}</span>}
            </li>}
          <li className="nn-result" data-index={index} data-cursor={cursor === index} data-selected={active}>
            <button type="button" onClick={() => onSelect(note)} aria-current={active || undefined} disabled={deferred !== query}>
              <span className="nn-result-title">{active && <Check size={16}/>}<strong>{title}</strong></span>
              <span>{(searching ? cleanPreview(preview) : preview) || 'Leer'}</span>
              {!quick && <small>{new Date(note.updated).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}
                {note.tags.slice(0, 3).map(value => '  ·  #' + value)}{note.dirty ? '  ·  Geändert' : ''}</small>}
              {linking && <Link2 size={17} aria-hidden/>}
            </button>
            {!quick && !linking && <button aria-pressed={!!note.pinned} aria-label={(note.pinned ? 'Lösen: ' : 'Anheften: ') + title}
              onClick={() => updateNote(note.id, { pinned: !note.pinned })}>
              <Pin size={17} fill={note.pinned ? 'currentColor' : 'none'}/>
            </button>}
          </li>
        </React.Fragment>
      })}
    </ul>
    {count > limit && <button className="nn-wide" onClick={() => setLimit(limit + 40)}>Weitere Notizen anzeigen</button>}
  </div>
}
