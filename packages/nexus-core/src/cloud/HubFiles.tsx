import React, { useMemo, useRef, useState } from 'react'
import './hubFiles.css'

export type HubFile = {
  id: string
  title: string
  kind: 'note' | 'code' | 'canvas'
  updated?: string
}

type FilesProps = { files: HubFile[], onOpen: (file: HubFile) => void, cloud: boolean }
type Filter = 'all' | HubFile['kind']

const labels = { all: 'Alle', note: 'Notizen', code: 'Code', canvas: 'Canvas' }
const kinds = { note: 'Notiz', code: 'Code-Datei', canvas: 'Canvas' }
const filters: Filter[] = ['all', 'note', 'code', 'canvas']
const pageSize = 6
const byTitle = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })
const date = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' })
const dateTime = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

const paths = {
  all: 'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',
  note: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6 M8 13h8 M8 17h5',
  code: 'm7 7-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
  canvas: 'M3 3h7v6H3z M14 15h7v6h-7z M6 9v6q0 3 3 3h5 M10 6h5q3 0 3 3v6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z M15 15l6 6',
  clear: 'm6 6 12 12 M18 6 6 18',
  next: 'm9 6 6 6-6 6',
  back: 'm15 6-6 6 6 6',
  sort: 'M4 6h10 M4 11h7 M4 16h4 M18 5v14m-4-4 4 4 4-4',
  local: 'M5 4h14l3 11v4H2v-4z M2 14h20 M6 16.5h2',
  cloud: 'M6 18a5 5 0 0 1-.6-10 7 7 0 0 1 13.1 2A4 4 0 0 1 18 18z',
}

function Mark({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none"
    stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}

function fold(value: string) {
  return value.toLocaleLowerCase('de').normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss')
}

export function HubFiles(props: FilesProps) {
  // Clear a local search when changing the workspace source.
  return <React.Fragment key={props.cloud ? 'cloud' : 'local'}><Browser {...props} /></React.Fragment>
}

function Browser({ files, onOpen, cloud }: FilesProps) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [byName, setByName] = useState(false)
  const [page, setPage] = useState(0)

  const index = useMemo(() => files.map(file => {
    const title = file.title.trim() || 'Ohne Titel'
    const changed = file.updated ? Date.parse(file.updated) : NaN
    return { file, title, text: fold(title), changed: Number.isFinite(changed) ? changed : -Infinity }
  }), [files])
  const totals = useMemo(() => {
    const count = { all: files.length, note: 0, canvas: 0, code: 0 }
    for (const file of files) count[file.kind]++
    return count
  }, [files])
  const matches = useMemo(() => {
    const words = fold(query).trim().split(/\s+/).filter(Boolean)
    const rows = index.filter(row => (filter === 'all' || row.file.kind === filter)
      && words.every(word => row.text.includes(word)))
    return rows.sort((a, b) => (!byName && a.changed !== b.changed)
      ? b.changed - a.changed : byTitle.compare(a.title, b.title))
  }, [index, query, filter, byName])

  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1)
  const current = Math.min(page, last)
  const first = current * pageSize
  const rows = matches.slice(first, first + pageSize)
  const range = last ? (first + 1) + '–' + (first + rows.length) + ' von ' + matches.length
    : matches.length + (matches.length === 1 ? ' Eintrag' : ' Einträge')
  const clear = () => { setQuery(''); setPage(0); input.current?.focus() }

  return <section className="nx-hfiles" aria-label="Workspace-Inhalte">
    <div className="nx-hfiles-head">
      <h3>Workspace-Inhalte</h3>
      <span><Mark name={cloud ? 'cloud' : 'local'} />{cloud ? 'Cloud-Workspace · auf diesem Gerät' : 'Lokal auf diesem Gerät'}</span>
    </div>
    {!files.length ? <div className="nx-hfiles-empty">
      <Mark name="all" /><strong>Noch keine Inhalte</strong>
      <span>Hier erscheinen Notizen, Code-Dateien und Canvas-Boards aus diesem Workspace.</span>
    </div> : <>
      <div className="nx-hfiles-tools">
        <div className="nx-hfiles-query">
          <Mark name="search" />
          <input ref={input} type="search" aria-label="Inhalte nach Titel durchsuchen"
            placeholder="Titel suchen" autoComplete="off" spellCheck={false} value={query}
            onChange={event => { setQuery(event.target.value); setPage(0) }} />
          {query && <button type="button" aria-label="Suche leeren" onClick={clear}><Mark name="clear" /></button>}
        </div>
        <label className="nx-hfiles-sort">
          <Mark name="sort" />
          <select aria-label="Inhalte sortieren" value={byName ? 'title' : 'updated'} onChange={event => {
            setByName(event.target.value === 'title')
            setPage(0)
          }}>
            <option value="updated">Zuletzt geändert</option>
            <option value="title">Titel A–Z</option>
          </select>
        </label>
      </div>
      <div className="nx-hfiles-filters" role="group" aria-label="Art der Inhalte">
        {filters.map(kind => <button key={kind} type="button" data-kind={kind} aria-pressed={kind === filter}
          onClick={() => { setFilter(kind); setPage(0) }}>
          <Mark name={kind} /><span>{labels[kind]}</span><b className="nh-count">{totals[kind]}</b>
        </button>)}
      </div>
      {rows.length ? <ul>
        {rows.map(({ file, title, changed }) => <li key={file.kind + ':' + file.id}>
          <button type="button" data-kind={file.kind} className="nx-hfiles-open" onClick={() => onOpen(file)}>
            <span className="nx-hfiles-glyph"><Mark name={file.kind} /></span>
            <span className="nx-hfiles-detail">
              <bdi title={title}>{title}</bdi>
              <span>{kinds[file.kind]}</span>
              {Number.isFinite(changed) && <time dateTime={file.updated} title="Zuletzt geändert">
                {file.updated?.length === 10 ? date.format(changed) : dateTime.format(changed)}
              </time>}
            </span>
            <Mark name="next" />
          </button>
        </li>)}
      </ul> : <div className="nx-hfiles-empty">
        <strong>Keine passenden Inhalte</strong>
        <button type="button" onClick={() => { setFilter('all'); clear() }}>Alle Inhalte anzeigen</button>
      </div>}
      <div className="nx-hfiles-nav">
        <span role="status" aria-atomic="true">{range}</span>
        {last > 0 && <>
          <button type="button" disabled={!current} aria-label="Vorherige Seite" onClick={() => setPage(current - 1)}><Mark name="back" /></button>
          <button type="button" disabled={current === last} aria-label="Nächste Seite" onClick={() => setPage(current + 1)}><Mark name="next" /></button>
        </>}
      </div>
    </>}
  </section>
}
