import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { AlarmClock, ArrowDownUp, ArrowUpRight, Bell, CalendarClock, CalendarDays, CircleCheck, CircleSlash, Clock3, Flag, ListFilter, Plus, RotateCcw, Search } from 'lucide-react'
import { getApplicationCapture, openApplicationCapture } from '@nexus/core/application/captureNavigation'
import { scopedKey } from '../app/mobileWorkspace'
import { isViewCommandScopeActive, useActiveViewCommandScope } from '../app/ViewCommandScope'
import { openProductTarget } from '../app/useProductNavigation'
import { MobileSheet } from '../components/mobile/MobileViewContract'
import { useApp, type Activity } from '../store/appStore'
import { openMobileContext } from './product/MobileContext'
import { MobileProductFrame, ProductStatus, planTask } from './product/MobileProductParts'
import { attentionReasonLabels, type AttentionItem } from './product/productAttention'
import { useProductOverview } from './product/useProductOverview'
import { openTaskEditor } from './tasks/taskNavigation'
import {
  actionLabel, activityTarget, kinds, presetLabels, presets, readFilters,
  selectActivity, selectAttention, sourceLabels, sources, type FluxFilters, type Preset,
} from './flux/fluxModel'
import './flux/flux.css'

const preferenceKey = scopedKey('nx-mobile-flux-filters-v1')
const metrics = [
  ['overdue', AlarmClock, 'Überfällig'], ['due-soon', Clock3, 'In 48 Std.'],
  ['high-priority', Flag, 'Hohe Priorität'], ['blocked', CircleSlash, 'Blockiert'],
] as const
const pageSize = 50
const activityDate = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
const countLabel = (n: number) => n + (n === 1 ? ' Hinweis' : ' Hinweise')

const dayLabel = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
const types = {
  reminder: ['Erinnerung', Bell], task: ['Aufgabe', CircleCheck], planning: ['Agenda', CalendarDays],
} as const

function AttentionRow({ item, navigate }: { item: AttentionItem; navigate?: (view: string) => void }) {
  const [label, Icon] = types[item.kind]
  const detail = item.detail.split(' · ')
  // The domain projects the civil deadline in its own zone. Converting the
  // exclusive end instant to a local day here could shift it by one day.
  const dated = Number.isFinite(item.time) && item.kind !== 'planning'
  const stamp = dated ? detail.shift()?.replace(/^(Frist|Erinnerung) /, '') : ''
  const description = [...item.reasons.map(reason => attentionReasonLabels[reason]), ...detail.filter(Boolean)]
  return <li className="nx-mobile-product-row" data-product-item={item.key} data-type={item.kind}>
    <div className="nt-kind"><strong><Icon size={17} />{label}</strong>{stamp && <span>{stamp}</span>}</div>
    <h3>{item.title}</h3>
    <p>{description.join(' · ')}</p>
    <div className="nx-mobile-product-actions">
      <button type="button" disabled={!navigate} aria-label={label + ' öffnen: ' + item.title}
        onClick={() => openProductTarget(item.target, navigate)}><ArrowUpRight size={18}/>Öffnen</button>
      {item.task && <button type="button" disabled={!navigate} aria-label={'Zeit planen: ' + item.title}
        onClick={() => planTask(item.task!.id, navigate)}><CalendarClock size={17}/>Zeit planen</button>}
    </div>
  </li>
}

function initialFilters() {
  try { return readFilters(localStorage.getItem(preferenceKey)) }
  catch { return readFilters(null) }
}

