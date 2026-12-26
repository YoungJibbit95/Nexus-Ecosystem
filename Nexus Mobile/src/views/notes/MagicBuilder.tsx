import React, { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Search, Sparkles, X } from 'lucide-react'
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, buildNotesMagicSnippetWithPlanning } from '../../../../Nexus Main/src/views/notes/notesMagicPlanning'
import { BlockFields, choices } from './NotesDocument'
import { NexusCodeBlock, NexusInlineCode } from './NotesMagicKit'
import { magicCatalog, magicLabel } from './magicCatalog'
import { localDateTime } from './noteEditing'
import { noteTitleKey } from './noteLibrary'
import { useTheme } from '../../store/themeStore'

const fieldNames: Record<string, string> = {
  status: 'Status', priority: 'Priorität', repeat: 'Wiederholung', variant: 'Farbe',
  datetime: 'Zeitpunkt', deadline: 'Fälligkeit', type: 'Typ',
}
const groups = ['Alle', ...new Set(Object.values(magicCatalog).map(entry => entry[2]))]
const order = Object.keys(magicCatalog)
const blocks = [...NOTES_MAGIC_DEFINITIONS_WITH_PLANNING].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
const sample: Record<string, Record<string, string>> = {
  'nexus-task': { title: 'Reise planen', desc: '' },
  'nexus-reminder': { title: 'Einchecken', msg: '' },
  'nexus-checklist': { rows: 'Kamera | true\nLadekabel | false' },
  'nexus-timeline': { rows: 'Montag | Anreise\nDienstag | Stadtführung' },
  'nexus-callout': { header: 'tip | Reisetipp', msg: 'Am Eingang die Fahrkarten bereithalten.' },
}

function Sample({ snippet, id }: { snippet: string; id: string }) {
  const accent = useTheme(theme => theme.accent)
  if (id === 'badge') return <p><NexusInlineCode accent={accent}>{snippet.slice(1, -1)}</NexusInlineCode></p>
  // Do not fetch an external picture or create a planning entity in a preview.
  return <div className="nn-magic-preview">
    {snippet.trim().split(/\n\x60{3}\s*\n\s*\x60{3}/).map((part, i) => {
      const [language, ...rows] = part.replace(/^\x60{3}|\n\x60{3}$/g, '').split('\n')
      const columns = rows[0]?.split('|').map(item => item.trim()) || []
      if (language === 'nexus-card') return <div key={i}>
        <strong>{columns[1]}</strong><p>{columns[2]}</p><small>Bild wird erst im Dokument geladen.</small>
      </div>
      if (language === 'nexus-task' || language === 'nexus-reminder') return <div className="nn-planning-block" key={i}>
        <strong>{columns[0]}</strong><p>{columns.slice(1).filter(Boolean).map(magicLabel).join(' · ')}</p>
        <p>{rows.slice(1).join(' ')}</p><small>Erst im Dokument wird die Verknüpfung angelegt.</small>
      </div>
      return <NexusCodeBlock key={i} className={'language-' + language} accent={accent}>{rows.join('\n')}</NexusCodeBlock>
    })}
  </div>
}

type Props = { hasSelection: boolean; onInsert: (snippet: string, inline: boolean, preserve: boolean) => void }

