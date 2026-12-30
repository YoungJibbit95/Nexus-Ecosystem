import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { mobileProjectMode, registerCloudControl } from './cloudControl'
import { useAccountEntry } from './hubAccess'
import { activeAgents, eligibleEntry } from './hubGate'
import { ChangePreview, WorkspaceGrant } from './WorkspaceGrant'
import { connectionRequest, wholeWorkspaceRequest, workspaceAccess, errorCode, localScope, permissions, type BetaCloud, type Client, type Connection, type DeviceInfo, type Identity, type Permission, type Workspace } from './betaAccount'
import { BetaSession, type Linked, type OpenWorkspace } from './betaSession'
import { Bridge, Glyph, PairCode, SetupGuide, Waiting } from './CloudGuide'
import { followUntil, onFollowChange } from './syncCadence'
import { requestEntityNavigation } from '../planning/entityNavigation'
import { localRoute, type Destination } from './localNavigation'
import type { Drafts } from './agentPost'
import { HubHost } from './HubHost'
import { Activity, LiveSync } from './CloudActivity'
import { WorkspaceSelect } from './WorkspaceSelect'
import { LinkPath } from './LinkPath'
import './cloudBeta.css'
import './cloudJourney.css'

function explain(error: unknown) {
  switch (errorCode(error)) {
    case 'pending-device': return 'Gerätefreigabe ausstehend. Wähle in Control unter Geräte den Eintrag mit dieser ID und melde dich danach erneut an.'
    case 'unauthorized': return 'Die Sitzung ist abgelaufen. Bitte erneut anmelden.'
    case 'forbidden': return 'Kein Cloud-Zugriff. Prüfe Kontorolle, E-Mail-Bestätigung und Gerätefreigabe.'
    case 'expired': return 'Die Freigabe ist abgelaufen. Starte die Verbindung erneut.'
    case 'storage': return 'Die Daten konnten nicht gespeichert werden. Prüfe den freien Speicher.'
    case 'unpaired': return 'Keine aktive Gerätekopplung. Bitte das Gerät erneut freigeben.'
    case 'offline': return 'Offline. Lokale Änderungen bleiben erhalten. Bitte die Verbindung prüfen.'
    case 'permissions': return 'Bitte mindestens eine gültige Berechtigung wählen.'
    case 'selection': return 'Bitte zwischen 1 und 32 vorhandene Notizen einzeln auswählen.'
    case 'conflict': return 'Der Inhalt hat sich inzwischen geändert. Lade die aktuelle Fassung und prüfe sie erneut.'
    case 'full': return 'Das Limit ist erreicht. Prüfe den Speicher und deine aktiven Verbindungen.'
    default: return 'Nexus konnte den Vorgang nicht bestätigen. Prüfe deine Verbindung und versuche es erneut.'
  }
}

type Tab = 'chat'|'devices'|'sync'

