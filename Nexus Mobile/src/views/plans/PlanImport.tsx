import { useRef, useState } from 'react'
import { FileJson, RotateCcw } from 'lucide-react'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import type { View } from '../../components/Sidebar'
import { workspace } from '../../app/mobileWorkspace'
import { mutateMobileWorkspaceSources } from '../../app/workspaceHandoff'
import { useApp } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { planningCommands, planningStore } from '../../store/planningStore'
import { useWorkspaces } from '../../store/workspaceStore'
import { check, collections, requiredViews, maxPlanBytes, PlanError, readPlan, type Plan } from './planSchema'
import { planIdentity, projectPlan } from './planModel'
import './plan.css'

type Review = ReturnType<typeof projectPlan>['preview'] & { plan: Plan; identity: string }
const errorText = (error: unknown) => error instanceof PlanError ? error.message :
  'Der Plan konnte nicht verarbeitet werden. Prüfe den Workspace und den lokalen Speicher.'

type PlanImportProps = {
  authorize: (view: View) => Promise<boolean>
  available: View[]
  initialText?: string
  onTextChange?: (text: string) => void
  onBusy?: (busy: boolean) => void
}

export function PlanImport({ authorize, available, initialText = '', onTextChange, onBusy }: PlanImportProps) {
  const [text, setText] = useState(initialText)
  const [review, setReview] = useState<Review | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [busy, updateBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  function setBusy(value: boolean) {
    updateBusy(value)
    onBusy?.(value)
  }
  // Only the input survives a tab switch. A preview or confirmation must
  // always be obtained again from the current workspace.
  function reset(value: string) {
    setText(value)
    onTextChange?.(value)
    setError('')
    setReview(null)
    setSaved('')
    setAccepted(false)
  }
  async function load(source: File) {
    setError('')
    setBusy(true)
    try {
      check(source.name.toLowerCase().endsWith('.nexus-plan.json'), 'Bitte wähle eine Datei mit der Endung .nexus-plan.json.')
      check(source.size <= maxPlanBytes, 'Der Plan darf höchstens 4 MiB groß sein.')
      reset(new TextDecoder('utf-8', { fatal: true }).decode(await source.arrayBuffer()))
    } catch (reason) { setError(reason instanceof PlanError ? reason.message : 'Die Datei konnte nicht als UTF-8 gelesen werden.') }
    finally { setBusy(false) }
  }
  async function preview() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const plan = readPlan(text, available)
      await planningCommands.ready()
      const { workspaces, activeWorkspaceId } = useWorkspaces.getState()
      const identity = await planIdentity(plan, activeWorkspaceId)
      const { notes, tasks, reminders } = useApp.getState()
      const sources = { notes, tasks, reminders, workspaces, activeWorkspaceId, canvases: useCanvas.getState().canvases }
      const result = projectPlan(plan, sources, planningStore.capturePlanning(), identity, new Date().toISOString())
      setReview({ ...result.preview, plan, identity })
      requestAnimationFrame(() => heading.current?.focus())
    } catch (reason) { setError(errorText(reason)) }
    finally { setBusy(false) }
  }
  async function apply() {
    if (!review || !accepted || busy || workspaceOperation.isActive()) return
    setBusy(true)
    setError('')
    try {
      // Re-check the active view grants, destination, duplicate IDs and all
      // conflicts against the same snapshot that the handoff journal commits.
      const plan = readPlan(text, available)
      const views = new Set(collections.filter(key => plan[key]?.length).map(key => requiredViews[key]))
      for (const view of views) {
        check(await authorize(view), 'Ein benötigter Bereich wurde nicht freigegeben. Der Plan bleibt unverändert.')
      }
      check(!!heading.current?.isConnected && !workspaceOperation.isActive(), 'Bitte prüfe den Plan erneut.')
      await mutateMobileWorkspaceSources((state, planning) => {
        const result = projectPlan(plan, state, planning, review.identity, new Date().toISOString())
        check(result.preview.binding === review.binding, 'Der Workspace oder die Hinweise haben sich geändert. Prüfe die Vorschau erneut.')
        return { state: result.state, planning: result.planning }
      })
      const count = review.count
      reset('')
      setSaved(count + (count === 1 ? ' Eintrag wurde' : ' Einträge wurden') + ' in „' + workspace.name + '“ angelegt.')
    } catch (reason) {
      setReview(null)
      setAccepted(false)
      setError(errorText(reason))
    } finally { setBusy(false) }
  }

  return <section className="nd-plan" aria-label="Plan importieren" aria-busy={busy}>
    {saved && <p role="status">{saved}</p>}
    {error && <p role="alert">{error}</p>}
    {!review ? <>
      <p>Öffne einen Entwurf aus Nexus Planning oder füge das JSON ein. Die Vorschau bleibt auf diesem Gerät.</p>
      <input ref={file} hidden type="file" accept=".json,application/json" onChange={event => {
        const source = event.target.files?.[0]
        event.target.value = ''
        if (source) void load(source)
      }}/>
      <button type="button" disabled={busy} onClick={() => file.current?.click()}><FileJson size={18}/>Plan öffnen</button>
      <label>Entwurf<textarea value={text} readOnly={busy} placeholder=".nexus-plan.json" spellCheck={false} rows={5}
        autoCapitalize="off" autoCorrect="off" onChange={event => reset(event.target.value)}/></label>
      <button type="button" className="nd-main" disabled={busy || !text.trim()} onClick={() => void preview()}>Vorschau prüfen</button>
    </> : <>
      <h3 ref={heading} tabIndex={-1}>{review.plan.title}</h3>
      <p>{workspace.name}{review.collection && ' · ' + review.collection}<br/>{review.plan.timeZone}</p>
      {review.warnings.length > 0 && <div className="nd-plan-warnings" role="status">
        <strong>Hinweise ({review.warnings.length})</strong>
        <ul>{review.warnings.map((notice, index) => <li key={index}>{notice}</li>)}</ul>
      </div>}
      {review.groups.map(group => <details key={group.name}>
        <summary>
          <span>{group.name} ({group.entries.length})
            <small>{group.entries.slice(0, 2).map(entry => entry.title).join(' · ')}{group.entries.length > 2 && ' …'}</small>
          </span>
        </summary>
        {group.entries.map((entry, index) => <article key={index}>
          <strong>{entry.title}</strong>
          {entry.detail && <p>{entry.detail}</p>}
          {entry.text && <pre>{entry.text}</pre>}
        </article>)}
      </details>)}
      <label className="nd-check"><input type="checkbox" checked={accepted} disabled={busy} onChange={event => setAccepted(event.target.checked)}/>
        {review.warnings.length ? 'Ich habe die Hinweise geprüft und möchte alle Einträge hinzufügen.' : 'Ich möchte die neuen Einträge in diesem Workspace anlegen.'}
      </label>
      <button type="button" className="nd-main" disabled={!accepted || busy} onClick={() => void apply()}>
        {busy ? 'Speichern …' : review.count + (review.count === 1 ? ' Eintrag übernehmen' : ' Einträge übernehmen')}
      </button>
      <button type="button" disabled={busy} onClick={() => reset(text)}><RotateCcw size={17}/>Entwurf bearbeiten</button>
    </>}
  </section>
}
