import React, { useRef, useState } from 'react'
import { ArrowUpRight, Copy, Heading2, ListChecks, MessageSquare, Plus, Trash2 } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CanvasNexusCodeBlock, CanvasNexusInlineCode } from '@nexus/core/canvas/CanvasMagicRenderers'
import { replaceMarkdownCodeBlockSafely, writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { openProductTarget } from '../../../app/useProductNavigation'
import { openMobileContext } from '../../product/MobileContext'
import { useApp } from '../../../store/appStore'
import { genId } from '../../../lib/utils'
import type { CanvasNode } from '../../../store/canvasStore'
import { CanvasImageHint } from '@nexus/core/canvas/CanvasImageHint'
import { safeImage } from './CanvasCanvasPrimitives'

export type Patch = (patch: Partial<CanvasNode>, group?: string) => void
type ContentProps = { node: CanvasNode; patch: Patch; navigate?: (view: string) => void }

function Markdown({ value, color, change }: { value: string; color: string; change?: (content: string) => void }) {
  return <div className="cb-markdown">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
      pre: ({ children }) => <>{children}</>,
      img: ({ src, alt }) => typeof src === 'string' && safeImage(src) ? <img src={src} alt={alt} referrerPolicy="no-referrer" /> : <span>{alt}</span>,
      a: ({ href, children }) => href?.startsWith('https://') ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      code: ({ node: mdNode, className, children }) => !className
        ? <CanvasNexusInlineCode accent={color}>{children}</CanvasNexusInlineCode>
        : <CanvasNexusCodeBlock className={className} accent={color} onChange={!change ? undefined : nextBlockContent => {
          const result = replaceMarkdownCodeBlockSafely({ markdown: value, mdNode, className, rawChildren: children, nextBlockContent })
          if (result.replaced && result.strategy !== 'first-fence') change(result.nextMarkdown)
        }}>{children}</CanvasNexusCodeBlock>,
    }}>{value || '_Noch kein Inhalt_'}</ReactMarkdown>
  </div>
}

function Checklist({ node, patch }: ContentProps) {
  const [entry, setEntry] = useState('')
  const items = node.items || []
  return <>
    <strong>{items.filter(i => i.done).length} von {items.length} erledigt</strong>
    {items.map((item, index) => <div key={item.id} className="cb-row">
      <label className="cb-box"><input type="checkbox" checked={item.done} aria-label={`Eintrag ${index + 1} erledigt`}
        onChange={() => patch({ items: items.map(i => i === item ? { ...i, done: !i.done } : i) })} /></label>
      <input value={item.text} maxLength={1000} aria-label={`Eintrag ${index + 1}`} onChange={event => patch({
        items: items.map(i => i === item ? { ...i, text: event.target.value } : i),
      }, item.id)} />
      <button aria-label={`Eintrag ${index + 1} löschen`} onClick={() => patch({ items: items.filter(i => i !== item) })}><Trash2 size={17} /></button>
    </div>)}
    {items.length < 240 ? <form className="cb-row" onSubmit={event => {
      event.preventDefault()
      if (!entry.trim()) return
      patch({ items: [...items, { id: genId(), text: entry.trim(), done: false }] })
      setEntry('')
    }}>
      <input aria-label="Neuer Eintrag" placeholder="Neuer Eintrag" value={entry} maxLength={1000} onChange={event => setEntry(event.target.value)} />
      <button className="cb-primary" type="submit" disabled={!entry.trim()} aria-label="Eintrag hinzufügen"><Plus size={19} /></button>
    </form> : <small>Maximal 240 Einträge pro Karte.</small>}
  </>
}

const sources = {
  note: { key: 'linkedNoteId', label: 'Notiz' }, task: { key: 'linkedTaskId', label: 'Aufgabe' },
  codefile: { key: 'linkedCodeId', label: 'Code-Datei' }, reminder: { key: 'linkedReminderId', label: 'Erinnerung' },
} as const

function CopyButton({ value }: { value: string }) {
  const [result, setResult] = useState('')
  return <>
    <button onClick={async () => setResult(await writeClipboardTextSafely(value) ? 'Kopiert' : 'Kopieren fehlgeschlagen')}>
      <Copy size={17} />Code kopieren
    </button>
    {result && <small role="status">{result}</small>}
  </>
}

