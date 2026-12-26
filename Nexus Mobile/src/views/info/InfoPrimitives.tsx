import React, { lazy, Suspense, useState } from 'react'
import { Check, Copy, ChevronLeft, ChevronRight, FilePlus2 } from 'lucide-react'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { NEXUS_TEMPLATE_PACKS, buildNexusTemplatePackMarkdown } from '../../../../Nexus Main/src/app/nexusTemplatePacks'
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, buildNotesMagicSnippetWithPlanning } from '../../../../Nexus Main/src/views/notes/notesMagicPlanning'
import { markdownSamples, templateNotes } from './samples'

const Preview = lazy(() => import('./ExamplePreview'))
type Example = { group: string; title: string; body: string; detail: string; terms?: string }

export const examples: Example[] = [
  ...markdownSamples.map(item => ({
    group: 'Markdown', title: item.title, body: item.syntax, detail: item.use,
  })),
  { group: 'Markdown', title: 'Tagesplan', body: '## Heute\n- [ ] Ziel festlegen\n- [ ] Nächsten Schritt planen\n\n## Rückblick\nWas nehme ich für morgen mit?', detail: 'Ein kurzer Plan mit Rückblick.' },
  ...NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.map(item => ({
    group: 'Magic', title: item.label, detail: item.desc,
    body: buildNotesMagicSnippetWithPlanning(item.id, Object.fromEntries(item.fields.map(f => [f.key, f.placeholder]))).trim() || item.template.trim(),
    terms: [item.id, ...item.fields.map(field => field.label)].join(' '),
  })),
  ...NEXUS_TEMPLATE_PACKS.map(pack => {
    const note = templateNotes[pack.id]
    return {
      group: 'Vorlagen', title: note?.title || pack.title, detail: note?.detail || pack.summary,
      body: note?.code || buildNexusTemplatePackMarkdown(pack), terms: [pack.id, pack.title, ...pack.tags].join(' '),
    }
  }),
]

export function Examples({ items, initialIndex = 0, prepare }: {
  items: Example[]
  initialIndex?: number
  prepare?: (item: Example) => void
}) {
  const [index, setIndex] = useState(initialIndex)
  const [status, setStatus] = useState('')
  const [preview, show] = useState(false)
  const selected = items[index] || items[0]
  if (!selected) return null
  function choose(next: number) {
    setIndex(next)
    setStatus('')
  }
  return <section className="nm-examples">
    <div className="nm-example-rail">
      <button aria-label="Vorheriges Beispiel" disabled={index === 0} onClick={() => choose(index - 1)}><ChevronLeft size={20}/></button>
      <span aria-live="polite">{selected.group} · {index + 1} von {items.length}</span>
      <button aria-label="Nächstes Beispiel" disabled={index + 1 >= items.length} onClick={() => choose(index + 1)}><ChevronRight size={20}/></button>
    </div>
    <select value={index} aria-label="Beispiel auswählen" onChange={event => choose(Number(event.target.value))}>
      {[...new Set(items.map(item => item.group))].map(group => <optgroup key={group} label={group}>
        {items.map((item, i) => item.group === group && <option value={i} key={i}>{item.title}</option>)}
      </optgroup>)}
    </select>
    <p>{selected.detail}</p>
    <div className="nm-switch">
      <button aria-pressed={!preview} onClick={() => show(false)}>Quelltext</button>
      <button aria-pressed={preview} onClick={() => show(true)}>Vorschau</button>
    </div>
    {preview ? <Suspense fallback={<p role="status">Vorschau wird geladen …</p>}>
      <Preview content={selected.body} />
    </Suspense> : <pre key={selected.title} tabIndex={0}>{selected.body}</pre>}
    {prepare && <button className="nm-use" onClick={() => prepare(selected)}>
      <FilePlus2 size={18}/>Als Notiz vorbereiten
    </button>}
    <button className="nm-action" onClick={async () => {
      const copied = await writeClipboardTextSafely(selected.body).catch(() => false)
      if (!copied) show(false)
      setStatus(copied ? 'Kopiert' : 'Bitte markiere den Text oben und kopiere ihn manuell.')
    }}>
      {status === 'Kopiert' ? <Check size={18}/> : <Copy size={18}/>}Beispiel kopieren
    </button>
    {status && <small role="status">{status}</small>}
  </section>
}
