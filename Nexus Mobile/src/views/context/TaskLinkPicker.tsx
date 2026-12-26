import React, { useDeferredValue, useMemo, useState } from 'react'
import { taskRevision, type TaskRecord } from '@nexus/core/planning/domain'
import { entityIdentity, type EntityRef } from '@nexus/core/planning/entityLinks'
import type { ContextLink } from '@nexus/core/planning/contextRelations'
import { workspaceOperation } from '@nexus/core/storage/workspaceOperation'
import { useApp } from '../../store/appStore'
import { useCanvas } from '../../store/canvasStore'
import { planningCommands, usePlanning } from '../../store/planningStore'
import { contextTargets, searchTargets, type Destination } from './contextTargets'

type Change = { kind: EntityRef['kind']; target?: Destination }
const label = (kind: EntityRef['kind']) => kind === 'note' ? 'Notiz' : 'Canvas-Karte'

export function TaskLinkPicker({ taskId, links }: { taskId: string; links: ContextLink[] }) {
  const task = useApp(state => state.tasks.find(item => item.id === taskId))
  const notes = useApp(state => state.notes)
  const canvases = useCanvas(state => state.canvases)
  const planning = usePlanning()
  const [query, search] = useState('')
  const [limit, setLimit] = useState(20)
  const [change, setChange] = useState<Change>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const deferred = useDeferredValue(query)
  const targets = useMemo(() => contextTargets(notes, canvases), [notes, canvases])
  const matches = useMemo(() => searchTargets(targets, deferred), [targets, deferred])
  if (!task) return <p role="status">Die Aufgabe ist nicht mehr verfügbar.</p>

  async function commit(change: Change) {
    if (pending || workspaceOperation.isActive()) return
    setPending(true)
    try {
      const result = await planningCommands.execute({
        kind: 'repair-task-link', key: crypto.randomUUID(), taskId, linkKind: change.kind, ref: change.target?.ref ?? null,
        expected: { generation: planning.generation, revision: planning.revision, taskRevision: taskRevision(task as unknown as TaskRecord) },
      })
      if (result.ok === false) {
        setMessage(result.code === 'stale' ? 'Das Ziel oder die Aufgabe hat sich geändert. Bitte erneut auswählen.' : result.message)
      } else {
        setMessage(change.target ? 'Verknüpfung gespeichert.' : 'Verknüpfung entfernt.')
        search('')
      }
    } catch { setMessage('Verknüpfung konnte nicht gespeichert werden.') }
    finally { setChange(undefined); setPending(false) }
  }

  // The shared command replaces all references of a kind, including legacy
  // links. Show the complete affected set before any replacement or removal.
  const affected = links.filter(link => link.kind === change?.kind)
  return <fieldset className="nc-picker" disabled={pending} aria-label={'Kontextverknüpfungen: ' + task.title}>
    {change ? <>
      {affected.length > 0 && <p>Diese Verknüpfungen werden {change.target ? 'ersetzt' : 'entfernt'}: {affected.map(link =>
        [link.canvasTitle, link.title].filter(Boolean).join(' · ')).join(', ')}.</p>}
      {change.target && <p>{change.target.detail}<br/><strong>{change.target.title}</strong></p>}
      <button type="button" className="nc-primary" onClick={() => void commit(change)}>
        {change.target ? (affected.length ? 'Verknüpfung ersetzen' : 'Verknüpfung speichern') : 'Entfernen'}
      </button>
      <button type="button" onClick={() => setChange(undefined)}>Abbrechen</button>
    </> : <>
      {Array.from(new Set(links.map(link => link.kind))).map(kind => <button key={kind} type="button"
        onClick={() => { setMessage(''); setChange({ kind }) }}>{label(kind)} lösen</button>)}
      <label>Ziel suchen
        <input type="search" value={query} placeholder="Notiz, Canvas oder Karte"
          onChange={event => { search(event.target.value); setLimit(20) }} />
      </label>
      {message && <p role="status">{message}</p>}
      {!matches.length && <p>Keine passenden Ziele gefunden.</p>}
      {matches.slice(0, limit).map(target => {
        const key = entityIdentity(target.ref)
        const linked = links.some(link => link.key === key)
        return <button type="button" key={key} className="nc-target" disabled={linked}
          onClick={() => { setMessage(''); setChange({ kind: target.ref.kind, target }) }}>
          <span>{target.title}<small>{target.detail}{linked && ' · Bereits verknüpft'}</small></span>
        </button>
      })}
      {matches.length > limit && <button type="button" onClick={() => setLimit(limit + 20)}>Weitere Ziele</button>}
    </>}
  </fieldset>
}
