import React, { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, buildNotesMagicSnippetWithPlanning } from '../../../../Nexus Main/src/views/notes/notesMagicPlanning'
import { choices } from './NotesDocument'
import { localDateTime } from './noteEditing'

const fieldNames: Record<string, string> = {
  status: 'Status', priority: 'Priorität', repeat: 'Wiederholung',
  datetime: 'Zeitpunkt', deadline: 'Fälligkeit', type: 'Typ',
}

export function MagicBuilder({ onInsert }: { onInsert: (snippet: string, inline: boolean) => void }) {
  const [selected, setSelected] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const definition = NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.find(entry => entry.id === selected)
  if (!definition) return <div className="nn-magic-list">
    {NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.map(entry =>
      <button key={entry.id} onClick={() => {
        setSelected(entry.id)
        setValues(Object.fromEntries(entry.fields.map(field =>
          [field.key, field.key === 'datetime' ? localDateTime(new Date(Date.now() + 3600000)) : field.placeholder])))
      }}>
        <span><strong>{entry.label}</strong><small>{entry.desc}</small></span><ChevronRight size={18} />
      </button>)}
  </div>
  return <form className="nn-fields" onSubmit={event => {
    event.preventDefault()
    const snippet = buildNotesMagicSnippetWithPlanning(selected, values)
    onInsert(snippet, selected === 'badge')
  }}>
    <button type="button" onClick={() => setSelected('')}><ChevronLeft size={17} />Alle Blöcke</button>
    <h3>{definition.label}</h3>
    {definition.fields.map(field => {
      const label = fieldNames[field.key] || field.label
      const value = values[field.key]
      const onChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const entered = event.target.value
        setValues({ ...values, [field.key]: !field.multiline && field.key !== 'header' ? entered.replace(/\|/g, '｜') : entered })
      }
      return <label key={field.key}>{label}
        {choices[label] ? <select value={value} onChange={onChange}>
          {choices[label].map(item => <option key={item}>{item}</option>)}
        </select> : field.multiline ? <textarea value={value} rows={4} onChange={onChange} /> :
          <input type={field.key === 'datetime' ? 'datetime-local' : field.key === 'deadline' ? 'date' : 'text'}
            required={field.key === 'datetime' || field.key === 'title'} value={value} onChange={onChange} />}
      </label>
    })}
    <button className="nn-wide nn-accent"><Plus size={18} />In Notiz einfügen</button>
  </form>
}
