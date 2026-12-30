import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownAZ, ArrowUpAZ, ChevronDown, ChevronRight, Code2, Copy, Download, FolderDown, Info, Maximize2, Search, WrapText, X } from 'lucide-react'
import { writeClipboardTextSafely } from '@nexus/core/canvas/markdownSafety'
import { useActiveViewCommandScope } from '../app/ViewCommandScope'
import { MobileSheet, MobileViewHeader } from '../components/mobile/MobileViewContract'
import { useApp, type CodeFile } from '../store/appStore'
import { buildCodeArchive, codeDownloadName, downloadCodeArchiveFile } from './codeArchive'
import './CodeArchive.css'

async function save(name: string, content: string, type = 'application/octet-stream') {
  try {
    if (navigator.share && navigator.canShare) {
      const files = [new File([content], name, { type })]
      if (navigator.canShare({ files })) {
        await navigator.share({ files })
        return ''
      }
    }
    downloadCodeArchiveFile(name, content, type)
    return 'Download angefordert für „' + name + '“.'
  } catch (error) {
    return (error as Error).name === 'AbortError' ? '' : 'Export fehlgeschlagen. Versuche es erneut oder sichere den Workspace unter „Dateien“.'
  }
}

// Keep large archives selectable without allocating thousands of syntax nodes.
function Preview({ text }: { text: string }) {
  const lines = useMemo(() => {
    if (!text || text.length > 20000) return null
    const list = text.split(/\r\n?|\n/)
    if (list.length > 400) return null
    return list.map((line, index) => <span className="na-line" key={index} data-n={index + 1}>
      {line.split(/(\b(?:def|return|async|function|const|let|import|from|class|export|if|else|for|while|true|false|null)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\())/g)
        .map((part, i, parts) => i % 2 ? <span key={i} className={/^\d/.test(part) ? 'na-literal' : parts[i + 1]?.startsWith('(') ? 'na-call' : 'na-keyword'}>{part}</span> : part)}
    </span>)
  }, [text])
  return <code>{lines ?? (text || '(Leere Datei)')}</code>
}

function Source({ file }: { file: CodeFile }) {
  const [wrap, setWrap] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [status, report] = useState('')
  const name = file.name || 'Unbenannte Datei'
  const text = String(file.content ?? '')
  const content = <div className="na-reader">
    <pre tabIndex={0} data-wrap={wrap} aria-label={name + ' Quelltext'}><Preview text={text}/></pre>
    <div role="group" className="na-tools" aria-label="Leseoptionen">
      <button type="button" aria-label="Zeilenumbruch" aria-pressed={wrap} onClick={() => setWrap(!wrap)}><WrapText size={18}/></button>
      <button type="button" aria-label="Quelltext kopieren" disabled={!text}
        onClick={async () => report(await writeClipboardTextSafely(text) ? 'Quelltext kopiert.' : 'Bitte markiere und kopiere den Text manuell.')}><Copy size={18}/></button>
      {!fullscreen && <button aria-label="Vollbild" onClick={() => setFullscreen(true)}><Maximize2 size={18}/></button>}
      <button aria-label={name + ' herunterladen'} onClick={async () => report(await save(codeDownloadName(file.name), text))}><Download size={18}/>Datei sichern</button>
    </div>
    {status && <p role="status">{status}</p>}
  </div>
  return fullscreen ? <MobileSheet open onClose={() => setFullscreen(false)} title={name} mode="fullscreen">{content}</MobileSheet> : content
}

