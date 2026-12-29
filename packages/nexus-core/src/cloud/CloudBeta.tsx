import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { connectionRequest, errorCode, permissions, type BetaCloud, type Client, type Connection, type DeviceInfo, type Identity, type Permission, type Workspace } from './betaAccount'
import { BetaSession, type Linked, type OpenWorkspace } from './betaSession'
import './cloudBeta.css'

function explain(error: unknown) {
  switch (errorCode(error)) {
    case 'pending-device': return 'Gerätefreigabe ausstehend. Wähle in Control unter Geräte den Eintrag mit dieser ID und melde dich danach erneut an.'
    case 'unauthorized': return 'Die Sitzung ist abgelaufen. Bitte erneut anmelden.'
    case 'forbidden': return 'Kein Cloud-Zugriff. Prüfe Kontorolle, E-Mail-Bestätigung und Gerätefreigabe.'
    case 'unpaired': return 'Keine aktive Gerätekopplung. Bitte das Gerät erneut freigeben.'
    case 'offline': return 'Offline. Lokale Änderungen bleiben erhalten. Bitte die Verbindung prüfen.'
    case 'permissions': return 'Bitte mindestens eine gültige Berechtigung wählen.'
    case 'selection': return 'Bitte zwischen 1 und 32 vorhandene Notizen einzeln auswählen.'
    default: return 'Vorgang nicht bestätigt. Bitte Verbindung und Betaprofil prüfen.'
  }
}

