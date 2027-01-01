import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { mobileProjectMode, registerCloudControl } from './cloudControl'
import { useAccountEntry } from './hubAccess'
import { activeAgents } from './hubGate'
import { ChangePreview, WorkspaceGrant } from './WorkspaceGrant'
import { connectionRequest, wholeWorkspaceRequest, workspaceAccess, errorCode, localScope, permissions, type BetaCloud, type Client, type Connection, type DeviceInfo, type Identity, type Permission, type Workspace } from './betaAccount'
import { BetaSession, savedLoginIssue, type Linked, type OpenWorkspace } from './betaSession'
import { Bridge, Glyph, PairCode, SetupGuide, Waiting } from './CloudGuide'
import { followUntil, onFollowChange } from './syncCadence'
import { connectionOverview, type GrantRequest } from './connectionOverview'
import { confirmWorkspaceSwitch } from './workspaceSwitch'
import { WorkspaceSwitchDialog } from './WorkspaceSwitchDialog'
import { workspaceOperation } from '../storage/workspaceOperation'
import { requestEntityNavigation } from '../planning/entityNavigation'
import { localRoute, type Destination } from './localNavigation'
import type { Drafts } from './agentPost'
import { HubHost } from './HubHost'
import { Activity, LiveSync } from './CloudActivity'
import { WorkspaceId } from './WorkspaceId'
import { readNoteFile } from './readNoteFile'
import { connectionReference } from './connectionReference'
import { WorkspaceSelect } from './WorkspaceSelect'
import { SetupMotion } from './SetupMotion'
import { FirstSync, GrantMotion } from './SetupProgress'
import { canPrepare, previewLimits, setupIntent } from './setupRules'
import { readingRequest } from './betaAccount'
import './cloudBeta.css'
import './cloudJourney.css'

function retrySeconds(error: unknown) {
  const hint = error as { retryAfterSeconds?: unknown, data?: { retryAfterSeconds?: unknown } }
  const value = hint?.retryAfterSeconds ?? hint?.data?.retryAfterSeconds
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 60 ? value : undefined
}

function explain(error: unknown) {
  switch (errorCode(error)) {
    case 'workspace-busy': return 'Ein anderer Workspace ist noch geöffnet. Sichere deine Änderungen und beende Nexus vollständig, auf dem Mac mit ⌘Q. Öffne dann den gewünschten Workspace erneut.'
    case 'missing': return 'Dieser Eintrag ist in der Cloud nicht mehr verfügbar. Aktualisiere die Liste und prüfe das ausgewählte Konto.'
    case 'invalid': return 'Nexus kann die Daten in dieser Form nicht verarbeiten. Bitte prüfe die App-Version und aktualisiere die Liste.'
    case 'pending-device': return 'Dieses Gerät wartet auf Freigabe. Bitte die Person, die dein Konto verwaltet, es unter „Geräte“ zu bestätigen. Melde dich anschließend erneut an.'
    case 'pending-email': return 'Bestätige die E-Mail von Nexus in deinem Postfach und melde dich dann erneut an.'
    case 'pending-role': return 'Dein Konto hat noch keinen Cloud-Zugang. Bitte die Kontoverwaltung um Freischaltung.'
    case 'cancelled': return 'Anmeldung abgebrochen. Dein aktuelles Projekt bleibt erhalten.'
    case 'unauthorized': return 'Die Sitzung ist abgelaufen. Bitte erneut anmelden.'
    case 'forbidden': return 'Kein Cloud-Zugriff. Prüfe Kontorolle, E-Mail-Bestätigung und Gerätefreigabe.'
    case 'expired': return 'Die Freigabe ist abgelaufen. Starte die Verbindung erneut.'
    case 'keychain': return 'Nexus kann den sicheren Schlüsselspeicher nicht verwenden. Entsperre dein Gerät und den Schlüsselbund oder prüfe deine Systemanmeldung. Versuche es danach erneut.'
    case 'session-damaged': return 'Die gespeicherte Anmeldung ist beschädigt. Die Daten bleiben erhalten. Bitte sichere dein Profil und wende dich an den Support.'
    case 'storage-read': return 'Nexus kann die App-Daten nicht lesen. Prüfe die Zugriffsrechte auf den Datenordner und versuche es erneut.'
    case 'storage': return 'Die Daten konnten nicht gespeichert werden. Prüfe Schreibzugriff und freien Speicher.'
    case 'setup-name': return 'Verwende zum Fortsetzen genau den ursprünglich gewählten Cloud-Namen.'
    case 'setup-incomplete': return 'Das Cloud-Projekt existiert. Die lokale Zuordnung konnte nicht gesichert werden. Prüfe den freien Speicher und setze die Einrichtung fort.'
    case 'unpaired': return 'Keine aktive Gerätekopplung. Bitte das Gerät erneut freigeben.'
    case 'offline': return 'Offline. Lokale Änderungen bleiben erhalten. Bitte die Verbindung prüfen.'
    case 'connection-denied': return 'Die ChatGPT-Aktion ist für diese Freigabe nicht erlaubt. Dein Cloud-Konto bleibt verbunden.'
    case 'permissions': return 'Bitte mindestens eine gültige Berechtigung wählen.'
    case 'selection': return 'Bitte zwischen 1 und 32 vorhandene Notizen einzeln auswählen.'
    case 'conflict': return 'Der Inhalt hat sich inzwischen geändert. Lade die aktuelle Fassung und prüfe sie erneut.'
    case 'rate_limited': {
      const seconds=retrySeconds(error)
      return 'Zu viele Anfragen. '+(seconds
        ? 'Bitte in '+seconds+' Sekunden erneut versuchen.' : 'Bitte warte einen Moment und versuche es erneut.')
    }
    case 'full': return 'Das Limit ist erreicht. Prüfe den Speicher und deine aktiven Verbindungen.'
    default: return 'Nexus konnte den Vorgang nicht bestätigen. Prüfe deine Verbindung und versuche es erneut.'
  }
}

