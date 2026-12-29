import React, { useCallback, useEffect, useRef, useState } from 'react'
import './inbox.css'

export type Delivery = {
  id: string
  createdAt: string
  draft: { kind: 'note'; title: string; content: string }
    | { kind: 'reminder'; title: string; msg: string; datetime: string }
}

type LocalEntry = { kind: 'note' | 'reminder'; title: string; body: string; datetime?: string }

export type InboxApi = {
  list: () => Promise<Delivery[]>
  save: (entry: Delivery) => Promise<void>
  dismiss: (entry: Delivery) => Promise<void>
  local: () => LocalEntry[]
}

type Props = { client: 'main' | 'mobile'; api: InboxApi }
type Intent = 'save' | 'dismiss'

const icons = {
  note: 'M6 3h12a2 2 0 0 1 2 2v10l-6 6H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M14 21v-4a2 2 0 0 1 2-2h4 M8 8h8 M8 12h5',
  reminder: 'M18 10a6 6 0 0 0-12 0c0 5-2 5-2 7h16c0-2-2-2-2-7Z M10 20q2 2 4 0 M12 2v2',
  inbox: 'M3 13 6 5h12l3 8v6H3v-6Zm0 0h5l1 3h6l1-3h5',
  local: 'M4 5h16v4H4z M6 9v11h12V9 M10 13h4',
  refresh: 'M20 5v5h-5 M20 10a8 8 0 1 0-.8 6',
  back: 'm14 6-6 6 6 6',
  next: 'm10 6 6 6-6 6',
  test: 'M9 3h6 M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3 M8 14h8',
  check: 'm5 12 4 4L19 6',
}
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" width="20" height="20">
    <path d={icons[name]} />
  </svg>
}

const formatter = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
function Stamp({ value }: { value: string }) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? <span>Ungültiges Datum</span>
    : <time dateTime={value}>{formatter.format(date)}</time>
}

const label = (kind: LocalEntry['kind']) => kind === 'note' ? 'Notiz' : 'Erinnerung'
const body = (draft: Delivery['draft']) => draft.kind === 'note' ? draft.content : draft.msg
const message = (error: unknown) => error instanceof Error ? error.message
  : typeof error === 'object' && error && 'message' in error ? String(error.message) : 'Ein Fehler ist aufgetreten.'

function Failure({ error, retry }: { error: string; retry: () => void }) {
  return <div className="nxi-error" role="alert">
    <span>{error}</span>
    <button type="button" data-inbox-action="retry" onClick={retry}>Erneut versuchen</button>
  </div>
}

function EntryText({ entry }: { entry: LocalEntry }) {
  return <>
    <h2>{entry.title || 'Ohne Titel'}</h2>
    {entry.datetime && <p className="nxi-time">{entry.kind === 'reminder' ? 'Erinnerung am ' : 'Datum '}<Stamp value={entry.datetime} /></p>}
    <p className="nxi-body">{entry.body || (entry.kind === 'note' ? 'Leere Notiz' : 'Keine Beschreibung')}</p>
  </>
}

function sameDraft(a: Delivery, b: Delivery) {
  return a.id === b.id && a.createdAt === b.createdAt && a.draft.title === b.draft.title &&
    body(a.draft) === body(b.draft) && (a.draft.kind === 'note' ? b.draft.kind === 'note'
      : b.draft.kind === 'reminder' && a.draft.datetime === b.draft.datetime)
}

export function InboxView({ client, api }: Props) {
  return <React.Fragment key={client}><Inbox client={client} api={api} /></React.Fragment>
}

