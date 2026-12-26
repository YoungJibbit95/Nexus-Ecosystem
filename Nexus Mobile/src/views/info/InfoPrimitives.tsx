import React, { lazy, Suspense, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { NEXUS_TEMPLATE_PACKS, buildNexusTemplatePackMarkdown } from '../../../../Nexus Main/src/app/nexusTemplatePacks'
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, buildNotesMagicSnippetWithPlanning } from '../../../../Nexus Main/src/views/notes/notesMagicPlanning'
import { STANDARD_MARKDOWN, MAGIC_USE_CASES, TEMPLATE_NOTES } from '../../../../Nexus Main/src/views/info/examples'

const Preview = lazy(() => import('./ExamplePreview'))
type Example = { group: string; title: string; body: string; detail: string; terms?: string }

export const examples: Example[] = [
  ...STANDARD_MARKDOWN.map(item => ({
    group: 'Markdown', title: item.title, body: item.syntax, detail: item.use,
  })),
  { group: 'Markdown', title: 'Tagesplan', body: '## Heute\n- [ ] Ziel festlegen\n- [ ] Nächsten Schritt planen\n\n## Rückblick\nWas nehme ich für morgen mit?', detail: 'Ein kurzer Plan mit Rückblick.' },
  ...NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.map(item => ({
    group: 'Magic', title: item.label, detail: MAGIC_USE_CASES[item.id] || item.desc,
    body: buildNotesMagicSnippetWithPlanning(item.id, Object.fromEntries(item.fields.map(f => [f.key, f.placeholder]))).trim() || item.template.trim(),
    terms: [item.id, ...item.fields.map(field => field.label)].join(' '),
  })),
  ...NEXUS_TEMPLATE_PACKS.map(pack => {
    const note = TEMPLATE_NOTES[pack.id]
    return {
      group: 'Vorlagen', title: note?.title || pack.title, detail: note?.detail || pack.summary,
      body: note?.code || buildNexusTemplatePackMarkdown(pack), terms: [pack.id, pack.title, ...pack.tags].join(' '),
    }
  }),
]

export function Examples({ items }: { items: Example[] }) {
  const [index, setIndex] = useState(0)
  const [status, setStatus] = useState('')
  const [preview, show] = useState(false)
  const selected = items[index] || items[0]
  if (!selected) return null
  return <section className="nm-examples">
    <select value={index} aria-label="Beispiel auswählen" onChange={event => {
      setIndex(Number(event.target.value))
      setStatus('')
    }}>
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