function Connections({ session, linked, daily, sync }: { session: BetaSession, linked: Linked, daily: boolean, sync: React.ReactNode }) {
  const { workspace, auth, device, signal } = linked
  const { native } = session
  const target = { account: auth.account, workspace: workspace.id }
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [available, setAvailable] = useState(false)
  const [connections, setConnections] = useState<Connection[]>([])
  const [section, setSection] = useState<'chat'|'devices'|'sync'>('chat')
  const [step, setStep] = useState(0)
  const [search, setSearch] = useState('')
  const [scopes, setScopes] = useState<Permission[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [notes, setNotes] = useState(linked.runtime.notes)
  const [code, setCode] = useState<{ id:string, text:string, end:number }>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const active = useRef(true)
  const busy = useRef(false)
  async function perform(action?: () => Promise<void>) {
    if (busy.current || signal.aborted) return
    busy.current = true
    setPending(true)
    setMessage('')
    try {
      await session.refresh()
      if (signal.aborted || !active.current) return
      await action?.()
      if (signal.aborted || !active.current) return
      const registered = await native.devices(target)
      if (signal.aborted || !active.current) return
      setDevices(registered.items)
      const grants = await native.connections(target)
      if (signal.aborted || !active.current) return
      setAvailable(true)
      setConnections(grants.items)
      setNotes(linked.runtime.notes())
      setCode(current => grants.items.some(item => item.id === current?.id && item.status === 'pending') ? current : undefined)
    } catch (e) {
      if (['unauthorized','forbidden'].includes(errorCode(e))) void session.exit('revoked')
      else if (!signal.aborted && active.current) {
        setCode(undefined)
        if (!action) setAvailable(false)
        setMessage(action ? explain(e) : 'ChatGPT ist derzeit nicht erreichbar. Die Geräteverwaltung bleibt getrennt nutzbar.')
      }
    } finally { busy.current = false; if (active.current) setPending(false) }
  }
  useEffect(() => {
    active.current = true
    void perform()
    const poll = window.setInterval(() => {
      if (!document.hidden && !signal.aborted) void perform()
    }, 30000)
    const hide = () => { if (document.hidden) setCode(undefined) }
    document.addEventListener('visibilitychange', hide)
    return () => { active.current = false; clearInterval(poll); document.removeEventListener('visibilitychange', hide) }
  }, [])
  useEffect(() => {
    if (!code) return
    const timeout = window.setTimeout(() => setCode(undefined), Math.max(0, code.end - Date.now()))
    return () => clearTimeout(timeout)
  }, [code])

  const toggle = (name: Permission) => {
    const next = new Set(scopes)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    if (name === 'notes:write' && next.has(name)) next.add('notes:read')
    if (!next.has('notes:read')) { next.delete('notes:write'); setSelected([]) }
    setScopes([...next])
  }
  const grant = async () => {
    const request = connectionRequest(scopes, selected, linked.runtime.notes())
    const reply = await native.createConnection({ ...target, ...request })
    if (!active.current || signal.aborted || document.hidden) return
    const expiry = Date.parse(reply.expiresAt)
    if (!reply.code || !Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('expired')
    setCode({ id: reply.id, text: reply.code, end: Math.min(expiry, Date.now() + 300_000) })
    setSelected([])
    setScopes([])
    setStep(0)
    setSearch('')
  }
  const expires = (value:string) => new Date(value).toLocaleString('de-DE')
  return <>
    <nav className="nxb-segments" aria-label="Verbindungen verwalten">
      <button aria-pressed={section === 'chat'} onClick={() => setSection('chat')}>ChatGPT</button>
      <button aria-pressed={section === 'devices'} onClick={() => { setSection('devices'); setCode(undefined) }}>Geräte ({devices.length})</button>
      <button aria-pressed={section === 'sync'} onClick={() => { setSection('sync'); setCode(undefined) }}>Sync &amp; Import</button>
    </nav>
    {section === 'sync' && <section className="nxb-page">{sync}</section>}
    {section === 'devices' && <section className="nxb-page">
    <div className="nxb-row"><h3>Verbundene Geräte</h3>
      <button disabled={pending} onClick={() => void perform()}>Aktualisieren</button></div>
    {devices.map(item => <div className="nxb-row" key={item.id}>
      <div><strong>{item.name}</strong> {item.id === device && '· dieses Gerät'}
        <small>{item.client} · …{item.id.slice(-6)} · bis {expires(item.expiresAt)}</small></div>
      <button disabled={pending} onClick={() => {
        if (window.confirm(item.name + ' · …' + item.id.slice(-6) + (item.id === device ? ' (dieses Gerät)' : '') +
            ' entfernen? Die Cloud-Sitzungen dieses Geräts enden in allen Workspaces. Lokale Daten bleiben erhalten.')) {
          void perform(async () => {
            await native.revokeDevice({ ...target, id: item.id })
            if (item.id === device) await session.exit('revoked')
          })
        }
      }}>Gerät entfernen</button>
    </div>)}
    </section>}
    {section === 'chat' && <section className="nxb-page">
      <div className="nxb-pair">
        <svg aria-hidden="true" viewBox="0 0 124 48" width="124" height="48" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="23" cy="24" r="20" /><path d="M16 32V16l14 16V16"/>
          <path d="M43 24h38" strokeDasharray="2 4"/><circle className="nxb-signal" cx="47" cy="24" r="3" fill="currentColor"/>
          <circle cx="101" cy="24" r="20"/><path d="M101 12q0 12 12 12-12 0-12 12 0-12-12-12 12 0 12-12Z"/>
        </svg>
        <div><h3>Nexus × ChatGPT</h3><small>{!available ? message ? 'Zurzeit nicht erreichbar' : 'Verfügbarkeit wird geprüft' :
            connections.some(item => item.status === 'connected') ? 'Verbunden' :
            connections.length ? 'Bestätigung ausstehend' : 'Noch nicht verbunden'}</small></div>
        <button disabled={pending} onClick={() => void perform()}>Aktualisieren</button>
      </div>
    {connections.map(item => <div key={item.id} className="nxb-row">
      <div><strong>{item.name}</strong> · {item.status === 'pending' ? 'Freigabe ausstehend' : 'Verbunden'}
        <small>{item.scopes.map(s => permissions[s as Permission] ?? s).join(' · ')}</small>
        <small>{item.status === 'pending' ? 'Einmalcode gültig bis ' : 'Freigabe gültig bis '}{expires(item.expiresAt)}</small></div>
      <button disabled={pending} onClick={() => {
        if (window.confirm('ChatGPT den Zugriff auf diese Inhalte entziehen?')) void perform(async () => {
          await native.revokeConnection({ ...target, id: item.id })
          setCode(current => current?.id === item.id ? undefined : current)
        })
      }}>Trennen</button>
    </div>)}
    {connections.map(item => item.reviews?.map(review => {
      const decide = (decision: 'accept'|'dismiss') => void perform(async () => {
        await native.connections({ ...target, connectionId: item.id, requestId: review.id, decision })
        if (decision === 'accept') window.dispatchEvent(new Event('nexus-cloud-sync'))
      })
      return <section className="nxb-code" key={review.id}>
        <strong>Vorschlag von ChatGPT</strong>
        <p style={{whiteSpace:'pre-wrap',unicodeBidi:'plaintext'}}>{review.summary}</p>
        <small>Erst nach deiner Bestätigung wird die Änderung synchronisiert. Zeiten mit Z sind UTC.</small>
        <div className="nxb-row">
          <button disabled={pending} onClick={() => decide('dismiss')}>Ablehnen</button>
          <button disabled={pending} className="nxb-primary" onClick={() => decide('accept')}>In Nexus übernehmen</button>
        </div>
      </section>
    }))}
    {code ? <section className="nxb-code">
      <strong>In ChatGPT bestätigen</strong>
      <p>Öffne unter „Plugins“ deine private App „Nexus Main“ und wähle „Verbinden“. Gib den Code nur auf nexus-api.cloud ein. Für längeren Zugriff kannst du dort die automatische Erneuerung auswählen.</p>
      <output>{code.text}</output>
      <small>Gültig bis {expires(new Date(code.end).toISOString())}. Bitte niemals in einen Chat senden.</small>
      {daily && <a className="nxb-link" href="https://chatgpt.com/plugins"
        target="_blank" rel="noopener noreferrer">ChatGPT-Plugins öffnen ↗</a>}
      <button onClick={() => setCode(undefined)}>Code ausblenden</button>
    </section> : available && (step === 0 ?
      <div className="nxb-welcome">
        <p>Wähle, welche Notizen ChatGPT verwenden darf. Aufgaben, Erinnerungen und Termine übernimmst du erst nach deiner Bestätigung.</p>
        <button disabled={pending} className="nxb-primary" onClick={() => setStep(1)}>
          {connections.length ? 'Weitere Verbindung einrichten' : 'ChatGPT verbinden'}</button>
      </div> :
      <fieldset disabled={pending} className="nxb-wizard">
        <legend>Freigabe für „{workspace.name}“</legend>
        <ol className="nxb-steps" aria-label="Einrichtung">
          {['Rechte', 'Inhalte', 'Prüfen'].map((name,i) => <li key={name}
            aria-current={step === i+1 ? 'step' : undefined}>{i+1} {name}</li>)}
        </ol>
        <div className="nxb-page" key={step}>
        {step === 1 && <>
          <h3>Was darf ChatGPT tun?</h3>
          {daily && <small>Wähle nur Rechte, die deine private ChatGPT-App unterstützt. Bei „Nexus Main“ bleiben Entwürfe aus.</small>}
          {(Object.keys(permissions) as Permission[]).map(name =>
            <label key={name}><input type="checkbox" checked={scopes.includes(name)} onChange={() => toggle(name)} />
              {permissions[name]}</label>)}
          {scopes.includes('planning:propose') && <small>Vorschläge kannst du zehn Minuten lang prüfen. ChatGPT kann deinen Kalender nicht lesen.</small>}
          {scopes.includes('notes:create') && <small>Neue Notizen werden direkt erstellt. Lesezugriff gibst du separat frei.</small>}
        </>}
        {step === 2 && <><h3>Welche Notizen?</h3>
          {scopes.includes('notes:read') ? <>
            <small aria-live="polite">{selected.length} von maximal 32 ausgewählt</small>
          <label>Notizen suchen<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Titel eingeben" /></label>
          <div className="nxb-notes">
            {notes.filter(note => (note.title || 'Ohne Titel').toLowerCase().includes(search.trim().toLowerCase())).map(note =>
              <label key={note.id}><input type="checkbox" checked={selected.includes(note.id)}
                disabled={selected.length >= 32 && !selected.includes(note.id)}
                onChange={event => setSelected(event.target.checked ? [...selected, note.id] : selected.filter(id => id !== note.id))} />
                <span>{note.title || 'Ohne Titel'} <small>…{note.id.slice(-6)}</small></span></label>)}
            {!notes.length && <p>Erstelle und synchronisiere zuerst eine Notiz.</p>}
            {notes.length > 0 && !notes.some(n => (n.title || 'Ohne Titel').toLowerCase().includes(search.trim().toLowerCase())) && <p>Kein passender Titel.</p>}
          </div>
          </> : <p>Keine bestehenden Notizen werden geteilt. Du hast keinen Lesezugriff ausgewählt.</p>}
        </>}
        {step === 3 && <>
          <h3>Deine Freigabe prüfen</h3>
          <ul>{scopes.map(s => <li key={s}>{permissions[s]}</li>)}</ul>
          <strong>{selected.length ? 'Ausgewählte Notizen' : 'Keine bestehenden Notizen'}</strong>
          <ul>{selected.map(id => <li key={id}>{notes.find(n => n.id === id)?.title || 'Ohne Titel'} · …{id.slice(-6)}</li>)}</ul>
          {scopes.includes('notes:write') && <p>ChatGPT darf die gewählten Notizen direkt ändern.</p>}
          <small>Den Zugriff kannst du hier jederzeit trennen. Der Einmalcode gilt fünf Minuten.</small>
        </>}
        </div>
        <div className="nxb-row">
          <button onClick={() => { if (step === 1) { setScopes([]); setSelected([]); setSearch('') } setStep(step - 1) }}>
            {step === 1 ? 'Abbrechen' : 'Zurück'}</button>
          {step < 3 ? <button className="nxb-primary" disabled={!scopes.length || (step === 2 && scopes.includes('notes:read') && !selected.length)}
            onClick={() => setStep(step + 1)}>Weiter →</button> :
            <button className="nxb-primary" disabled={selected.some(id => !notes.some(n => n.id === id))}
              onClick={() => void perform(grant)}>Einmalcode erstellen</button>}
        </div>
      </fieldset>)}
    </section>}
    <p role="status">{pending ? 'Verbindungen werden geprüft …' : message}</p>
  </>
}

function Account({ session }: { session: BetaSession }) {
  const [suffix, setSuffix] = useState('')
  const [daily, setDaily] = useState(false)
  useEffect(() => {
    void session.native.profile().then(p => {
      setDaily(p.daily === true)
      if (p.deviceSuffix && /^[a-f0-9]{6}$/i.test(p.deviceSuffix)) setSuffix(p.deviceSuffix)
    }).catch(() => {})
  }, [session])
  const [auth, setAuth] = useState<Identity>()
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [linked, setLinked] = useState<Linked>()
  const [selected, setSelected] = useState('')
  const { main } = session
  const project = main?.project
  const [name, setName] = useState(project?.name.slice(0, 72) ?? '')
  const [consent, setConsent] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const binding = project && main?.links.get(project.id)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(true)
  const [show, setShow] = useState(!main?.auto)
  const locked = useRef(false)
  const modal = useRef<HTMLDialogElement>(null)
  async function perform(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setMessage('')
    try { await action() }
    catch (e) {
      if (auth && ['unauthorized', 'forbidden'].includes(errorCode(e))) void session.exit('revoked')
      setMessage(explain(e))
    } finally { locked.current = false; setBusy(false) }
  }
  async function open(w: Workspace, explicit: boolean) {
    if (main?.openLocal && await session.openOriginal(w)) return
    const next = await session.connect(w, explicit)
    setLinked(next)
    setShow(false)
  }
  async function list(resume = false) {
    const { items, selected } = await session.list()
    setWorkspaces(items)
    setLoaded(true)
    setSelected(selected?.id ?? (project ? '' : items[0]?.id ?? ''))
    if (resume && selected && (!main || (project && !main.links.get(project.id)?.paused))) {
      await open(selected, false)
    }
  }
  async function login(explicit = false) {
    const user = await session.begin(explicit)
    if (!user) return
    setAuth(user)
    await list(!explicit)
  }
  useEffect(() => {
    void perform(() => login())
    const manage = () => setShow(true)
    const switchWorkspace = () => { void session.exit('workspace') }
    window.addEventListener('nexus-cloud-settings', manage)
    window.addEventListener('nexus-cloud-switch', switchWorkspace)
    return () => {
      window.removeEventListener('nexus-cloud-settings', manage)
      window.removeEventListener('nexus-cloud-switch', switchWorkspace)
    }
  }, [])
  useEffect(() => {
    if (!main?.auto || !project || linked || show || binding?.paused) return
    const retry = () => { void perform(() => auth ? list(true) : login()) }
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [auth, linked, show, binding?.paused])
  useEffect(() => {
    const node = modal.current
    if (show && node && !node.open) node.showModal()
    if (!show && node?.open) node.close()
  }, [show])
  useEffect(() => {
    if (!auth) return
    let disposed = false, running = false
    const refresh = async () => {
      if (disposed || running || locked.current) return
      running = true
      try {
        const updated = await session.refresh()
        if (!disposed) { setAuth({ ...updated }); setMessage('') }
      } catch (e) { if (!disposed) setMessage(explain(e)) }
      finally { running = false }
    }
    const timer = window.setInterval(refresh, 60_000)
    const expiry = window.setTimeout(() => {
      if (Date.now() >= auth.expiresAt) void session.exit('revoked')
    }, Math.min(2147483647, Math.max(0, auth.expiresAt - Date.now())))
    const visible = () => { if (!document.hidden) void refresh() }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', visible)
    return () => {
      disposed = true
      clearInterval(timer)
      clearTimeout(expiry)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [auth])
  const close = () => {
    if (linked) setShow(false)
    else if (main && !locked.current) void session.exit('dismiss')
  }
  return <>
    {main?.auto && !show && !linked && !busy && <button className="nxb-offline" onClick={() => setShow(true)}>
      Cloud pausiert · {message || 'Verbindung prüfen'}
    </button>}
    <dialog ref={modal} className={main ? 'nxb-account nxb-integrated' : 'nxb-account'} aria-labelledby="nxb-title"
    onCancel={e => { e.preventDefault(); close() }}>
    <div className="nxb-row">
      <strong>Nexus Cloud · Privat</strong>
      {(main || linked) && <button disabled={busy && !linked} onClick={close}>Schließen</button>}
    </div>
    <h2 id="nxb-title">{linked ? linked.workspace.name : auth ? project?.name ?? 'Workspace wählen' : 'Bei Nexus anmelden'}</h2>
    {!linked && suffix && <small>Dieses Gerät · …{suffix}</small>}
    {!auth && <>
      <p>{daily ? 'Melde dich als Developer, Admin oder Owner an. Die Kopplung gilt bis zu 90 Tage und ist jederzeit widerrufbar.' : 'Interne Testumgebung. Nur synthetische Konten und Inhalte verwenden.'}</p>
      <button className="nxb-primary" disabled={busy} onClick={() => void perform(() => login(true))}>Mit Nexus anmelden</button>
    </>}
    <details>
      <summary>{auth ? 'Nexus-Konto verwalten' : 'Registrieren und Zugang erhalten'}</summary>
      {daily ? <p>Registrierung und Gerätefreigabe erfolgen über dein bestehendes Nexus-Konto. Die Registrierung allein erteilt keine interne Rolle.</p> : <>
      <p>Die Registrierung auf der Kontoseite erteilt keine interne Rolle. Für das getrennte Testsystem brauchst du eine Einladung und ein bestätigtes Gerät.</p>
      <p>Die reguläre Kontoseite liegt außerhalb des Testsystems. Verwende dort keine Labordaten.</p></>}
      <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noopener noreferrer">Nexus-Kontoseite öffnen</a>
    </details>
    {auth && <>
      <p>{auth.username} · {auth.role}</p>
      {!linked && project && <>
        {!loaded ? <button disabled={busy} onClick={() => void perform(() => list())}>Verbindung prüfen</button>
          : binding ? <>
            <p>{selected ? 'Dieses Projekt ist mit „' + workspaces.find(w => w.id === selected)?.name + '“ verknüpft.'
              : 'Das verbundene Projekt ist für dieses Konto nicht verfügbar. Deine lokalen Daten bleiben erhalten.'}</p>
            <button disabled={busy || !selected} className="nxb-primary"
              onClick={() => void perform(() => open(workspaces.find(w => w.id === selected)!, true))}>Synchronisierung fortsetzen</button>
            <button disabled={busy} onClick={() => void perform(() => list())}>Aktualisieren</button>
          </> : <>
            <p>Dieses Projekt bleibt auf diesem Gerät und erhält einen eigenen Cloud-Workspace für deine weiteren Geräte.</p>
            <label>Name in der Cloud<input value={name} maxLength={72} onChange={event => setName(event.target.value)} /></label>
            <p>Synchronisiert werden Notizen, Aufgaben, Erinnerungen, Kalender und Verfügbarkeit, Ordner, Sammlungen, Code-Einträge und Canvases. Dateien außerhalb von Nexus, Einstellungen und Theme bleiben lokal.</p>
            <p>ChatGPT hat zunächst keinen Zugriff. Wähle nach dem Abgleich die Notizen und Rechte, die du freigeben möchtest.</p>
            <label><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
              Dieses Projekt mit dem Konto {auth.username} automatisch synchronisieren</label>
            <button className="nxb-primary" disabled={busy || !consent || !name.trim()} onClick={() => void perform(async () => {
              const created = await session.createProject(name)
              setWorkspaces([...workspaces, created])
              setSelected(created.id)
              await open(created, true)
              setShow(true)
            })}>Cloud für dieses Projekt aktivieren</button>
          </>}
      </>}
      {!linked && !project && <>
        <label>Cloud-Workspace
          <select value={selected} disabled={busy} onChange={event => setSelected(event.target.value)}>
            {!workspaces.length && <option value="">Noch kein Workspace</option>}
            {workspaces.map(w => <option value={w.id} key={w.id}>{w.name}</option>)}
          </select>
        </label>
        <p>Wähle auf PC und Smartphone dasselbe Projekt. {main ? 'Lokale Projekte verbindest du unter Einstellungen → Workspace. ChatGPT-Freigaben verwaltest du im geöffneten Projekt.' : 'Nur ausgewählte Dateien werden importiert.'}</p>
        <button className="nxb-primary" disabled={busy || !selected}
          onClick={() => void perform(() => open(workspaces.find(w => w.id === selected)!, true))}>Gerät koppeln und synchronisieren</button>
        <button disabled={busy} onClick={() => void perform(() => list())}>Liste aktualisieren</button>
        <details open={workspaces.length === 0}><summary>Neuer Cloud-Workspace</summary>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={72} aria-label="Workspace-Name" placeholder="Workspace-Name" />
          <button disabled={busy || !name.trim()} onClick={() => void perform(async () => {
            const created = await session.native.createWorkspace({ account: auth.account, name: name.trim() })
            setWorkspaces([...workspaces, created])
            setSelected(created.id)
            setName('')
          })}>Erstellen</button>
        </details>
      </>}
      {linked && show && <>
        <Connections session={session} linked={linked} daily={daily} sync={<>
        <p>Synchronisierung aktiv · {linked.workspace.name}</p>
        <button onClick={() => { window.dispatchEvent(new Event('nexus-cloud-sync')); setShow(false) }}>Jetzt abgleichen</button>
        <details><summary>Notiz aus einer Datei übernehmen oder wiederherstellen</summary>
          <p>Eine Text- oder Markdown-Datei bis 16 KB als neue Notiz hinzufügen. Das Original bleibt erhalten. Der Inhalt wird mit deinen Geräten synchronisiert. ChatGPT erhält keine Freigabe.</p>
          <input type="file" accept=".md,.txt,.markdown" aria-label="Notiz auswählen" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void perform(async () => {
                if (!file.size || file.size > 16000 || !/[.](md|markdown|txt)$/i.test(file.name)) {
                  setMessage('Wähle eine nicht leere Markdown- oder Textdatei bis 16 KB.')
                  return
                }
                const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
                const title = file.name.replace(/[.][^.]+$/, '').slice(0, 100).trim() || 'Kopie'
                if (linked.signal.aborted || !linked.runtime.importCopy || !text.trim() || text.includes('\0')) return
                if (!window.confirm('„' + title + '“ als neue Notiz in „' + linked.workspace.name + '“ synchronisieren?')) return
                await session.refresh()
                if (linked.signal.aborted) return
                linked.runtime.importCopy(title, text)
                setMessage('Neue Kopie angelegt. Den Abgleich siehst du im Synchronisierungsstatus.')
              })
            }} />
        </details>
        </>} />
        {project
          ? <button onClick={() => void session.exit('pause')}>Synchronisierung auf diesem Gerät pausieren</button>
          : <button onClick={() => void session.exit('workspace')}>Workspace wechseln</button>}
      </>}
      <button disabled={busy} onClick={() => void session.exit('logout')}>Abmelden und Konto wechseln</button>
    </>}
    <p role="status">{busy ? 'Verbindung wird geprüft …' : message}</p>
  </dialog></>
}

export function startCloudBeta(native: BetaCloud, client: Client, enter: OpenWorkspace, main?: import('./projectLinks').MainCloud) {
  const app = document.getElementById('root')!
  const node = document.createElement('div')
  document.body.append(node)
  const resetTheme = main?.applyTheme?.(node)
  const root = createRoot(node)
  const session = new BetaSession(native, client, enter, () => {
    app.inert = true
    app.hidden = true
    root.render(<main role="status" className="nxb-account">Sitzung wird geschlossen …</main>)
  }, message => {
    if (!message) window.location.reload()
    else root.render(<main role="alert" className="nxb-account"><p>{message}</p>
      <button onClick={() => window.location.reload()}>Zur Anmeldung</button></main>)
  }, window.localStorage, main && { ...main, dismiss(message, renew) {
    resetTheme?.()
    root.unmount()
    node.remove()
    main.dismiss(message, renew)
  } })
  root.render(<Account session={session} />)
}
