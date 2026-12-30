import { displayTitle } from '../../lib/displayTitle'
import React, { useMemo, useState } from 'react'
import { AlarmClock, ArrowDownLeft, ArrowUpRight, CheckSquare2, ChevronRight, Link2, Network, Plus, Tags } from 'lucide-react'
import { buildNoteKnowledgeGraph, extractHeadings, resolveRelatedNotes } from '@nexus/core/notes/knowledge'
import type { Note } from '../../store/appStore'
import { NoteBacklinks } from '../product/MobileContext'
import type { Navigate } from '../product/MobileProductParts'

type Props = {
  note: Note
  notes: Note[]
  source: string
  cursor?: number
  jump: (index: number) => void
  openLink: (title: string) => void
  select: (id: string) => void
  navigate: Navigate
  createTask: () => void
  createCanvas: () => void
  show: (sheet: 'link' | 'reminder' | 'tags') => void
}

export function NoteContents({ note, notes, source, cursor, jump, openLink, select, navigate, createTask, createCanvas, show }: Props) {
  // Keep the full graph and related-note ranking off the typing path.
  const graph = useMemo(() => buildNoteKnowledgeGraph(notes), [notes])
  const headings = useMemo(() => extractHeadings(source), [source])
  const outgoing = graph.outgoingByNoteId.get(note.id) || []
  const incoming = graph.incomingByNoteId.get(note.id) || []
  const related = useMemo(() => {
    const linked = new Set([...(graph.outgoingByNoteId.get(note.id) || []).map(edge => edge.targetId),
      ...(graph.incomingByNoteId.get(note.id) || []).map(edge => edge.sourceId)])
    return resolveRelatedNotes(note.id, graph, linked.size + 6).filter(item => !linked.has(item.id)).slice(0, 6)
  }, [graph, note.id])
  const [panel, setPanel] = useState(headings.length ? 'outline' : (outgoing.length || incoming.length || related.length) ? 'links' : 'usage')
  const actions = [
    [Link2, 'Notiz', 'Notiz verlinken', () => show('link')],
    [CheckSquare2, 'Aufgabe', 'Aufgabe erstellen', createTask],
    [AlarmClock, 'Erinnerung', 'Erinnerung planen', () => show('reminder')],
    [Network, 'Canvas', 'Canvas erstellen', createCanvas],
  ] as const
  const sections = [['outline', 'Gliederung'], ['links', 'Notizlinks'], ['usage', 'Kontext']] as const
  return <section className="nn-contents">
    <div className="nn-connect" role="group" aria-label="Mit dieser Notiz verbinden">
      {actions.map(([Icon, text, label, action]) =>
        <button key={text} type="button" onClick={action} aria-label={label}>
          <span><Icon size={20}/><Plus size={12} strokeWidth={3}/></span>{text}
        </button>)}
    </div>
    <div className="nn-segments" role="group" aria-label="Inhalt auswählen">
      {sections.map(([key, label]) => <button key={key} type="button" aria-pressed={key === panel} onClick={() => setPanel(key)}>
        {label}
      </button>)}
    </div>
    {panel === 'outline' && <>
      <div className="nn-section-label"><h3>Abschnitte · {headings.length}</h3>
        <button type="button" onClick={() => show('tags')}><Tags size={16}/>Tags{note.tags.length ? ' · ' + note.tags.length : ''}</button>
      </div>
      {!headings.length && <p>Beginne eine Zeile mit „## “ oder wähle unter „Formatieren“ eine Überschrift. Hier kannst du dann direkt zum Abschnitt springen.</p>}
      <nav aria-label="Gliederung" className="nn-outline">
        {headings.map((heading, i) => <button key={heading.id} type="button"
          aria-current={cursor !== undefined && cursor >= heading.index && cursor < (headings[i + 1]?.index ?? Infinity) ? 'location' : undefined}
          style={{ paddingInlineStart: 4 + (heading.level - 1) * 10 }} onClick={() => jump(heading.index)}>
          <small>H{heading.level}</small><span>{heading.text}</span><ChevronRight size={16}/>
        </button>)}
      </nav>
    </>}
    {panel === 'links' && <div className="nn-note-links">
      <h3>Links zu anderen Notizen · {outgoing.length}</h3>
      {!outgoing.length && <p>Über „Notiz“ fügst du einen Link ein. Im Markdown-Editor geht das auch mit [[Titel]].</p>}
      {outgoing.map(edge => <button key={'out-' + edge.targetTitle} className="nn-action" onClick={() => openLink(edge.targetTitle)}>
        {edge.targetId ? <ArrowUpRight size={18}/> : <Plus size={18}/>}
        <span>{edge.targetTitle}{!edge.targetId && <small>Ziel anlegen</small>}</span><ChevronRight size={16}/>
      </button>)}
      <h3>Rückverweise · {incoming.length}</h3>
      {!incoming.length && <p>Noch keine andere Notiz verweist auf diese Seite.</p>}
      {incoming.map(edge => <button key={'in-' + edge.sourceId} className="nn-action" onClick={() => select(edge.sourceId)}>
        <ArrowDownLeft size={18}/><span>{edge.sourceTitle}</span><ChevronRight size={16}/>
      </button>)}
      {related.length > 0 && <h3>Gemeinsame Tags</h3>}
      {related.map(item => <button className="nn-action" key={item.id} onClick={() => select(item.id)}>
        <Tags size={18}/><span>{displayTitle(item.title)}</span><ChevronRight size={16}/>
      </button>)}
    </div>}
    {panel === 'usage' && <NoteBacklinks id={note.id} navigate={navigate}/>}
  </section>
}