function Inbox({ client, api }: Props) {
  const [entries, setEntries] = useState<Delivery[]>([])
  const [stored, setStored] = useState<LocalEntry[]>([])
  const [local, setLocal] = useState(false)
  const [lastOpened, setLastOpened] = useState('')
  const [selection, select] = useState<Delivery | null>(null)
  const [intent, ask] = useState<Intent | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [readError, setReadError] = useState('')
  const [localError, setLocalError] = useState('')
  const [actionError, setActionError] = useState('')
  const generation = useRef(0)
  const writing = useRef(false)
  const details = useRef<HTMLElement>(null)
  const question = useRef<HTMLParagraphElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const selected = selection && entries.find(item => sameDraft(item, selection))

  const readLocal = useCallback(() => {
    try {
      setStored([...api.local()])
      setLocalError('')
    } catch (error) {
      setStored([])
      setLocalError(message(error))
    }
  }, [api])

  const refresh = useCallback(async () => {
    if (writing.current) return
    const request = ++generation.current
    readLocal()
    setLoading(true)
    setReadError('')
    try {
      const result = await api.list()
      if (request === generation.current) setEntries([...result])
    } catch (error) {
      if (request === generation.current) setReadError(message(error))
    } finally {
      if (request === generation.current) setLoading(false)
    }
  }, [api, readLocal])

  useEffect(() => {
    let active = true
    const visible = () => { if (document.visibilityState === 'visible') void refresh() }
    queueMicrotask(() => { if (active) void refresh() })
    document.addEventListener('visibilitychange', visible)
    return () => {
      active = false
      generation.current++
      document.removeEventListener('visibilitychange', visible)
    }
  }, [refresh])

  useEffect(() => {
    // A replacement may reuse an ID. A confirmation always belongs to the reviewed draft.
    if (selection && !selected) {
      select(null)
      ask(null)
      setActionError('')
      setNotice('Der Eintrag hat sich geändert oder ist nicht mehr verfügbar. Bitte prüfe den Eingang erneut.')
    }
  }, [selection, selected])
  useEffect(() => {
    if (intent) {
      question.current?.focus({ preventScroll: true })
      question.current?.parentElement?.scrollIntoView({ block: 'nearest' })
    } else if (selection) details.current?.focus()
  }, [selection, intent, actionError])

  function leave() {
    if (writing.current) return
    setActionError('')
    if (intent) { ask(null); return }
    select(null)
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus())
  }

  async function commit() {
    if (!selected || !intent || loading || readError || writing.current) return
    const request = generation.current
    writing.current = true
    setBusy(true)
    setActionError('')
    try {
      if (intent === 'save') await api.save(selected)
      else await api.dismiss(selected)
      if (request !== generation.current) return
      setEntries(items => items.filter(item => item.id !== selected.id))
      select(null)
      ask(null)
      setNotice(intent === 'save' ? 'Lokal gespeichert.' : 'Eintrag abgelehnt.')
      requestAnimationFrame(() => list.current?.focus())
    } catch (error) {
      if (request !== generation.current) return
      setActionError(message(error))
      readLocal()
      return
    } finally {
      writing.current = false
      setBusy(false)
    }
    // Saving advances the workspace revision. Remaining deliveries must be
    // reviewed against a fresh snapshot from the port before another save.
    if (intent === 'save') void refresh()
  }

  const draft = selected?.draft
  const destination = client === 'main' ? 'Main' : 'Mobile'
  const empty = local ? !stored.length && !localError : !entries.length && !readError && !loading

  return <main className="nxi" data-inbox={client} lang="de" onKeyDown={event => {
    if (event.key === 'Escape' && selection) { event.preventDefault(); leave() }
  }}>
    <div className="nxi-frame">
      <header className="nxi-title">
        <div>
          <div className="nxi-test"><Icon name="test"/>Lokaler Test</div>
          <h1>Nexus {destination}</h1>
          <p>Nur synthetische Testdaten</p>
        </div>
        <button type="button" className="nxi-refresh" data-inbox-action="refresh" aria-label="Aktualisieren"
          title="Aktualisieren" disabled={loading || busy} onClick={() => { setNotice(''); void refresh() }}>
          <Icon name="refresh"/><span>Aktualisieren</span>
        </button>
      </header>

      {!selected && <div className="nxi-tabs" role="group" aria-label="Bereich auswählen">
        <button type="button" data-inbox-action="inbox" aria-pressed={!local} onClick={() => { setLocal(false); setNotice('') }}>
          Eingang <span>{entries.length}</span>
        </button>
        <button type="button" data-inbox-action="local" aria-pressed={local} onClick={() => { readLocal(); setLocal(true); setNotice('') }}>
          Lokal gespeichert <span>{stored.length}</span>
        </button>
      </div>}

      {notice && <p role="status" className="nxi-notice">{notice}</p>}
      {!local && readError && <Failure error={readError} retry={refresh}/>}
      {local && localError && <Failure error={localError} retry={readLocal}/>}
      {loading && !local && <p className="nxi-hint" role="status">Eingang wird aktualisiert …</p>}

      {selected && draft ? <article ref={details} tabIndex={-1} data-inbox-detail={selected.id} className="nxi-detail">
        <div className="nxi-detail-head">
          <button type="button" data-inbox-action="back" onClick={leave} disabled={busy}>
            <Icon name="back"/>{intent ? 'Zurück' : 'Eingang'}
          </button>
          <span>{label(draft.kind)}</span>
        </div>
        <div className="nxi-text">
          <p className="nxi-meta">Eingegangen am <Stamp value={selected.createdAt}/></p>
          <EntryText entry={{ ...draft, body: body(draft) }}/>
        </div>
        <footer className="nxi-actions" aria-busy={busy}>
          {!intent ? <div>
            <button type="button" data-inbox-action="dismiss" className="nxi-reject" disabled={loading || !!readError} onClick={() => ask('dismiss')}>Ablehnen</button>
            <button type="button" data-inbox-action="save" className="nxi-primary" disabled={loading || !!readError} onClick={() => ask('save')}>Speichern</button>
          </div> : <>
            <p tabIndex={-1} ref={question}>{intent === 'save'
              ? label(draft.kind) + ' lokal in Nexus ' + destination + ' speichern?'
              : label(draft.kind) + ' ohne Speichern ablehnen?'}</p>
            {actionError && <Failure error={actionError} retry={commit}/>}
            <div>
              <button type="button" data-inbox-action="cancel" disabled={busy} onClick={leave}>Abbrechen</button>
              {!actionError && <button type="button" data-inbox-action={'confirm-' + intent}
                className={intent === 'save' ? 'nxi-primary' : 'nxi-danger'}
                disabled={busy || loading || !!readError} onClick={commit}>
                {busy ? 'Bitte warten …' : intent === 'save' ? 'Lokal speichern' : 'Ablehnen bestätigen'}
              </button>}
            </div>
          </>}
        </footer>
      </article> : empty ? <div className="nxi-empty">
        <Icon name={local ? 'local' : 'inbox'}/>
        <h2>{local ? 'Noch nichts gespeichert' : 'Der Eingang ist leer'}</h2>
        <p>{local ? 'Hier erscheinen die in diesem Test lokal gespeicherten Notizen und Erinnerungen.'
          : 'Sende einen Testeintrag und tippe auf „Aktualisieren“.'}</p>
      </div> : local ? <div className="nxi-stored">
        {stored.map((entry, index) => <article data-inbox-local={entry.kind} key={index} className="nxi-text">
          <div className="nxi-meta"><Icon name="check"/>{label(entry.kind)} · lokal gespeichert</div>
          <EntryText entry={entry}/>
        </article>)}
      </div> : <div className="nxi-list" ref={list} tabIndex={-1} aria-label="Eingegangene Vorschläge">
        {entries.map(entry => <button key={entry.id} type="button" data-delivery-id={entry.id}
          aria-current={lastOpened === entry.id || undefined} onClick={() => {
            setLastOpened(entry.id)
            setNotice('')
            // Compare against a copy, but pass the actual list object to the port.
            select({ ...entry, draft: { ...entry.draft } })
          }}>
          <span className="nxi-kind" data-kind={entry.draft.kind}><Icon name={entry.draft.kind}/></span>
          <span className="nxi-summary">
            <span className="nxi-meta">{label(entry.draft.kind)} · <Stamp value={entry.createdAt}/></span>
            <strong>{entry.draft.title || 'Ohne Titel'}</strong>
            <span>{body(entry.draft)}</span>
          </span>
          <Icon name="next"/>
        </button>)}
      </div>}
    </div>
  </main>
}