type Tab = 'chat'|'devices'|'sync'

function ReadReference({id}:{id:string}) {
  const [reference,setReference]=useState<{id:string,label:string}>()
  useEffect(()=>{
    let current=true
    setReference(undefined)
    void connectionReference(id).then(label=>{if(current && label)setReference({id,label})},()=>{})
    return ()=>{current=false}
  },[id])
  return reference?.id === id && reference ? <small>Vergleichskennung <bdi dir="ltr">{reference.label}</bdi></small> : null
}

function Connections({ session, linked, daily, sync, open, initial, chat }: { chat:(id?:string)=>void, initial: Tab, session: BetaSession, linked: Linked, daily: boolean, sync: React.ReactNode, open: (target:Destination) => void }) {
  const { workspace, auth, device, signal } = linked
  const { native } = session
  const target = { account: auth.account, workspace: workspace.id }
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [available, setAvailable] = useState(false)
  const [devicesLoaded,devicesReady]=useState(false)
  const [grantRequest,track]=useState<GrantRequest>()
  const created=grantRequest?.id
  // A retry can re-open this review, never recreate the grant automatically.
  // Never retain an authorization code or restore consent from storage.
  const previous=useRef<{step:number,scopes:Permission[],ids:string[]}>(undefined)
  const heading=useRef<HTMLElement>(null)
  const [connections, setConnections] = useState<Connection[]>([])
  const [section, setSection] = useState<Tab>(initial)
  const canShareAll=canPrepare(auth,workspace)
  const canRead=canShareAll&&workspace.workspaceReadOnly===true
  const [step, setStep] = useState<number | 'choose'>(0)
  // Open requests also occupy one of the eight workspace slots.
  const atLimit = connections.length >= 8
  const [loading, setLoading] = useState(true)
  const [silent, setSilent] = useState(false)
  const [reviewNotice,setReviewNotice]=useState('')
  const retryAt=useRef(0)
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
    if (Date.now()<retryAt.current) {
      if (!quiet) setMessage(explain({code:'rate_limited',retryAfterSeconds:Math.ceil((retryAt.current-Date.now())/1000)}))
      return
    }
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
        if (errorCode(e)==='rate_limited') {
          const seconds=retrySeconds(e)
          retryAt.current=Date.now()+1000*(seconds ?? 60)
          setMessage(explain(e))
          return
        }
        setMessage(action === grant && errorCode(e)==='full'
          ? 'Das Verbindungslimit ist erreicht. Gehe zurück und prüfe die offenen Anfragen. Bestehende Freigaben bleiben erhalten.'
          : action || errorCode(e)==='connection-denied' ? explain(e) : currentTab.current==='chat' && workspace.connectionStatus==='pending'
          ? 'Die ChatGPT-Verbindung wird auf dem Server noch eingerichtet.' : currentTab.current==='chat' && workspace.connectionStatus==='disabled'
          ? 'ChatGPT ist auf diesem Server deaktiviert. Der Cloud-Abgleich bleibt verfügbar.'
          : 'Verbindung gerade nicht erreichbar. Bitte erneut prüfen.')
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
  const overview = connectionOverview(connections, grantRequest)
  const { waiting, connected, expired } = overview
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
  useEffect(()=>{
    if(connected && connections.some(item=>item.id===created&&item.status==='connected'))previous.current=undefined
  },[connections,created,connected])
  useEffect(() => {
    if (!code) return
    const timeout = window.setTimeout(() => {setCode(undefined);void perform()}, Math.max(0, code.end - Date.now()))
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
    if (step==='choose' || !step || atLimit) return
    if (step>=3 && !canPrepare(auth,workspace)) throw new Error('permissions')
    const request = step===4 ? readingRequest(workspace) : step===3 ? wholeWorkspaceRequest() :
      connectionRequest(scopes, selected, linked.runtime.notes())
    const reply = await native.createConnection({ ...target, ...request })
    if (!active.current || signal.aborted) return
    if(step===4 && (!reply.workspaceWide||reply.scopes.length!==1||reply.scopes[0]!=='notes:read'))throw new Error('permissions')
    previous.current={step,scopes:[...scopes],ids:[...selected]}
    track({id:reply.id, collaborate:step===3})
    const expiry = Date.parse(reply.expiresAt)
    if (!reply.code || !Number.isFinite(expiry) || expiry <= Date.now()) { setStep(0); throw new Error('expired') }
    if (!document.hidden) setCode({ id: reply.id, text: reply.code, end: Math.min(expiry, Date.now() + 300_000) })
    setSelected([])
    setScopes([])
    setStep(0)
  }
  const retry=()=>{
    const draft=previous.current
    if(!draft)return
    if(draft.step>=3 && !canShareAll || draft.step===4 && !canRead)return
    const ids=draft.ids.filter(id=>notes.some(note=>note.id===id))
    setSelected(ids)
    setScopes(draft.scopes)
    setStep(ids.length===draft.ids.length?draft.step:1)
    setMessage('')
    track(undefined)
  }
  const retryable=previous.current && (previous.current.step<3 || canShareAll&&
    (previous.current.step!==4||canRead))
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
    {section==='chat' && reviewNotice && <p role="status">{reviewNotice}</p>}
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
      {!step && !code && available && (!connected || (justLinked && !overview.limited)) &&
        <GrantMotion agent linked={!!justLinked} pending={waiting&&pending&&!silent}/>}
      {!step && !code && <div className="nxb-pair" data-connected={available && connected}>
        {connected&&!justLinked&&<Bridge linked={connected && available}/>}
        <div className="nxb-flex"><h3>Nexus × ChatGPT</h3>
          <small role="status">{!available ? message ? 'Zurzeit nicht erreichbar' : 'Verfügbarkeit wird geprüft' :
            <>{created && <>Anfrage …{created.slice(-6)} · </>}{overview.label}</>}</small></div>
        <button disabled={pending} onClick={() => void perform()} aria-label="Verbindungen aktualisieren"><Glyph name="sync"/></button>
      </div>}
      {!step && !code && <section className="nxb-page nxb-connection-check" aria-label="Workspace und ChatGPT">
        <strong><bdi>{workspace.name}</bdi></strong>
        <WorkspaceId id={workspace.id}/>
        {available && !connected && !waiting && <small>
          {expired ? 'Verbinde ChatGPT erneut.' : 'Der Cloud-Abgleich gibt ChatGPT keinen Zugriff. In diesem Workspace ist keine Freigabe aktiv.'}
        </small>}
        {available && overview.limited && (overview.reduced || overview.hasFull || canShareAll) && <div className="nxb-access-help">
          {overview.reduced && <strong>Die neue Freigabe enthält weniger als die vier angefragten Rechte.</strong>}
          {overview.hasFull ? <p>Eine andere Verbindung hat alle vier Rechte. Prüfe die Kennung, bevor du sie in ChatGPT auswählst.</p>
            : canShareAll && <>
              <p>Für die Mitarbeit wähle in ChatGPT das Plugin <strong>Nexus Main</strong> und bestätige alle vier Rechte. Die bisherige Freigabe bleibt erhalten.</p>
              {!atLimit && <button type="button" disabled={pending} onClick={()=>setStep(3)}>
                <Glyph name="spark"/>Mitarbeit mit Nexus Main einrichten</button>}
            </>}
        </div>}
        {available && connected && <details>
          <summary>Welche Verbindung liest meine Notiz?</summary>
          <p>Vergleiche die Kennung bei der Freigabe unten mit der Kennung aus der Nexus-Notizsuche in ChatGPT, falls sie dort angezeigt wird. Bei gleichen Namen hilft die Workspace-ID in Nexus.</p>
          <p><strong>Anmeldung erforderlich</strong> · Melde dich bei der betroffenen Verbindung in ChatGPT erneut an. Deine Cloud-Anmeldung bleibt davon getrennt.</p>
          <p><strong>Notiz nicht gefunden</strong> · Prüfe Workspace, Auswahl und Sync. Die Meldung allein bedeutet weder eine abgelaufene Anmeldung noch eine gelöschte Notiz.</p>
        </details>}
      </section>}
      {code && <PairCode collaborate={grantRequest?.collaborate} workspace={workspace.name} device={device} code={code} daily={daily} hide={() => setCode(undefined)}/>}
      {available && atLimit && !code && <p role="status">Alle acht Plätze dieses Workspaces sind belegt. Für eine neue Verbindung kannst du eine offene Anfrage abbrechen oder eine nicht mehr benötigte Freigabe mit „Trennen“ widerrufen. Beides erfordert deine Bestätigung.</p>}
      {!!step && !available && <button disabled={pending} onClick={() => void perform()}>Verbindung erneut prüfen</button>}
      {!atLimit && (step===3||step===4) && <WorkspaceGrant name={workspace.name} readOnly={step===4} busy={pending || !available || !canShareAll || (step===4&&!canRead)}
        back={()=>setStep(0)} grant={()=>void perform(grant)}/>}
      {!atLimit && (step===1 || step===2) && <SetupGuide daily={daily} workspace={workspace.name} scopes={scopes} selected={selected}
        notes={notes} toggle={toggle} select={setSelected} review={step === 2} busy={pending || !available}
        back={() => { if (step === 1) { setScopes([]); setSelected([]) } setStep(step - 1) }}
        next={() => { if (step === 1) setStep(2); else void perform(grant) }}/>}
      {available&&!atLimit&&!step&&!code&&created&&retryable&&!connections.some(item=>item.id===created)&&
        <section className="nxb-pending" role="status">
          <h3>Dein Code ist nicht mehr aktiv.</h3>
          <p>Überprüfe deine letzte Auswahl, bevor du einen neuen Code erstellst.</p>
          <button className="nxb-primary" disabled={pending} onClick={retry}>Auswahl erneut prüfen</button>
        </section>}
      {(step==='choose' || (!!step && atLimit)) && <button disabled={pending} onClick={()=>setStep(0)}>Zurück zu den Verbindungen</button>}
      {available && !atLimit && !code && (step==='choose' || (!step && !connected && !waiting)) && <div className="nxb-welcome">
        <h3>Was darf ChatGPT tun?</h3>
        {step==='choose'
          ? <small>Du richtest eine weitere Verbindung für „{workspace.name}“ ein. Bisherige Freigaben bleiben unverändert. Neue Rechte gelten erst nach deiner Bestätigung.</small>
          : <small>Wähle die Freigabe für „{workspace.name}“. Du kannst sie jederzeit zurückziehen.</small>}
        {canRead&&<button className="nxb-grant-choice" disabled={pending} onClick={()=>setStep(4)}>
          <Glyph name="search"/><span>Projekt verstehen<small>Gesamten Workspace nur lesen und zusammenfassen.</small></span><Glyph name="arrow"/></button>}
        {canShareAll && <button className="nxb-grant-choice nxb-collaborate" disabled={pending} onClick={()=>setStep(3)}>
          <Glyph name="spark"/><span>Im Projekt mitarbeiten<small>Gesamter Workspace · Notizen direkt ändern und Planung vorschlagen.</small></span><Glyph name="arrow"/></button>}
        <button disabled={pending} className="nxb-grant-choice" onClick={() => setStep(1)}>
          <Glyph name="note"/><span>Einzelne Notizen und Rechte<small>Inhalte selbst auswählen und Aktionen eingrenzen.</small></span><Glyph name="arrow"/></button>
      </div>}
      {available && !step && !code && ready.length>0 &&
        <button disabled={pending && !silent} className="nxb-grant-choice nxb-primary nxb-go-chat" onClick={()=>chat(justLinked?.id)}><Glyph name="spark"/>
          <span>Agentenchat öffnen<small>{justLinked ? 'Deine neue Verbindung mit „'+workspace.name+'“ nutzen' : 'Aufträge schreiben und Antworten hier lesen'}</small></span><Glyph name="arrow"/></button>}
      {connected && !step && !code && available && <Activity connections={connections} notes={notes} open={open}/>}
      {available && connected && !ready.length && !step && !code && <small>
        Für den Chat in Nexus müssen Konto, Tarif und Workspace freigeschaltet sein.
      </small>}
      {!code && waiting && !step && <section className="nxb-pending">
        <h3>Schon in ChatGPT bestätigt?</h3>
        <p>Die Verbindung erscheint hier automatisch. Der Code bleibt nach einem App-Wechsel verborgen.</p>
        <button disabled={pending} className="nxb-primary" onClick={()=>void perform()}><Glyph name="sync"/>Jetzt prüfen</button>
        {daily && <a href="https://chatgpt.com/plugins" rel="noopener noreferrer" target="_blank">Plugins öffnen <Glyph name="arrow"/></a>}
        <small>Kein Code mehr? Brich die offene Anfrage unten ab. Danach kannst du die Freigabe erneut prüfen.</small>
      </section>}
      {!step && <>
    {available && connections.map(item => <div key={item.id} className="nxb-row nxb-device nxb-link-row">
      <div><strong>{item.name}</strong> · {!(Date.parse(item.expiresAt)>Date.now()) ? 'Abgelaufen' : item.status === 'pending' ? 'Freigabe ausstehend' : 'Freigabe aktiv'}
        {item.workspaceWide ? item.status==='pending'
          ? <small>Gesamter Workspace · {workspaceAccess(item.scopes).summary} angefragt. Die Bestätigung legt den Zugriff fest.</small>
          : <><small><strong>Gesamter Workspace · {workspaceAccess(item.scopes).summary}</strong></small>
            <small>{workspaceAccess(item.scopes).details}</small></>
          : <small>{item.scopes.map(s => permissions[s as Permission] ?? s).join(' · ')}</small>}
        {item.status==='connected' && item.scopes.includes('notes:read') && Date.parse(item.expiresAt)>Date.now() && <ReadReference id={item.id}/>}
        <small>{item.status === 'pending' ? 'Code bis ' : 'Zugriff bis '}{expires(item.expiresAt)} · …{item.id.slice(-6)}</small></div>
      {available && ready.length>1 && ready.includes(item) && <button disabled={pending && !silent} aria-label={'Chat öffnen · …'+item.id.slice(-6)} onClick={()=>chat(item.id)}><Glyph name="spark"/>Chat</button>}
      <button disabled={pending} onClick={() => {
        if (window.confirm(item.status==='pending'?'Diese offene Anfrage abbrechen und ihren Code ungültig machen?':'Verbindung …' + item.id.slice(-6) + ' für „' + workspace.name + '“ trennen? ChatGPT verliert den Zugriff über diese Verbindung. Andere Freigaben bleiben erhalten.')) void perform(async () => {
          await native.revokeConnection({ ...target, id: item.id })
          setCode(current => current?.id === item.id ? undefined : current)
          if(item.id===created){
            if(item.status==='pending'&&retryable)retry()
            else {previous.current=undefined;track(undefined)}
          }
        })
      }}>{item.status==='pending'?'Anfrage abbrechen':'Trennen'}</button>
    </div>)}
    {connections.map(item => item.reviews?.map(review => {
      const decide = (decision: 'accept'|'dismiss') => void perform(async () => {
        setReviewNotice('')
        try {
          await native.connections({ ...target, connectionId: item.id, requestId: review.id, decision })
        } catch (error) {
          if (errorCode(error)!=='missing') throw error
          if (!active.current || signal.aborted) return
          setReviewNotice('Dieser Vorschlag ist nicht mehr offen. Er wurde möglicherweise auf einem anderen Gerät bearbeitet oder ist abgelaufen.')
        }
        if (!active.current || signal.aborted) return
        // Retire this card before reloading. A failed refresh must never
        // re-enable a resolved action. perform() reloads once without replay.
        setConnections(items=>items.map(row=>row.id===item.id
          ? {...row,reviews:row.reviews?.filter(r=>r.id!==review.id)} : row))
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
      {available && !atLimit && !code && (connected || waiting) && canShareAll && !connections.some(item=>item.workspaceWide) &&
        <><button className="nxb-grant-choice nxb-primary" disabled={pending} onClick={()=>setStep(3)}><Glyph name="spark"/>
          <span>Gesamten Workspace verbinden<small>Vier Rechte für alle synchronisierten Inhalte anfragen</small></span><Glyph name="arrow"/></button>
        {canRead&&<button className="nxb-grant-choice" disabled={pending} onClick={()=>setStep(4)}>
          <Glyph name="search"/>Gesamten Workspace nur lesen</button>}</>}
      {available && !atLimit && !code && (connected || waiting) && <button className="nxb-add" disabled={pending} onClick={() => setStep('choose')}>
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
  const [lastOpened, setLastOpened] = useState<string>()
  const blankRequest=useRef<{account:string,name:string,id:string}>()
  const [incomplete, setIncomplete] = useState<{id:string,name?:string}>()
  const [retryLogin, setRetryLogin] = useState(false)
  const { main } = session
  const project = main?.project
  const [name, setName] = useState(project?.name.slice(0, 72) ?? '')
  const [consent, setConsent] = useState(false)
  const [prepareAgent,setPrepareAgent]=useState(!!main?.preferAgent)
  const memory=useRef<Drafts>(new Map())
  const [preferred,prefer]=useState<string>()
  const [launchChat,setLaunchChat]=useState(false)
  const [intro,setIntro]=useState(false)
  const [continueChat,setContinueChat]=useState(false)
  const [notice,setNotice]=useState('')
  const [importMessage, setImportMessage] = useState('')
  const [duplicateOK,setDuplicateOK]=useState(false)
  const hintScope=useRef('')
  const limits=previewLimits(workspaces,name)
  const eligible=!!auth && canPrepare(auth)
  useAccountEntry(auth?.role,auth?.agentPlanTier,auth?.expiresAt)
  useEffect(()=>{
    if (!linked) return
    const drafts=memory.current
    const unregister=registerCloudControl({name:linked.workspace.name,username:linked.auth.username,connected:true,
      open:chat=>window.dispatchEvent(new CustomEvent('nexus-cloud-settings',{detail:chat?'chat':'sync'})),
      stop:()=>{ void session.exit(project?'pause':'workspace') },
      chooseWorkspace:session.client==='mobile' ? chooseWorkspace : undefined,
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
  const [switchTarget, setSwitchTarget] = useState<'picker'|'local'>()
  function chooseWorkspace() {
    if (linked && session.isLinked(linked)) setSwitchTarget('picker')
  }
  function confirmSwitch() {
    if (!linked) return 'Die Sitzung ist nicht mehr aktiv.'
    if (switchTarget === 'local') {
      if (!session.isLinked(linked)) return 'Die Sitzung ist nicht mehr aktiv.'
      if (locked.current || workspaceOperation.isActive()) return 'Nexus arbeitet noch. Warte kurz und versuche es erneut.'
      try { localStorage.setItem(mobileProjectMode,'local') }
      catch { return 'Die Auswahl konnte nicht gespeichert werden. Prüfe den lokalen Speicher.' }
      void session.exit('workspace')
      return
    }
    return confirmWorkspaceSwitch({session, linked, busy:locked.current, project:!!project, hint:hintScope.current})
  }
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
  async function open(w: Workspace, explicit: boolean, first=false) {
    setStage('„' + w.name + '“ wird verbunden und abgeglichen …')
    const user=await session.refresh()
    const scope=await localScope(session.client,user.account,w.id)
    hintScope.current=scope
    const wantsChat=canPrepare(user,w) && (explicit?prepareAgent:setupIntent(scope,'check'))
    if(explicit)setupIntent(scope,wantsChat?'save':'clear')
    if (main?.openLocal && await session.openOriginal(w)) return
    const next = await session.connect(w, explicit)
    const agent=wantsChat&&canPrepare(next.auth,w)
    if(!agent)setupIntent(scope,'clear')
    const denied=explicit&&prepareAgent&&!agent
    setNotice(!denied?'':w.connectionStatus==='pending'?'Die ChatGPT-Verbindung wird auf dem Server noch eingerichtet. Der Cloud-Abgleich läuft unabhängig davon.':
      w.connectionStatus==='disabled'?'ChatGPT ist auf diesem Server deaktiviert. Der Cloud-Abgleich funktioniert unabhängig davon.':
      'ChatGPT ist für dieses Konto oder diesen Workspace nicht freigeschaltet. Die Cloud bleibt verfügbar.')
    setContinueChat(agent)
    setLinked(next)
    setIntro(first||agent||denied)
    setTab(agent?'chat':'sync')
    setShow(first||agent||denied)
  }
  function finishIntro(){
    setIntro(false)
    setTab('chat')
    modal.current?.scrollTo(0,0)
  }
  function skipIntro(){
    setupIntent(hintScope.current,'clear')
    setIntro(false)
    setShow(false)
  }
  async function list(resume = false) {
    setStage('Deine Workspaces werden geladen …')
    const { items, selected, lastChoice, pending } = await session.list()
    setIncomplete(pending)
    if (pending?.name) setName(pending.name)
    setLastOpened(lastChoice?.id)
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
    setSelected(current => requested ? requested.id : selected?.id ?? (project ? '' :
      items.some(w=>w.id===current) ? current : lastChoice?.id ?? (items.length===1 ? items[0].id : '')))
    if (!requested && resume && selected && (!main || (main.mobile && !project) || (project && !main.links.get(project.id)?.paused))) {
      await open(selected, false)
    }
  }
  async function login(explicit = false) {
    setStage(explicit ? 'Bestätige die Anmeldung im Nexus-Fenster …' : 'Gespeicherte Anmeldung wird geprüft …')
    setRetryLogin(false)
    const user = await session.begin(explicit).catch(error=>{
      const { retry, hint } = savedLoginIssue(error)
      setRetryLogin(retry)
      if (explicit) throw error
      setMessage(hint ?? ('Gespeicherte Anmeldung konnte nicht übernommen werden. ' + explain(error)))
      return null
    })
    if (!user) return
    setAuth(user)
    await list(!explicit)
  }
  useEffect(() => {
    void perform(() => login())
    const manage = (event: Event) => {
      const section = (event as CustomEvent<unknown>).detail
      setIntro(false)
      setLaunchChat(false)
      prefer(undefined)
      setTab(section === 'devices' || section === 'sync' ? section : 'chat')
      setShow(true)
    }
    const switchWorkspace = () => { if(hintScope.current)setupIntent(hintScope.current,'clear');void session.exit('workspace') }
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
    if (linked) skipIntro()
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
    {show&&!linked&&<SetupMotion phase={busy?'check':auth?'preview':'login'} agent={prepareAgent&&eligible}/>}
    {busy && <Waiting>{stage}</Waiting>}
    {message && <p role="status">{message}</p>}
    {!auth && suffix && !!message && <small>Dieses Gerät · …{suffix}</small>}
    {main?.mobile && !project && !linked && !busy && <button className="nxb-grant-choice" onClick={()=>main.openOnDevice?.()}>
      <Glyph name="phone"/><span>Lokale Workspaces öffnen<small>Auf dem iPhone arbeiten oder ein Projekt mit der Cloud verbinden</small></span><Glyph name="arrow"/></button>}
    {!auth && !busy && <>
      <div className="nxb-pair"><div className="nxb-flex"><h3>Auf deinen Geräten weiterarbeiten</h3><small>Melde dich auf Mac und iPhone mit demselben Konto an. Vor dem ersten Upload bestätigst du dein Projekt.</small></div></div>
      <p>{daily ? 'Nutze dein freigeschaltetes Nexus-Konto. Die Gerätekopplung gilt bis zu 90 Tage und lässt sich jederzeit widerrufen.' : 'Interne Testumgebung. Nur synthetische Konten und Inhalte verwenden.'}</p>
      {retryLogin && <button className="nxb-primary nxb-next" onClick={()=>void perform(()=>login())}>Gespeicherte Anmeldung erneut prüfen</button>}
      {daily && <small>Bei einer neuen Geräteanmeldung können frühere ChatGPT-Freigaben dieses Geräts in allen Workspaces enden.</small>}
      <button className={retryLogin?'nxb-next':'nxb-primary nxb-next'} disabled={busy} onClick={() => void perform(() => login(true))}>Mit Nexus anmelden <Glyph name="arrow"/></button>
    </>}
    {!auth && !busy && <details>
      <summary>Registrieren und Zugang erhalten</summary>
      <p>Für die private Cloud brauchst du eine bestätigte E-Mail-Adresse, einen freigeschalteten Zugang und ein bestätigtes Gerät.</p>
      {!daily && <p>Verwende auf der regulären Kontoseite keine Labordaten.</p>}
      <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noopener noreferrer">Nexus-Kontoseite öffnen</a>
    </details>}
    {auth && <>
      {!linked && project && !busy && <section className="nxb-project nxb-journey">
        {!loaded ? <button disabled={busy} onClick={() => void perform(() => list())}>Verbindung prüfen</button>
          : binding ? <>
            <p>{selected ? 'Dieses Projekt ist mit „' + workspaces.find(w => w.id === selected)?.name + '“ verknüpft. Beim Fortsetzen werden lokale Änderungen mit diesem Konto abgeglichen.'
              : 'Das verbundene Projekt ist für dieses Konto nicht verfügbar. Deine lokalen Daten bleiben erhalten.'}</p>
            <button disabled={busy || !selected} className="nxb-primary"
              onClick={() => void perform(() => open(workspaces.find(w => w.id === selected)!, true,true))}>{prepareAgent&&eligible?'Abgleich fortsetzen und ChatGPT öffnen':'Synchronisierung fortsetzen'}</button>
            <button disabled={busy} onClick={() => void perform(() => list())}>Aktualisieren</button>
          </> : <>
            <h3>„{project.name}“ synchronisieren?</h3>
            <div className="nxb-test"><Glyph name="check"/>Konto bestätigt · {auth.username}</div>
            {limits.free!==undefined&&<small>Im Konto verfügbar · {new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(limits.free/1048576)} MB</small>}
            {incomplete && <div role="status" className="nxb-warning">
              <strong>Einrichtung fortsetzen · …{incomplete.id.slice(-8)}</strong>
              <p>{incomplete.name?'Der Workspace ist in der Cloud. Schließe die lokale Verknüpfung ab.':'Verwende den ursprünglichen Cloud-Namen. Nexus prüft denselben Vorgang erneut.'} Bis dahin werden keine Inhalte hochgeladen.</p>
            </div>}
            <label className="nxb-name">Name in der Cloud<input value={name} disabled={busy || !!incomplete?.name} maxLength={72}
              onChange={event => {setName(event.target.value);setDuplicateOK(false);setConsent(false)}} /></label>
            {!incomplete&&limits.sameName&&<div className="nxb-warning">
              In deiner Cloud gibt es diesen Namen schon. Nexus führt Projekte nicht automatisch zusammen.
              <label className="nxb-consent"><input type="checkbox" checked={duplicateOK} onChange={event=>setDuplicateOK(event.target.checked)}/>Eigenständigen Workspace erstellen</label>
            </div>}
            {!incomplete&&limits.free===0&&<p className="nxb-warning">Der Kontospeicher ist voll. Schaffe Platz, bevor du dieses Projekt synchronisierst.</p>}
            <small>Deine Einträge werden mit diesem Konto abgeglichen. Die lokale Kopie bleibt erhalten.</small>
            <details><summary>Was wird synchronisiert?</summary>
              <div className="nxb-transfer">
                <div><h3><Glyph name="sync"/>In die Cloud</h3><p>Notizen, Aufgaben, Erinnerungen, Kalender, Verfügbarkeit, Ordner, Sammlungen, Code-Einträge und Canvases.</p></div>
                <div><h3><Glyph name="desktop"/>Bleibt lokal</h3><p>Dateien außerhalb von Nexus, deine Einstellungen und das Design.</p></div>
              </div>
            </details>
            <label className="nxb-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
              Dieses Projekt mit dem Konto {auth.username} automatisch synchronisieren</label>
            {eligible&&<label className="nxb-consent"><input type="checkbox" checked={prepareAgent} disabled={busy} onChange={e=>setPrepareAgent(e.target.checked)}/>
              Anschließend ChatGPT einrichten · Zugriff erst nach eigener Freigabe</label>}
            <button className="nxb-primary nxb-next" disabled={busy || !consent || !name.trim() || (!incomplete && (limits.free===0 || (limits.sameName&&!duplicateOK)))} onClick={() => void perform(async () => {
              setStage('Das Projekt wird mit deinem Konto verknüpft …')
              const created = await session.createProject(name).catch(async error=>{
                if(!['unauthorized','forbidden'].includes(errorCode(error))){
                  try { await list() } catch { /* Keep the original error and the saved intent. */ }
                }
                throw error
              })
              setIncomplete(undefined)
              setWorkspaces([...workspaces.filter(w=>w.id!==created.id), created])
              setSelected(created.id)
              await open(created,true,true)
            })}>{incomplete?'Einrichtung fortsetzen':prepareAgent&&eligible?'Cloud aktivieren und Freigabe prüfen':'Cloud für dieses Projekt aktivieren'}</button>
          </>}
      </section>}
      {!linked && !project && <WorkspaceSelect lastChoice={lastOpened} items={workspaces} loaded={loaded} selected={selected}
        busy={busy} agent={prepareAgent} prepare={setPrepareAgent} select={setSelected} reload={()=>void perform(()=>list())}
        open={workspace=>void perform(()=>open(workspace,true,true))}
        create={title=>void perform(async()=>{
          setStage('Workspace wird erstellt …')
          const previous=blankRequest.current
          const job=previous && previous.account===auth.account && previous.name===title
            ? previous : {account:auth.account,name:title,id:crypto.randomUUID()}
          blankRequest.current=job
          const created=await session.native.createWorkspace(job)
          if (created.id!==job.id || created.name!==job.name) throw Error('conflict')
          blankRequest.current=undefined
          setWorkspaces([...workspaces.filter(w=>w.id!==created.id),created])
          setSelected(created.id)
          await open(created,true,true)
        })}/>}
      {linked&&show&&intro&&<FirstSync workspace={linked.workspace} name={linked.workspace.name} notice={notice}
        agent={continueChat&&canPrepare(auth,linked.workspace)}
        finish={finishIntro} close={skipIntro}
        pause={project?()=>{ setupIntent(hintScope.current,'clear');void session.exit('pause') }:undefined}
        review={()=>{setIntro(false);setTab('sync')}}/>}
      {linked && show && !intro && <>
        <Connections initial={tab} chat={id=>{ prefer(id); setLaunchChat(true); skipIntro() }} session={session} linked={linked} daily={daily} open={target => {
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
        <LiveSync workspace={linked.workspace}/>
        <details><summary>Notiz aus einer Datei übernehmen oder wiederherstellen</summary>
          <p>Eine UTF-8-Text- oder Markdown-Datei bis 16 KB als neue Notiz hinzufügen. Das Original bleibt erhalten. Die Kopie wird synchronisiert. Wenn der gesamte Workspace für ChatGPT freigegeben ist, gilt das auch für neue Notizen.</p>
          <input type="file" accept=".md,.txt,.markdown" aria-label="Notiz auswählen" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void perform(async () => {
                setStage('Notiz wird geprüft …')
                setImportMessage('')
                const result = await readNoteFile(file)
                if (linked.signal.aborted) return
                if ('error' in result) return setImportMessage(result.error)
                if (!linked.runtime.importCopy) return setImportMessage('In diesem Workspace ist der Notizimport nicht verfügbar.')
                const { title, text } = result
                if (!window.confirm('„' + title + '“ als neue Notiz in „' + linked.workspace.name + '“ synchronisieren?')) return
                await session.refresh()
                if (linked.signal.aborted) return
                linked.runtime.importCopy(title, text)
                setImportMessage('Neue Kopie angelegt. Den Abgleich siehst du im Synchronisierungsstatus.')
              })
            }} />
          {importMessage && <p role="status">{importMessage}</p>}
        </details>
        </>} />
      </>}
      {linked && session.client==='mobile' && <button className="nxb-grant-choice" disabled={busy} onClick={chooseWorkspace}>
        <Glyph name="cloud"/><span>Workspace wechseln<small>Änderungen sichern und Cloud-Workspaces anzeigen</small></span><Glyph name="arrow"/>
      </button>}
      <details className="nxb-profile">
        <summary>Nexus-Konto verwalten</summary>
        <p>{auth.username}{suffix&&<> · Dieses Gerät …{suffix}</>}</p>
        {linked && (project
          ? <button disabled={busy} onClick={() => void session.exit('pause')}>Synchronisierung auf diesem Gerät pausieren</button>
          : session.client!=='mobile' && <button disabled={busy} onClick={() => void session.exit('workspace')}>Workspace wechseln</button>)}
        {main?.mobile && linked && !project && <button disabled={busy} onClick={()=>setSwitchTarget('local')}>Lokale Workspaces auf diesem Gerät</button>}
        <button disabled={busy} onClick={() => {
          if (!window.confirm('Von diesem Gerät abmelden? Dadurch enden auch die an diese Anmeldung gebundenen ChatGPT-Freigaben in allen Workspaces. Um nur das Projekt zu wechseln, brich hier ab.')) return
          if(hintScope.current)setupIntent(hintScope.current,'clear')
          void session.exit('logout')
        }}>Abmelden und Konto wechseln</button>
        <a href="https://nexusproject.dev/?page=account" target="_blank" rel="noopener noreferrer">Nexus-Kontoseite öffnen</a>
      </details>
    </>}
  </dialog>
  {linked && switchTarget && session.client==='mobile' && <WorkspaceSwitchDialog
    dismiss={()=>setSwitchTarget(undefined)} confirm={confirmSwitch}>
    Nexus sichert „<bdi>{linked.workspace.name}</bdi>“ und lädt {switchTarget==='local' ? 'die lokalen Projekte' : 'die Workspace-Auswahl'} neu. Nicht bestätigte Formulare schließen sich.
  </WorkspaceSwitchDialog>}
  </>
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