function LinkedContent({ node, navigate, patch, children }: ContentProps & { children: React.ReactNode }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const { type } = node
  const { key, label } = sources[type as keyof typeof sources]
  const id = node[key]
  const entries = useApp(s => type === 'note' ? s.notes : type === 'codefile' ? s.codes : type === 'reminder' ? s.reminders : s.tasks)
  const matches = id ? entries.filter(e => e.id === id) : []
  const source = matches.length === 1 ? matches[0] : undefined
  const title = (entry: typeof entries[number]) => ('name' in entry ? entry.name : entry.title) || 'Ohne Titel'
  const choices = entries.filter(e => e.id === id || title(e).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  function open() {
    if (!source || !navigate || workspaceOperation.isActive()) return
    if (type === 'note') openMobileContext({ kind: 'note', id: source.id }, navigate)
    if (type === 'task' || type === 'reminder') openProductTarget({ kind: type, id: source.id }, navigate)
    if (type === 'codefile') { useApp.getState().setCode(source.id); navigate('code') }
  }
  return <>
    {(entries.length > 10 || query) && <input type="search" aria-label="Quelle suchen" placeholder={label + ' suchen…'} value={query} onChange={e => setQuery(e.target.value)} />}
    <label>{label} verknüpfen
      <select value={id || ''} onChange={e => { patch({ [key]: e.target.value || undefined }); setQuery(''); setStatus('') }}>
        <option value="">Eigener Karteninhalt</option>
        {id && !source && <option value={id}>Quelle fehlt oder ist mehrdeutig</option>}
        {choices.map((e, index) => <option key={e.id + ':' + index} value={e.id}>{title(e)}</option>)}
      </select>
    </label>
    {query && !choices.some(e => e.id !== id) && <small role="status">Keine weiteren Treffer.</small>}
    {id && !source && <small role="alert">Die Referenz bleibt erhalten. Du kannst die Quelle neu zuordnen.</small>}
    {!source ? children : <>
      <small>Die Karte zeigt die Quelle. Dein eigener Inhalt bleibt erhalten.</small>
      {navigate && <button className="cb-primary" onClick={open}><ArrowUpRight size={17} />{label} öffnen</button>}
      {'subtasks' in source && <>
        <label className="cb-row"><input type="checkbox" checked={source.status === 'done'} onChange={e => useApp.getState().moveTask(source.id, e.target.checked ? 'done' : 'todo')} />Aufgabe erledigt</label>
        {source.subtasks?.map(sub => <label key={sub.id} className="cb-row"><input type="checkbox" checked={sub.done} onChange={() => useApp.getState().toggleSubtask(source.id, sub.id)} />{sub.title}</label>)}
        <p>{source.desc}</p>
      </>}
      {'datetime' in source && <>
        <p>{new Date(source.snoozeUntil || source.datetime).toLocaleString()} · {source.msg}</p>
        <button disabled={pending || source.done} onClick={async () => {
          setPending(true)
          try {
            const result = await useApp.getState().doneRem(source.id)
            setStatus(result.ok ? 'Termin erledigt' : 'Erinnerung konnte nicht abgeschlossen werden.')
          } catch { setStatus('Erinnerung konnte nicht abgeschlossen werden.') }
          finally { setPending(false) }
        }}>{source.done ? 'Erledigt' : source.repeat === 'none' ? 'Erinnerung erledigen' : 'Diesen Termin erledigen'}</button>
        {status && <small role="status">{status}</small>}
      </>}
      {'lang' in source && <><CopyButton value={source.content} /><pre>{source.content}</pre></>}
      {'content' in source && !('lang' in source) && <Markdown value={source.content} color={node.color || '#5B8CFF'} />}
    </>}
  </>
}

export function CardContent(props: ContentProps) {
  const { node, patch } = props
  const imageHint = React.useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState(node.type === 'markdown' && !!node.content)
  if (node.type === 'checklist') return <Checklist {...props} />
  const code = node.type === 'code' || node.type === 'codefile'
  const markdown = node.type === 'markdown' || node.type === 'note'
  const image = node.type === 'image'
  const change = (content: string) => patch({ content }, 'content')
  function insert(prefix: string, placeholder: string, suffix = '') {
    const area = field.current
    if (!area) return
    const start = area.selectionStart, end = area.selectionEnd
    const before = area.value.slice(0, start)
    const lead = (before && !before.endsWith('\n') ? '\n' : '') + prefix
    const replacement = area.value.slice(start, end) || placeholder
    const next = before + lead + replacement + suffix + area.value.slice(end)
    if (next.length > area.maxLength) return
    change(next)
    area.focus()
    requestAnimationFrame(() => area.setSelectionRange(start + lead.length, start + lead.length + replacement.length))
  }
  const editor = <>
    {code && <>
      <label>Sprache<input list="cb-language" value={node.codeLang || ''} maxLength={40} onChange={e => patch({ codeLang: e.target.value }, 'codeLang')} /></label>
      <datalist id="cb-language">{'javascript typescript python html css json rust go java c cpp sql bash markdown yaml'.split(' ').map(lang => <option key={lang}>{lang}</option>)}</datalist>
    </>}
    {markdown && <div className="cb-row">
      <button className="cb-fill" onClick={() => setPreview(!preview)}>{preview ? 'Markdown bearbeiten' : 'Vorschau'}</button>
      {!preview && <>
        <button aria-label="Überschrift einfügen" onClick={() => insert('## ', 'Überschrift')}><Heading2 size={18} /></button>
        <button aria-label="Checkliste einfügen" onClick={() => insert('- [ ] ', 'Eintrag')}><ListChecks size={18} /></button>
        <button aria-label="Hinweis einfügen" onClick={() => insert('```nexus-callout\ninfo | ', 'Hinweis', '\nDein Text\n```\n')}><MessageSquare size={18} /></button>
      </>}
    </div>}
    {image && <CanvasImageHint id={imageHint} content={node.content} />}
    {markdown && preview ? <Markdown color={node.color || '#5B8CFF'} value={node.content} change={change} /> :
      <label>{image ? 'Bildquelle' : code ? 'Code' : 'Inhalt'}
        <textarea ref={field} aria-describedby={image ? imageHint : undefined} value={node.content} maxLength={120000} spellCheck={!code} rows={image ? 2 : 6} onChange={e => change(e.target.value)}
          className={code ? 'cb-code' : ''} placeholder={image ? 'data:image/png;base64,…' : 'Text eingeben…'} />
      </label>}
    {code && <CopyButton value={node.content} />}
    {image && node.content && (safeImage(node.content) ? <img src={node.content} alt={node.title} referrerPolicy="no-referrer" /> : <small>Für diese Quelle gibt es keine Vorschau.</small>)}
  </>
  return node.type in sources ? <LinkedContent {...props}>{editor}</LinkedContent> : editor
}
