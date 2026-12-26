import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Copy, Download, Maximize2, Search, WrapText, X } from 'lucide-react'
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

function Source({ file }: { file: CodeFile }) {
  const [wrap, setWrap] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [status, report] = useState('')
  const name = file.name || 'Unbenannte Datei'
  const text = String(file.content ?? '')
  const content = <div className="na-reader">
    <div role="group" className="na-tools" aria-label="Leseoptionen">
      <button type="button" aria-label="Zeilenumbruch" aria-pressed={wrap} onClick={() => setWrap(!wrap)}><WrapText size={18}/></button>
      <button type="button" aria-label="Quelltext kopieren" disabled={!text}
        onClick={async () => report(await writeClipboardTextSafely(text) ? 'Quelltext kopiert.' : 'Bitte markiere und kopiere den Text manuell.')}><Copy size={18}/></button>
      {!fullscreen && <button aria-label="Vollbild" onClick={() => setFullscreen(true)}><Maximize2 size={18}/></button>}
      <button aria-label={name + ' herunterladen'} onClick={async () => report(await save(codeDownloadName(file.name), text))}><Download size={18}/>Datei</button>
    </div>
    {status && <p role="status">{status}</p>}
    <pre tabIndex={0} data-wrap={wrap} aria-label={name + ' Quelltext'}><code>{text || '(Leere Datei)'}</code></pre>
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
  const [query, setQuery] = useState('')
  const [status, report] = useState('')
  const page = useRef<HTMLElement>(null)
  const target = useRef<HTMLButtonElement>(null)
  const filter = useRef<HTMLInputElement>(null)
  const files = useMemo(() => Array.isArray(codes) ? codes : [], [codes])
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return !term ? files : files.filter(file => [file.name, file.lang].some(value => String(value || '').toLocaleLowerCase().includes(term)))
  }, [files, query])

  useEffect(() => {
    if (!active) return
    if (activeCodeId) {
      setQuery('')
      expand(activeCodeId)
    }
  }, [active, activeCodeId])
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
    <MobileViewHeader title="Code-Archiv" subtitle="Nur lesen und exportieren" />
    <div className="na-content">
      <div className="na-find">
        <Search size={18} aria-hidden="true"/>
        <input ref={filter} type="search" aria-label="Archivdateien durchsuchen" value={query} onChange={event => setQuery(event.target.value)} placeholder="Dateiname oder Sprache" />
        {query && <button aria-label="Filter löschen" onClick={() => { setQuery(''); filter.current?.focus() }}><X size={18}/></button>}
      </div>
      <div className="na-options">
        <p>{query ? visible.length + ' von ' : ''}{files.length} {files.length === 1 ? 'Datei' : 'Dateien'}</p>
        <button disabled={!files.length} onClick={async () => report(await save('nexus-code-archive.json', buildCodeArchive(files, folders), 'application/json'))}>
          <Download size={17}/>Gesamtes Archiv (.json)
        </button>
      </div>
      {status && <p role="status">{status}</p>}
      {!files.length ? <p>Hier erscheinen deine früheren Code-Dateien. Neue Projekte startest du in Nexus Code.</p>
        : !visible.length ? <p role="status">Keine Datei entspricht deiner Suche.</p>
          : <ul>{visible.map(file => {
            const open = file.id === expanded
            return <li key={file.id} data-open={open}>
              <button type="button" className="na-file" ref={open ? target : null} aria-expanded={open} onClick={() => expand(open ? null : file.id)}>
                <span>{file.name || 'Unbenannte Datei'}<small>{file.lang || 'Text'}</small></span><ChevronDown size={20}/>
              </button>
              {open && <Source file={file} />}
            </li>
          })}</ul>}
      {!!files.length && <p>Zum Bearbeiten und Ausführen öffne die exportierte Datei in Nexus Code.</p>}
    </div>
  </section>
}
