import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { NEXUS_TEMPLATE_PACKS, buildNexusTemplatePackMarkdown } from '../../../../Nexus Main/src/app/nexusTemplatePacks'
import { NOTES_MAGIC_DEFINITIONS_WITH_PLANNING, buildNotesMagicSnippetWithPlanning } from '../../../../Nexus Main/src/views/notes/notesMagicPlanning'

type Example = { group: string; title: string; body: string }

export const examples: Example[] = [
  { group: 'Markdown', title: 'Tagesplan', body: '## Heute\n- [ ] Ziel festlegen\n- [ ] Nächsten Schritt planen\n\n## Rückblick\nWas nehme ich für morgen mit?' },
  { group: 'Markdown', title: 'Tabelle', body: '| Thema | Zuständig |\n| --- | --- |\n| Entwurf | Kim |\n| Prüfung | Alex |' },
  { group: 'Markdown', title: 'Notiz verlinken', body: 'Weitere Details stehen in [[Projektplan]].' },
  { group: 'Markdown', title: 'Zitat', body: '> Was möchten wir bis Freitag erreichen?\n\n## Nächste Schritte\n- Entwurf abstimmen' },
  ...NOTES_MAGIC_DEFINITIONS_WITH_PLANNING.map(item => ({
    group: 'Magic', title: item.label,
    body: buildNotesMagicSnippetWithPlanning(item.id, Object.fromEntries(item.fields.map(f => [f.key, f.placeholder]))),
  })),
  ...NEXUS_TEMPLATE_PACKS.map(pack => ({
    group: 'Vorlagen aus Main', title: pack.title, body: buildNexusTemplatePackMarkdown(pack),
  })),
]

export function Examples({ items }: { items: Example[] }) {
  const [index, setIndex] = useState(0)
  const [status, setStatus] = useState('')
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
    <pre key={selected.title} tabIndex={0}>{selected.body}</pre>
    <button className="nm-action" onClick={async () => {
      const copied = await writeClipboardTextSafely(selected.body)
      setStatus(copied ? 'Kopiert' : 'Bitte markiere den Text oben und kopiere ihn manuell.')
    }}>
      {status === 'Kopiert' ? <Check size={18}/> : <Copy size={18}/>}Beispiel kopieren
    </button>
    {status && <span role="status">{status}</span>}
  </section>
}