/** Existing code records stay read-only. Files, Canvas and global search can select a target before this cached view activates. */
export function CodeView() {
  const active = useActiveViewCommandScope()
  const codes = useApp(s => s.codes)
  const folders = useApp(s => s.folders)
  const activeCodeId = useApp(s => s.activeCodeId)
  const [expanded, expand] = useState<string | null>(activeCodeId)
  const [descending, setDescending] = useState<boolean | null>(null)
  const Sort = descending ? ArrowUpAZ : ArrowDownAZ
  const [query, setQuery] = useState('')
  const [status, report] = useState('')
  const page = useRef<HTMLElement>(null)
  const target = useRef<HTMLButtonElement>(null)
  const filter = useRef<HTMLInputElement>(null)
  const files = useMemo(() => Array.isArray(codes) ? codes : [], [codes])
  const lineCounts = useMemo(() => new Map(files.map(file => {
    const content = String(file.content ?? '')
    let lines = content ? 1 : 0
    for (let i = 0; i < content.length; i++) {
      if (content[i] === '\n' || (content[i] === '\r' && content[i + 1] !== '\n')) lines++
    }
    return [file.id, lines]
  })), [files])
  const exportArchive = async () => report(await save('nexus-code-archive.json', buildCodeArchive(files, folders), 'application/json'))
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    const matches = !term ? files : files.filter(file => [file.name, file.lang].some(value => String(value || '').toLocaleLowerCase().includes(term)))
    if (descending === null) return matches
    const order = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })
    return [...matches].sort((a, b) => order.compare(a.name || '', b.name || '') * (descending ? -1 : 1))
  }, [files, query, descending])

  useEffect(() => {
    if (!active) return
    if (activeCodeId) {
      setQuery('')
      expand(activeCodeId)
    } else if (files.length === 1) expand(files[0].id)
  }, [active, activeCodeId, files])
  useEffect(() => {
    if (!active || !expanded || query) return
    const frame = requestAnimationFrame(() => {
      const container = page.current, button = target.current
      if (!container || !button) return
      const top = button.getBoundingClientRect().top - container.getBoundingClientRect().top
      if (top < 0 || top > container.clientHeight * .42) container.scrollTop += top - 8
    })
    return () => cancelAnimationFrame(frame)
  }, [active, expanded, files, query])

  return <section ref={page} className="nx-code-archive" aria-label="Code-Archiv">
    <MobileViewHeader title="Code-Archiv" subtitle="Nur lesen und exportieren" right={
      <button className="nt-link" disabled={!files.length} onClick={exportArchive}><Download size={18}/>Export</button>
    } />
    <div className="na-content">
      <div className="na-find">
        <Search size={18} aria-hidden="true"/>
        <input ref={filter} type="search" aria-label="Archivdateien durchsuchen" value={query} onChange={event => setQuery(event.target.value)} placeholder="Dateiname oder Sprache" />
        {query && <button aria-label="Filter löschen" onClick={() => { setQuery(''); filter.current?.focus() }}><X size={18}/></button>}
      </div>
      <div className="na-options">
        <h2>Dateien · {query ? visible.length + ' von ' : ''}{files.length}</h2>
        <button className="nt-link" disabled={visible.length < 2}
          onClick={() => setDescending(value => value === null ? false : !value)}>
          <Sort size={18}/>{descending === null ? 'Sortieren' : descending ? 'Z bis A' : 'A bis Z'}
        </button>
      </div>
      {status && <p role="status">{status}</p>}
      {!files.length ? <p>Hier erscheinen deine früheren Code-Dateien. Neue Projekte startest du in Nexus Code.</p>
        : !visible.length ? <p role="status">Keine Datei entspricht deiner Suche.</p>
          : <ul>{visible.map(file => {
            const open = file.id === expanded
            const lines = lineCounts.get(file.id) ?? 0
            return <li key={file.id} data-open={open}>
              <button type="button" className="na-file" ref={open ? target : null} aria-expanded={open} onClick={() => expand(open ? null : file.id)}>
                <i className="nt-tile"><Code2 size={20}/></i>
                <span>{file.name || 'Unbenannte Datei'}<small>{file.lang || 'Text'} · {lines} {lines === 1 ? 'Zeile' : 'Zeilen'}</small></span><ChevronDown size={20}/>
              </button>
              {open && <Source file={file} />}
            </li>
          })}</ul>}
      {!!files.length && <>
        <h2>Gesamtes Archiv</h2>
        <button className="na-file na-export" onClick={exportArchive}>
          <i className="nt-tile"><FolderDown size={19}/></i>
          <span>Als JSON exportieren<small>Alle Code-Dateien und Ordner</small></span><ChevronRight size={18}/>
        </button>
        <p className="nt-caption"><Info size={17}/>Zum Bearbeiten öffnest du die exportierte Datei in Nexus Code.</p>
      </>}
    </div>
  </section>
}