function Connections({ session, linked, daily, sync, open, initial, whole, chat }: { chat:(id?:string)=>void, initial: Tab, whole: boolean, session: BetaSession, linked: Linked, daily: boolean, sync: React.ReactNode, open: (target:Destination) => void }) {
  const { workspace, auth, device, signal } = linked
  const { native } = session
  const target = { account: auth.account, workspace: workspace.id }
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [available, setAvailable] = useState(false)
  const [devicesLoaded,devicesReady]=useState(false)
  const [created,track]=useState<string>()
  const heading=useRef<HTMLElement>(null)
  const [connections, setConnections] = useState<Connection[]>([])
  const [section, setSection] = useState<Tab>(initial)
  const canShareAll=eligibleEntry(auth.role,auth.agentPlanTier) || workspace.agentEligible===true
  const [step, setStep] = useState(whole && canShareAll ? 3 : 0)
  const [loading, setLoading] = useState(true)
  const [silent, setSilent] = useState(false)
  const [scopes, setScopes] = useState<Permission[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [notes, setNotes] = useState(linked.runtime.notes)
  const [code, setCode] = useState<{ id:string, text:string, end:number }>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const active = useRef(true)
  const busy = useRef(false)
  const requested=useRef(false)
  const currentTab=useRef(section)
  currentTab.current=section
  useEffect(()=>{
    const dialog=heading.current?.closest('dialog')
    if (dialog) dialog.scrollTop=0
  },[step,section,!!code])
  async function perform(action?: () => Promise<void>, quiet = false) {
    if (signal.aborted || !active.current || document.hidden) return
    if (busy.current) { if (!action) requested.current=true; return }
    busy.current = true
    setSilent(quiet)
    setPending(true)
    if (!quiet) setMessage('')
    try {
      await session.refresh()
      if (signal.aborted || !active.current) return
      await action?.()
      if (signal.aborted || !active.current) return
      if (currentTab.current==='sync') { setMessage(''); return }
      if (currentTab.current==='devices') {
        const registered=await native.devices(target)
        if (signal.aborted || !active.current) return
        setDevices(registered.items)
        devicesReady(true)
        setMessage('')
        return
      }
      const grants = await native.connections(target)
      if (signal.aborted || !active.current) return
      setMessage('')
      setAvailable(true)
      setConnections(grants.items)
      setNotes(linked.runtime.notes())
      setCode(current => grants.items.some(item => item.id === current?.id && item.status === 'pending') ? current : undefined)
    } catch (e) {
      if (['unauthorized','forbidden'].includes(errorCode(e))) void session.exit('revoked')
      else if (!signal.aborted && active.current) {
        if (currentTab.current==='devices') { devicesReady(false); setDevices([]) }
        else if (!action) { setAvailable(false); setConnections([]) }
        setMessage(action ? explain(e) : 'Verbindung gerade nicht erreichbar. Bitte erneut prüfen.')
      }
    } finally {
      busy.current=false
      if (active.current) {
        setPending(false)
        setLoading(false)
        if (requested.current) { requested.current=false; void perform() }
      }
    }
  }
  useEffect(() => {
    active.current = true
    const visibility = () => {
      if (document.hidden) setCode(undefined)
      else if (!signal.aborted) void perform()
    }
    document.addEventListener('visibilitychange', visibility)
    return () => { active.current = false; document.removeEventListener('visibilitychange', visibility) }
  }, [])
  useEffect(()=>{ void perform() },[section])
  const ready=activeAgents(auth, workspace, connections)
  const justLinked=ready.find(item=>item.id===created)
  const waiting = connections.some(item => item.status === 'pending')
  const connected = connections.some(item => item.status === 'connected')
  useEffect(() => {
    if (section==='sync') return
    let poll: number
    const schedule = () => {
      clearTimeout(poll)
      const fast = section === 'chat' && (waiting || followUntil() > Date.now())
      poll = window.setTimeout(() => {
        if (!document.hidden && !signal.aborted && step === 0) void perform(undefined, true)
        schedule()
      }, fast ? 5000 : 30000)
    }
    schedule()
    const unsubscribe = onFollowChange(schedule)
    return () => { clearTimeout(poll); unsubscribe() }
  }, [waiting, step, section])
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
    const request = step===3 && canShareAll ? wholeWorkspaceRequest() :
      connectionRequest(scopes, selected, linked.runtime.notes())
    const reply = await native.createConnection({ ...target, ...request })
    if (!active.current || signal.aborted) return
    track(reply.id)
    const expiry = Date.parse(reply.expiresAt)
    if (!reply.code || !Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('expired')
    if (!document.hidden) setCode({ id: reply.id, text: reply.code, end: Math.min(expiry, Date.now() + 300_000) })
    setSelected([])
    setScopes([])
    setStep(0)
  }
  const expires = (value:string) => new Date(value).toLocaleString('de-DE')
  return <>
    <nav ref={heading} className="nxb-segments" aria-label="Verbindungen verwalten">
      <button disabled={pending && !silent} aria-pressed={section === 'chat'} onClick={() => { if (section!=='chat') { setAvailable(false); setSection('chat') } }}><Glyph name="spark"/>ChatGPT</button>
      <button disabled={pending && !silent} aria-pressed={section === 'devices'} onClick={() => { setSection('devices'); setCode(undefined) }}><Glyph name="phone"/>Geräte {devicesLoaded && <span className="nxb-num">{devices.length}</span>}</button>
      <button disabled={pending && !silent} aria-pressed={section === 'sync'} onClick={() => { setSection('sync'); setCode(undefined) }}><Glyph name="sync"/>Sync<span className="nxb-wide"> &amp; Import</span></button>
    </nav>
    {loading && <Waiting>Verbindung wird geprüft …</Waiting>}
    {!loading && pending && !silent && <Waiting>Verbindung wird geprüft …</Waiting>}
    {message && <p role="status">{message}</p>}
    {section === 'sync' && <section className="nxb-page nxb-sync-page">{sync}</section>}
    {section === 'devices' && <section className="nxb-page">
    <div className="nxb-row"><h3>Verbundene Geräte</h3>
      <button disabled={pending} onClick={() => void perform()}><Glyph name="sync"/>Aktualisieren</button></div>
    <p>Auf diesen Geräten kannst du „{workspace.name}“ öffnen. Beim Entfernen bleiben lokale Daten erhalten.</p>
    {devicesLoaded && !devices.length && !loading && <p>Keine aktiven Geräte gefunden.</p>}
    {devices.map(item => <div className="nxb-row nxb-device" key={item.id}>
      <span className="nxb-tile"><Glyph name={item.client === 'mobile' ? 'phone' : 'desktop'}/></span>
      <div className="nxb-flex"><strong>{item.name}</strong> {item.id === device && <span className="nxb-count">Dieses Gerät</span>}
        <small>{item.client === 'mobile' ? 'Mobile' : 'Main'} · …{item.id.slice(-6)} · bis {expires(item.expiresAt)}</small></div>
      <button disabled={pending} onClick={() => {
        if (window.confirm(item.name + ' · …' + item.id.slice(-6) + (item.id === device ? ' (dieses Gerät)' : '') +
            ' entfernen? Die Cloud-Sitzungen dieses Geräts enden in allen Workspaces. Lokale Daten bleiben erhalten.')) {
          void perform(async () => {
            await native.revokeDevice({ ...target, id: item.id })
            if (item.id === device) await session.exit('revoked')
          })
        }
      }} className="nxb-danger">Gerät entfernen</button>
    </div>)}
    </section>}
    {section === 'chat' && <section className="nxb-page">
      {(!connected || code) && !step && <LinkPath step={2}/>}
      {!step && !code && <div className="nxb-pair" data-connected={available && connected}>
        <Bridge linked={connected && available}/>
        <div className="nxb-flex"><h3>Nexus × ChatGPT</h3>
          <small>{!available ? message ? 'Zurzeit nicht erreichbar' : 'Verfügbarkeit wird geprüft' :
            justLinked ? 'Freigabe bestätigt · Bereit für deinen ersten Auftrag' : connected ? 'Verbunden' : waiting ? 'Bestätigung ausstehend' : 'Noch nicht verbunden'}</small></div>
        <button disabled={pending} onClick={() => void perform()} aria-label="Verbindungen aktualisieren"><Glyph name="sync"/></button>
      </div>}
      {code && <PairCode code={code} daily={daily} hide={() => setCode(undefined)}/>}
      {step > 0 && !available && <button disabled={pending} onClick={() => void perform()}>Verbindung erneut prüfen</button>}
      {step===3 && <WorkspaceGrant name={workspace.name} busy={pending || !available || !canShareAll}
        back={()=>setStep(0)} grant={()=>void perform(grant)}/>}
      {(step===1 || step===2) && <SetupGuide daily={daily} workspace={workspace.name} scopes={scopes} selected={selected}
        notes={notes} toggle={toggle} select={setSelected} review={step === 2} busy={pending || !available}
        back={() => { if (step === 1) { setScopes([]); setSelected([]) } setStep(step - 1) }}
        next={() => { if (step === 1) setStep(2); else void perform(grant) }}/>}
      {available && !step && !code && !connected && !waiting && <div className="nxb-welcome">
        <h3>Wie soll ChatGPT mitarbeiten?</h3>
        <small>Wähle die Freigabe für „{workspace.name}“. Du kannst sie jederzeit wieder trennen.</small>
        {canShareAll && <button className="nxb-grant-choice nxb-primary" disabled={pending} onClick={()=>setStep(3)}>
          <Glyph name="spark"/><span>Gesamter Workspace<small>Auch künftige Inhalte. Die Rechte bestätigst du im nächsten Schritt.</small></span><Glyph name="arrow"/></button>}
        <button disabled={pending} className="nxb-grant-choice" onClick={() => setStep(1)}>
          <Glyph name="note"/><span>Einzelne Notizen und Rechte<small>Lege selbst fest, was ChatGPT lesen und ändern darf.</small></span><Glyph name="arrow"/></button>
      </div>}
      {available && !step && !code && ready.length>0 &&
        <button disabled={pending && !silent} className="nxb-grant-choice nxb-primary nxb-go-chat" onClick={()=>chat(justLinked?.id)}><Glyph name="spark"/>
          <span>Agentenchat öffnen<small>{justLinked ? 'Deine neue Verbindung mit „'+workspace.name+'“ nutzen' : 'Aufträge schreiben und Antworten hier lesen'}</small></span><Glyph name="arrow"/></button>}
      {connected && !step && !code && available && <Activity connections={connections} notes={notes} open={open}/>}
      {available && connected && !ready.length && !step && !code && <small>
        Die Freigabe kannst du in ChatGPT nutzen. Für den Chat in Nexus müssen Konto, Tarif und Workspace freigeschaltet sein.
      </small>}
      {!code && waiting && !step && <section className="nxb-pending">
        <h3>Schon in ChatGPT bestätigt?</h3>
        <p>Die Verbindung erscheint hier automatisch. Der Code bleibt nach einem App-Wechsel verborgen.</p>
        <button disabled={pending} className="nxb-primary" onClick={()=>void perform()}><Glyph name="sync"/>Jetzt prüfen</button>
        {daily && <a href="https://chatgpt.com/plugins" rel="noopener noreferrer" target="_blank">Plugins öffnen <Glyph name="arrow"/></a>}
        <small>Keinen Code mehr? Brich unten die offene Anfrage ab und erstelle einen neuen.</small>
      </section>}
      {!step && <>
    {connections.map(item => <div key={item.id} className="nxb-row nxb-device nxb-link-row">
      <div><strong>{item.name}</strong> · {item.status === 'pending' ? 'Freigabe ausstehend' : 'Verbunden'}
        {item.workspaceWide ? item.status==='pending'
          ? <small>Gesamter Workspace · vier Rechte angefragt. Die Bestätigung legt den Zugriff fest.</small>
          : <><small><strong>Gesamter Workspace · {workspaceAccess(item.scopes).summary}</strong></small>
            <small>{workspaceAccess(item.scopes).details}</small></>
          : <small>{item.scopes.map(s => permissions[s as Permission] ?? s).join(' · ')}</small>}
        <small>{item.status === 'pending' ? 'Code bis ' : 'Zugriff bis '}{expires(item.expiresAt)} · …{item.id.slice(-6)}</small></div>
      {available && ready.length>1 && ready.includes(item) && <button disabled={pending && !silent} aria-label={'Chat öffnen · …'+item.id.slice(-6)} onClick={()=>chat(item.id)}><Glyph name="spark"/>Chat</button>}
      <button disabled={pending} onClick={() => {
        if (window.confirm(item.status==='pending'?'Diese offene Anfrage abbrechen und ihren Code ungültig machen?':'ChatGPT den Zugriff auf diese Inhalte entziehen?')) void perform(async () => {
          await native.revokeConnection({ ...target, id: item.id })
          setCode(current => current?.id === item.id ? undefined : current)
        })
      }}>{item.status==='pending'?'Anfrage abbrechen':'Trennen'}</button>
    </div>)}
    {connections.map(item => item.reviews?.map(review => {
      const decide = (decision: 'accept'|'dismiss') => void perform(async () => {
        await native.connections({ ...target, connectionId: item.id, requestId: review.id, decision })
        if (decision === 'accept') window.dispatchEvent(new Event('nexus-cloud-sync'))
      })
      return <section className="nxb-code" key={review.id}>
        <strong>Vorschlag von ChatGPT</strong>
        <ChangePreview summary={review.summary}/>
        <small>Erst nach deiner Bestätigung wird die Änderung synchronisiert.{/\d:\d\dZ/.test(review.summary) && ' Zeiten mit Z sind UTC.'}</small>
        <div className="nxb-row">
          <button disabled={pending} onClick={() => decide('dismiss')}>Ablehnen</button>
          <button disabled={pending} className="nxb-primary" onClick={() => decide('accept')}>In Nexus übernehmen</button>
        </div>
      </section>
    }))}
      {available && !code && (connected || waiting) && canShareAll && !connections.some(item=>item.workspaceWide) &&
        <button className="nxb-grant-choice nxb-primary" disabled={pending} onClick={()=>setStep(3)}><Glyph name="spark"/>
          <span>Gesamten Workspace verbinden<small>Vier Rechte für alle synchronisierten Inhalte anfragen</small></span><Glyph name="arrow"/></button>}
      {available && !code && (connected || waiting) && <button className="nxb-add" disabled={pending} onClick={() => setStep(1)}>
        <Glyph name="add"/>Weitere Verbindung einrichten</button>}
      </>}
    </section>}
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
  const [prepareAgent,setPrepareAgent]=useState(!!main?.preferAgent)
  const memory=useRef<Drafts>(new Map())
  const [preferred,prefer]=useState<string>()
  const [launchChat,setLaunchChat]=useState(false)
  const [whole,setWhole]=useState(false)
  useAccountEntry(auth?.role,auth?.agentPlanTier,auth?.expiresAt)
  useEffect(()=>{
    if (!linked) return
    const drafts=memory.current
    const unregister=registerCloudControl({name:linked.workspace.name,username:linked.auth.username,connected:true,
      open:chat=>window.dispatchEvent(new CustomEvent('nexus-cloud-settings',{detail:chat?'chat':'sync'})),
      stop:()=>{ void session.exit(project?'pause':'workspace') },
    })
    return ()=>{unregister();drafts.clear()}
  },[linked,project,session])
  const [loaded, setLoaded] = useState(false)
  const binding = project && main?.links.get(project.id)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(true)
  const [stage, setStage] = useState('Sitzung wird geprüft …')
  const [show, setShow] = useState(!main?.auto)
  const [tab, setTab] = useState<Tab>('chat')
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
    setStage('„' + w.name + '“ wird verbunden und abgeglichen …')
    if (main?.openLocal && await session.openOriginal(w)) return
    const next = await session.connect(w, explicit)
    setLinked(next)
    if (prepareAgent && explicit) {
      setTab('chat')
      setWhole(!!project && !binding)
      setShow(true)
    } else setShow(false)
  }
  async function list(resume = false) {
    setStage('Deine Workspaces werden geladen …')
    const { items, selected } = await session.list()
    setWorkspaces(items)
    setLoaded(true)
    let hint: string | null = null
    try {
      hint = sessionStorage.getItem('nx-pick-cloud')
      sessionStorage.removeItem('nx-pick-cloud')
    } catch { /* Optional, non-authorizing selection hint. */ }
    const owner = hint ? (await session.refresh()).account : ''
    const requested = hint && (await Promise.all(items.map(async w =>
      (await localScope(session.client,owner,w.id))===hint ? w : undefined
    ))).find(Boolean)
    setSelected(requested ? requested.id : selected?.id ?? (project ? '' : items[0]?.id ?? ''))
    if (!requested && resume && selected && (!main || (main.mobile && !project) || (project && !main.links.get(project.id)?.paused))) {
      await open(selected, false)
    }
  }
  async function login(explicit = false) {
    if (explicit) setStage('Bestätige die Anmeldung im Nexus-Fenster …')
    const user = await session.begin(explicit)
    if (!user) return
    setAuth(user)
    await list(!explicit)
  }
  useEffect(() => {
    void perform(() => login())
    const manage = (event: Event) => {
      const section = (event as CustomEvent<unknown>).detail
      setWhole(false)
      setLaunchChat(false)
      prefer(undefined)
      setTab(section === 'devices' || section === 'sync' ? section : 'chat')
      setShow(true)
    }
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
    if (linked) { setShow(false); setWhole(false) }
    else if (main && (!main.mobile || main.project) && !locked.current) void session.exit('dismiss')
  }
  return <>
    {linked && !show && <HubHost daily={daily} preferred={preferred} memory={memory.current} session={session} linked={linked} launch={launchChat}/>}
    {main?.auto && !show && !linked && !busy && <button className="nxb-offline" onClick={() => setShow(true)}>
      Cloud pausiert · {message || 'Verbindung prüfen'}
    </button>}
    <dialog ref={modal} className={main?.applyTheme ? 'nxb-account nxb-integrated' : 'nxb-account'} aria-labelledby="nxb-title"
    onCancel={e => { e.preventDefault(); close() }}>
    <header className="nxb-head">
      <span className="nxb-tile"><Glyph name="cloud" size={25}/></span>
      <div className="nxb-flex">
        <small>Nexus Cloud {auth && <> · {auth.username}</>}</small>
        <h2 id="nxb-title">{linked ? linked.workspace.name : auth ? project?.name ?? 'Workspace wählen' : 'Bei Nexus anmelden'}</h2>
      </div>
      {((main && (!main.mobile || project)) || linked) && <button aria-label="Schließen" disabled={busy && !linked} onClick={close}><Glyph name="close"/></button>}
    </header>
    {busy && <Waiting>{stage}</Waiting>}
    {message && <p role="status">{message}</p>}
    {!linked && !busy && <LinkPath step={auth?1:0} agent={prepareAgent}/>}
    {!linked && suffix && <small>Dieses Gerät · …{suffix}</small>}
    {main?.mobile && !project && !linked && !busy && <button className="nxb-grant-choice" onClick={()=>main.openOnDevice?.()}>
      <Glyph name="phone"/><span>Lokale Workspaces öffnen<small>Auf dem iPhone arbeiten oder ein Projekt mit der Cloud verbinden</small></span><Glyph name="arrow"/></button>}
    {!auth && !busy && <>
      <div className="nxb-pair"><Bridge/><div className="nxb-flex"><h3>Ein Workspace auf deinen Geräten</h3><small>Wähle nach der Anmeldung auf jedem Gerät denselben Workspace. ChatGPT verbindest du separat.</small></div></div>
      <p>{daily ? 'Nutze dein freigeschaltetes Nexus-Konto. Die Gerätekopplung gilt bis zu 90 Tage und lässt sich jederzeit widerrufen.' : 'Interne Testumgebung. Nur synthetische Konten und Inhalte verwenden.'}</p>
      <button className="nxb-primary nxb-next" disabled={busy} onClick={() => void perform(() => login(true))}>Mit Nexus anmelden <Glyph name="arrow"/></button>
    </>}
    {!auth && !busy && <details>
      <summary>Registrieren und Zugang erhalten</summary>
      <p>Für die private Cloud brauchst du eine bestätigte E-Mail-Adresse, die Rolle Developer, Admin oder Owner und ein freigegebenes Gerät.</p>
      {!daily && <p>Verwende auf der regulären Kontoseite keine Labordaten.</p>}
      <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noopener noreferrer">Nexus-Kontoseite öffnen</a>
    </details>}
    {auth && <>
      {!linked && project && <section className="nxb-project">
        {!loaded ? <button disabled={busy} onClick={() => void perform(() => list())}>Verbindung prüfen</button>
          : binding ? <>
            <p>{selected ? 'Dieses Projekt ist mit „' + workspaces.find(w => w.id === selected)?.name + '“ verknüpft. Beim Fortsetzen werden lokale Änderungen mit diesem Konto abgeglichen.'
              : 'Das verbundene Projekt ist für dieses Konto nicht verfügbar. Deine lokalen Daten bleiben erhalten.'}</p>
            <button disabled={busy || !selected} className="nxb-primary"
              onClick={() => void perform(() => open(workspaces.find(w => w.id === selected)!, true))}>{prepareAgent?'Abgleich fortsetzen und ChatGPT öffnen':'Synchronisierung fortsetzen'}</button>
            <button disabled={busy} onClick={() => void perform(() => list())}>Aktualisieren</button>
          </> : <>
            <div className="nxb-pair"><Bridge/><div className="nxb-flex"><h3>Projekt auf weiteren Geräten öffnen</h3>
              <small>Dein lokales Projekt bekommt einen eigenen Cloud-Workspace.</small></div></div>
            <label className="nxb-name">Name in der Cloud<input value={name} disabled={busy} maxLength={72} onChange={event => setName(event.target.value)} /></label>
            <div className="nxb-transfer">
              <div><h3><Glyph name="sync"/>Wird synchronisiert</h3>
                <p>Notizen, Aufgaben, Erinnerungen, Kalender, Verfügbarkeit, Ordner, Sammlungen, Code-Einträge und Canvases.</p></div>
              <div><h3><Glyph name="desktop"/>Bleibt lokal</h3>
                <p>Dateien außerhalb von Nexus, deine Einstellungen und das Design.</p></div>
            </div>
            <small>Du kannst den Abgleich später pausieren. ChatGPT braucht eine eigene Freigabe.</small>
            <label className="nxb-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
              Dieses Projekt mit dem Konto {auth.username} automatisch synchronisieren</label>
            <label className="nxb-consent"><input type="checkbox" checked={prepareAgent} disabled={busy} onChange={e=>setPrepareAgent(e.target.checked)}/>
              Anschließend ChatGPT für dieses Projekt einrichten</label>
            <button className="nxb-primary nxb-next" disabled={busy || !consent || !name.trim()} onClick={() => void perform(async () => {
              setStage('Das Projekt wird mit deinem Konto verknüpft …')
              const created = await session.createProject(name)
              setWorkspaces([...workspaces, created])
              setSelected(created.id)
              await open(created, true)
            })}>{prepareAgent?'Cloud aktivieren und Freigabe prüfen':'Cloud für dieses Projekt aktivieren'}</button>
          </>}
      </section>}
      {!linked && !project && <WorkspaceSelect items={workspaces} loaded={loaded} selected={selected}
        busy={busy} agent={prepareAgent} prepare={setPrepareAgent} select={setSelected} reload={()=>void perform(()=>list())}
        open={workspace=>void perform(()=>open(workspace,true))}
        create={title=>void perform(async()=>{
          setStage('Workspace wird erstellt …')
          const created=await session.native.createWorkspace({account:auth.account,name:title})
          setWorkspaces([...workspaces,created])
          setSelected(created.id)
          await open(created,true)
        })}/>}
      {linked && show && <>
        <Connections initial={tab} whole={whole} chat={id=>{ prefer(id); setLaunchChat(true); setWhole(false); setShow(false) }} session={session} linked={linked} daily={daily} open={target => {
          if (linked.signal.aborted) return
          setShow(false)
          requestAnimationFrame(() => {
            if (linked.signal.aborted) return
            const search = (query: string) => window.dispatchEvent(new CustomEvent('nx-open-spotlight', {
              detail: session.client === 'mobile' ? query : { query }
            }))
            if ('query' in target) return search(target.query)
            const route = localRoute(target.view)
            if (target.view === 'notes' && (!route || !linked.runtime.notes().some(n => n.id === target.id) ||
              !requestEntityNavigation(session.client, { kind:'note', id: target.id }))) return search(target.title)
            void route?.().catch(() => search(target.view === 'notes' ? target.title : ''))
          })
        }} sync={<>
        <LiveSync/>
        <button onClick={() => { window.dispatchEvent(new Event('nexus-cloud-sync')); setShow(false) }}>Jetzt abgleichen</button>
        <details><summary>Notiz aus einer Datei übernehmen oder wiederherstellen</summary>
          <p>Eine Text- oder Markdown-Datei bis 16 KB als neue Notiz hinzufügen. Das Original bleibt erhalten. Die Kopie wird synchronisiert. Wenn der gesamte Workspace für ChatGPT freigegeben ist, gilt das auch für neue Notizen.</p>
          <input type="file" accept=".md,.txt,.markdown" aria-label="Notiz auswählen" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void perform(async () => {
                setStage('Notiz wird geprüft …')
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
      </>}
      <details className="nxb-profile">
        <summary>Nexus-Konto verwalten</summary>
        <p>{auth.username} · {auth.role}</p>
        {linked && (project
          ? <button disabled={busy} onClick={() => void session.exit('pause')}>Synchronisierung auf diesem Gerät pausieren</button>
          : <button disabled={busy} onClick={() => void session.exit('workspace')}>Workspace wechseln</button>)}
        {main?.mobile && linked && !project && <button disabled={busy} onClick={()=>{
          if (!window.confirm('Workspace sichern und zu den lokalen Projekten auf diesem Gerät wechseln?')) return
          localStorage.setItem(mobileProjectMode,'local')
          void session.exit('workspace')
        }}>Lokale Workspaces auf diesem Gerät</button>}
        <button disabled={busy} onClick={() => void session.exit('logout')}>Abmelden und Konto wechseln</button>
        <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noopener noreferrer">Nexus-Kontoseite öffnen</a>
      </details>
    </>}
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
    window.dispatchEvent(new Event('nexus-cloud-account-change'))
    root.unmount()
    node.remove()
    main.dismiss(message, renew)
  } })
  root.render(<Account session={session} />)
}