export function MagicBuilder({ onInsert, hasSelection }: Props) {
  const [selected, setSelected] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({})
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('Alle')
  const [preview, showPreview] = useState(false)
  const [plain, setPlain] = useState(false)
  const [replace, setReplace] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const at = useRef(0)
  const last = useRef('')
  const definition = blocks.find(entry => entry.id === selected)
  const values = drafts[selected] || {}
  const change = (key: string, next: string) => setDrafts(current => ({ ...current, [selected]: { ...current[selected], [key]: next } }))
  const snippet = definition ? buildNotesMagicSnippetWithPlanning(selected, values) : ''
  const terms = noteTitleKey(search).split(' ')
  const filtered = blocks.filter(entry => {
    const [title, detail, category] = magicCatalog[entry.id] ?? [entry.label, entry.desc, 'Weitere']
    const text = noteTitleKey([entry.id, entry.label, entry.desc, title, detail, category].join(' '))
    return (group === 'Alle' || group === category) && terms.every(term => text.includes(term))
  })
  useLayoutEffect(() => {
    const container = root.current?.closest('.nx-mobile-sheet-content')
    if (container) container.scrollTop = selected ? 0 : at.current
  }, [selected, preview])
  useLayoutEffect(() => {
    if (selected) {
      last.current = selected
      root.current?.querySelector<HTMLButtonElement>('.nn-magic-head button')?.focus({ preventScroll: true })
    } else if (last.current) {
      root.current?.querySelector<HTMLButtonElement>('[data-magic="' + last.current + '"]')?.focus({ preventScroll: true })
      root.current?.querySelector('.nn-categories [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [selected])
  return <div className="nn-builder" ref={root}>
    {!definition ? <>
      <div className="nn-magic-find">
        <div className="nn-search">
          <Search size={18}/><input aria-label="Magic durchsuchen" type="search" placeholder="Magic durchsuchen"
            enterKeyHint="go" value={search} onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              root.current?.querySelector<HTMLButtonElement>('.nn-magic-grid button')?.click()
            }} onChange={event => {
              setSearch(event.target.value)
              setGroup('Alle')
              root.current?.closest('.nx-mobile-sheet-content')?.scrollTo(0, 0)
            }}/>
          {search && <button aria-label="Suche leeren" onClick={() => setSearch('')}><X size={18}/></button>}
        </div>
        <div className="nn-categories" aria-label="Magic-Gruppen" role="group">
          {groups.map(name => <button key={name} type="button" aria-pressed={name === group} onClick={event => {
            setGroup(name)
            event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            root.current?.closest('.nx-mobile-sheet-content')?.scrollTo(0, 0)
          }}>{name}</button>)}
        </div>
      </div>
      {!filtered.length && <p role="status">Kein passender Block. Wähle eine andere Gruppe oder kürze den Suchbegriff.</p>}
      <div className="nn-magic-grid">
        {filtered.map(entry => {
          const [title, detail, category, Icon] = magicCatalog[entry.id] ?? [entry.label, entry.desc, 'Weitere', Sparkles]
          return <button type="button" key={entry.id} data-magic={entry.id} data-category={category} title={entry.label}
            onClick={() => {
              at.current = root.current?.closest('.nx-mobile-sheet-content')?.scrollTop || 0
              const initial = Object.fromEntries(entry.fields.map(field =>
                [field.key, field.key === 'datetime' ? localDateTime(new Date(Date.now() + 3600000)) :
                  sample[entry.id]?.[field.key] ?? field.placeholder]))
              if (!drafts[entry.id]) setDrafts(previous => ({ ...previous, [entry.id]: initial }))
              setSelected(entry.id)
              showPreview(false)
              setPlain(false)
            }}>
            <span><Icon size={20}/><ChevronRight size={15}/></span>
            <strong>{title}</strong><small>{detail}</small>
          </button>
        })}
      </div>
    </> : <form className="nn-fields" onSubmit={event => {
      event.preventDefault()
      onInsert(snippet, selected === 'badge', !replace)
    }}>
      <div className="nn-magic-head">
        <button type="button" aria-label="Alle Blöcke" onClick={() => { setSelected(''); showPreview(false) }}><ChevronLeft size={20}/></button>
        <h3>{magicCatalog[selected]?.[0] || definition.label}</h3>
        <button type="button" aria-pressed={preview} onClick={() => showPreview(!preview)}>{preview ? 'Bearbeiten' : 'Vorschau'}</button>
      </div>
      <div hidden={!preview}>{preview && <Sample snippet={snippet} id={selected}/>}</div>
      <div hidden={preview}>
        {definition.fields.map(field => {
          const label = fieldNames[field.key] || field.label
          const value = values[field.key]
          const options = field.key === 'variant' ? ['magic', 'success', 'warning', 'error', 'info'] : choices[label]
          const onChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
            const entered = event.target.value
            change(field.key, !field.multiline && field.key !== 'header' ? entered.replace(/\|/g, '｜') : entered)
          }
          if (field.key === 'rows') return <div key={field.key}>
            <div className="nn-section-label"><strong>Einträge</strong><button type="button" onClick={() => setPlain(!plain)}>{plain ? 'Einzelfelder' : 'Als Text'}</button></div>
            {plain ? <label>{label}<textarea value={value} rows={6} onChange={onChange}/></label>
              : <BlockFields language={selected} value={value} onChange={next => change(field.key, next)}/>}
          </div>
          return <label key={field.key}>{label}
            {options ? <select value={value} onChange={onChange}>
              {options.map(item => <option key={item} value={item}>{magicLabel(item)}</option>)}
            </select> : field.multiline ? <textarea value={value} rows={3} onChange={onChange}/> :
              <input type={field.key === 'datetime' ? 'datetime-local' : field.key === 'deadline' ? 'date' : 'text'}
                inputMode={field.key === 'cols' ? 'numeric' : field.key === 'url' ? 'url' : undefined}
                required={field.key === 'datetime' || field.key === 'title'} value={value} onChange={onChange}/>}
          </label>
        })}
      </div>
      {hasSelection && <label className="nn-replace"><input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)}/>Markierten Text ersetzen</label>}
      <div className="nn-submit"><button className="nn-wide nn-accent" disabled={definition.fields.some(field =>
        ['datetime', 'title', 'rows'].includes(field.key) && !values[field.key]?.trim())}><Plus size={18}/>In Notiz einfügen</button></div>
    </form>}
  </div>
}