export function FluxView({ setView }: { setView?: (view: string) => void } = {}) {
  const active = useActiveViewCommandScope()
  const state = useProductOverview(), { overview } = state
  const activities = useApp(source => source.activities)
  const [filters, setFilters] = useState(initialFilters)
  const [storageError, setStorageError] = useState(false)
  const [query, setQuery] = useState(''), [history, setHistory] = useState(false)
  const [creating, setCreating] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [missing, setMissing] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const search = useRef<HTMLInputElement>(null)
  const usable = state.ready && !state.error && overview !== null
  const disabled = !usable || state.operation.kind !== 'idle'
  const { preset, kind, sort, focus, source } = filters
  const needle = useDeferredValue(query.trim().toLocaleLowerCase())
  const { counts, rows } = useMemo(() => selectAttention(overview?.attention ?? [], filters, needle, attentionReasonLabels), [overview, filters, needle])
  const entries = useMemo(() => history ? selectActivity(activities, source, needle) : [], [history, activities, source, needle])
  const activeLabels = [
    preset !== 'all' && presetLabels[preset], kind !== 'all' && sourceLabels[kind],
    focus && preset !== 'focus' && 'Handlungsfähig', sort === 'time' && 'Nach Zeitpunkt',
  ].filter(Boolean)
  const change = (patch: Partial<FluxFilters>) => setFilters(previous => ({ ...previous, ...patch }))
  const clear = () => { setFilters(readFilters(null)); setQuery('') }
  const remaining = (history ? entries.length : rows.length) - limit

  useEffect(() => {
    try { localStorage.setItem(preferenceKey, JSON.stringify(filters)); setStorageError(false) }
    catch { setStorageError(true) }
  }, [filters])
  useEffect(() => { setLimit(pageSize); setMissing('') }, [history, filters, needle])
  useEffect(() => {
    if (!active || disabled) return
    const keydown = (event: KeyboardEvent) => {
      if (!isViewCommandScopeActive(active) || event.altKey || event.isComposing || event.defaultPrevented || event.repeat ||
          getApplicationCapture('mobile') || document.querySelector('dialog[open],[aria-modal=true]') ||
          (event.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true],[role=dialog]')) return
      const key = event.key.toLowerCase(), cmd = event.ctrlKey || event.metaKey
      if (cmd && !event.shiftKey && key === 'f') {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
      } else if (cmd && event.shiftKey && (key === 'd' || key === 'b')) {
        event.preventDefault()
        setHistory(false)
        change({ preset: key === 'd' ? 'overdue' : 'task-backlog', kind: 'all', focus: false })
      } else if (cmd && event.shiftKey && setView && ['n', 't', 'r', 'c'].includes(key)) {
        event.preventDefault()
        if (key === 't') openTaskEditor(setView)
        else if (key === 'c') setView('code') // Mobile code is a read-only archive.
        else openApplicationCapture('mobile', key === 'n' ? 'note' : 'reminder', setView)
      } else if (!cmd && !event.shiftKey) {
        if (key === 'f') {
          event.preventDefault()
          setHistory(false)
          setFilters(previous => ({ ...previous, focus: !previous.focus }))
        } else if (/^[0-5]$/.test(key)) {
          event.preventDefault()
          change({ source: sources[Number(key)] })
          setHistory(true)
        } else if (key === 'escape') {
          event.preventDefault()
          if (history) setHistory(false)
          else clear()
        }
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [active, disabled, history, setView])

  function openEntry(entry: Activity) {
    if (!setView || disabled || !isViewCommandScopeActive(active)) return
    const app = useApp.getState()
    const target = activityTarget(entry, app)
    if (!target) { setMissing(entry.id); return }
    setMissing('')
    if (target.kind === 'note') openMobileContext({ kind: 'note', id: target.id }, setView)
    else if (target.kind === 'code') { app.openCode(target.id); setView('code') }
    else openProductTarget({ kind: target.kind, id: target.id }, setView)
  }

  return <MobileProductFrame className="nx-mobile-product-flux">
    <div data-product-overview="flux" data-today-tasks={usable ? overview.todayTaskCount : undefined}>
      <header>
        <div><h1>Flux</h1>{usable && <p>{dayLabel.format(new Date(overview.now))}</p>}</div>
        <button type="button" className="nx-flux-today" disabled={disabled || !setView} aria-label="Heutige Agenda öffnen"
          onClick={() => openProductTarget({ kind: 'agenda', day: overview.day }, setView)}>
          <CalendarDays size={18} aria-hidden="true"/>Agenda
        </button>
        <button type="button" className="nt-plus" aria-haspopup="dialog" aria-label="Erfassen"
          disabled={disabled || !setView} onClick={() => setCreating(true)}><Plus size={23}/></button>
      </header>
      <ProductStatus state={state}/>
      {storageError && <p role="status">Die Filter lassen sich gerade nur für diese Sitzung speichern.</p>}
      <fieldset disabled={disabled}>
        <div className="nx-flux-tabs" role="group" aria-label="Flux-Ansicht">
          <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>Hinweise</button>
          <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>Letzte Aktivitäten</button>
        </div>
        <div className="nx-flux-search">
          <label><Search size={18} aria-hidden="true"/>
            <input ref={search} type="search" aria-label={history ? 'Aktivitäten durchsuchen' : 'Aufmerksamkeit durchsuchen'}
              value={query} onChange={event => setQuery(event.target.value)} placeholder={history ? 'Name oder Aktion' : 'Titel oder Grund'}/>
          </label>
          {!history && <button type="button" aria-haspopup="dialog" aria-label="Filtern" data-on={!!activeLabels.length} onClick={() => setShowFilters(true)}>
            <ListFilter size={19} aria-hidden="true"/>{activeLabels.length || 'Filter'}
          </button>}
        </div>
        {usable && (history ? <>
          <select aria-label="Verlaufsquelle" value={source} onChange={event => change({ source: event.target.value as FluxFilters['source'] })}>
            {sources.map(value => <option key={value} value={value}>{sourceLabels[value]}</option>)}
          </select>
          <div className="nx-flux-info">
            <h2 aria-live="polite">{entries.length} {entries.length === 1 ? 'Aktivität' : 'Aktivitäten'}</h2>
            {(source !== 'all' || query) && <button type="button" aria-label="Verlaufsfilter zurücksetzen" onClick={() => { setQuery(''); change({ source: 'all' }) }}><RotateCcw size={17} aria-hidden="true"/>Zurücksetzen</button>}
          </div>
          {entries.length ? <ul className="nx-flux-history">{entries.slice(0, limit).map(entry => <li key={entry.id}>
            <div>
              <p>{sourceLabels[entry.type]} · {actionLabel(entry.action)}</p>
              <h3>{entry.targetName || 'Ohne Titel'}</h3>
              <p>{Number.isFinite(Date.parse(entry.timestamp)) ? activityDate.format(new Date(entry.timestamp)) : 'Zeit unbekannt'}</p>
            </div>
            {entry.type !== 'system' && <button type="button" aria-label={'Ziel öffnen: ' + entry.targetName} disabled={!setView} onClick={() => openEntry(entry)}>
              <ArrowUpRight size={20} aria-hidden="true"/>
            </button>}
            {missing === entry.id && <p role="status">Dieses Ziel fehlt oder ist nicht eindeutig. Der Verlauf bleibt erhalten.</p>}
          </li>)}</ul> : <p className="nx-flux-empty" role="status">{activities.length ? 'Keine passenden Aktivitäten. Ändere die Suche oder die Quelle.' : 'Noch keine Aktivitäten. Deine Änderungen erscheinen hier.'}</p>}
        </> : <>
          <div className="nx-flux-metrics" role="group" aria-label="Nach Grund filtern. Ein Hinweis kann mehrere Gründe haben.">
            {metrics.map(([value, Icon, text]) => <button key={value} type="button" data-reason={value} aria-pressed={preset === value}
              aria-label={presetLabels[value] + ' · ' + countLabel(counts[value])} onClick={() => change({ preset: value === preset ? 'all' : value })}>
              <Icon size={16} aria-hidden="true"/><span>{text}</span><strong>{counts[value]}</strong>
            </button>)}
          </div>
          <div className="nx-flux-info">
            <h2 aria-live="polite">{countLabel(rows.length)}</h2>
            <button type="button" className="nt-sort" aria-label={sort === 'time' ? 'Nach Schwere sortieren' : 'Nach Zeit sortieren'}
              onClick={() => change({ sort: sort === 'time' ? 'severity' : 'time' })}>
              <ArrowDownUp size={17}/>{sort === 'time' ? 'Nach Schwere' : 'Nach Zeit'}
            </button>
            {(activeLabels.length > 0 || query) && <button type="button" aria-label="Filter zurücksetzen" onClick={clear}><RotateCcw size={17} aria-hidden="true"/>Zurücksetzen</button>}
          </div>
          {!!activeLabels.length && <p className="nx-flux-active">{activeLabels.join(' · ')}</p>}
          {rows.length ? <ul>{rows.slice(0, limit).map(item => <AttentionRow key={item.key} item={item} navigate={setView}/>)}</ul> :
            <p className="nx-flux-empty" role="status">{overview.attention.length ? 'Keine passenden Hinweise. Passe die Suche oder die Filter an.' : 'Keine offenen Hinweise. Hier siehst du fällige Erinnerungen, Zeitkonflikte und Aufgaben, die deine Aufmerksamkeit brauchen.'}</p>}
        </>)}
        {usable && remaining > 0 && <button type="button" className="nx-flux-more" onClick={() => setLimit(value => value + pageSize)}>
          Weitere {history ? 'Aktivitäten' : 'Hinweise'} ({remaining})
        </button>}
      </fieldset>
      <MobileSheet open={creating && !disabled} title="Erstellen" onClose={() => setCreating(false)}>
        <div className="nt-create">
          {([['task', 'Neue Aufgabe'], ['note', 'Neue Notiz'], ['reminder', 'Neue Erinnerung'], ['event', 'Neuer Termin']] as const)
            .map(([kind, label]) => <button key={kind} type="button" disabled={disabled || !setView} onClick={() => {
              if (!setView || !isViewCommandScopeActive(active)) return
              setCreating(false)
              if (kind === 'task') openTaskEditor(setView)
              else openApplicationCapture('mobile', kind, setView)
            }}>{label}<Plus size={18}/></button>)}
        </div>
      </MobileSheet>
      <MobileSheet open={showFilters && !disabled} title="Hinweise filtern" onClose={() => setShowFilters(false)}
        footer={<button type="button" className="nx-flux-apply" onClick={() => setShowFilters(false)}>{countLabel(rows.length)} anzeigen</button>}>
        <div className="nx-flux-fields">
          <label>Ansicht<select aria-label="Aufmerksamkeitsgrund" value={preset} onChange={event => change({ preset: event.target.value as Preset })}>
            {presets.map(value => <option key={value} value={value}>{presetLabels[value]} ({counts[value]})</option>)}
          </select></label>
          <label>Quelle<select aria-label="Aufmerksamkeitstyp" value={kind} onChange={event => change({ kind: event.target.value as FluxFilters['kind'] })}>
            {kinds.map(value => <option key={value} value={value}>{sourceLabels[value]}</option>)}
          </select></label>
          <label>Reihenfolge<select value={sort} onChange={event => change({ sort: event.target.value as FluxFilters['sort'] })}>
            <option value="severity">Nach Schwere</option><option value="time">Nach Zeitpunkt</option>
          </select></label>
          <button type="button" aria-pressed={focus} onClick={() => change({ focus: !focus })}>Nur handlungsfähige Aufgaben</button>
          <p>Blendet blockierte oder ungeklärte Aufgaben sowie Erinnerungen und Planzeiten aus.</p>
          <button type="button" onClick={clear}>Filter zurücksetzen</button>
        </div>
      </MobileSheet>
    </div>
  </MobileProductFrame>
}
